/**
 * Case-law bank against a real MySQL/MariaDB database: drafts, the review gate, append-only locking, corrections that
 * supersede, Doctrine 12 weight from the Intake state, retrieval, PRECEDENT ATTACHED blocks, ownership and the app API.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/caselaw.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");

describe.skipIf(!run)("case-law bank (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let savedParams: string | null = null;
  let exhibitId = 0;

  const clean = async () => {
    await db.delete(schema.caselawUses).where(eq(schema.caselawUses.userId, USER));
    await db.delete(schema.caselawEntries).where(eq(schema.caselawEntries.userId, USER));
    if (exhibitId) await db.delete(schema.fcbaStatements).where(eq(schema.fcbaStatements.id, exhibitId));
  };

  beforeAll(async () => {
    const { appRouter } = await import("../../api/router");
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    eq = (await import("drizzle-orm")).eq;
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, USER) });
    if (!user) throw new Error(`test user ${USER} not found`);
    api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user });
    await clean();
    const [p] = await db.select().from(schema.intakeParams).where(eq(schema.intakeParams.userId, USER));
    savedParams = p?.data ?? null;
    const data = JSON.stringify({ ...(p ? JSON.parse(p.data) : {}), state: "FL", forum: "federal_court" });
    await db.insert(schema.intakeParams).values({ userId: USER, data }).onDuplicateKeyUpdate({ set: { data } });
    const [{ id }] = await db.insert(schema.fcbaStatements).values({
      userId: USER, fileKey: `caselaw-test-${Date.now()}`, fileName: "acdv-response.pdf", exhibitLabel: "Exhibit Z", category: "correspondence", folder: "test",
    }).$returningId();
    exhibitId = id;
  });
  afterAll(async () => {
    await clean();
    if (savedParams === null) await db.delete(schema.intakeParams).where(eq(schema.intakeParams.userId, USER));
    else await db.update(schema.intakeParams).set({ data: savedParams }).where(eq(schema.intakeParams.userId, USER));
  });

  const entry = {
    caseName: "Test v. Furnisher", citation: "1 F.4th 1", court: "11th Cir.", year: 2023, judge: "Roe, J.", posture: "appeal" as const, level: "circuit" as const,
    circuit: "11" as const, state: null, holding: "A furnisher must look at its own records.", statutes: ["fcra_s2b" as const],
    elements: ["Furnisher failed to reasonably investigate, report or correct"], issue: "Verification without review", side: "consumer" as const,
    winningFacts: "Verified in 2 days", losingFacts: "", damages: "Actual and statutory", quotes: [{ text: "Checking a box is not an investigation.", pinpoint: "7", topic: "reasonable_reinvestigation" as const }],
  };

  it("keeps drafts editable, gates review on completeness, then locks the entry", async () => {
    const { id } = await api.caselaw.save({ ...entry, quotes: [{ text: "x", pinpoint: "", topic: null }] });
    await expect(api.caselaw.review({ id })).rejects.toThrow(/pinpoint/);
    await expect(api.caselaw.attach({ entryId: id, quoteIndex: 0, exhibitId, because: "x" })).rejects.toThrow(/reviewed/);
    await api.caselaw.save({ id, ...entry });
    await api.caselaw.review({ id });
    await expect(api.caselaw.save({ id, ...entry, holding: "Changed." })).rejects.toThrow(/locked/);
    await expect(api.caselaw.remove({ id })).rejects.toThrow(/append-only/);
    const e = (await api.caselaw.load()).entries.find((x) => x.id === id)!;
    expect(e.weight.binding).toBe(true);
    expect((await api.caselaw.load()).forum).toBe("federal");
    expect(e.bankLine).toMatch(/\| 11th Cir\. 2023 \|[\s\S]*\| Binding$/);
  });

  it("retrieves and attaches a PRECEDENT ATTACHED block, and a correction supersedes", async () => {
    const first = (await api.caselaw.load()).entries[0];
    const r = await api.caselaw.retrieve({ statute: "fcra_s2b", topic: "reasonable_reinvestigation" });
    expect(r.binding?.id).toBe(first.id);
    expect(r.gaps.join(" ")).toMatch(/defense-side/);
    await expect(api.caselaw.attach({ entryId: first.id, quoteIndex: 0, exhibitId: 999999999, because: "x" })).rejects.toThrow(/Evidence Log/);
    await api.caselaw.attach({ entryId: first.id, quoteIndex: 0, exhibitId, because: "Experian verified in 2 days" });
    let bank = await api.caselaw.load();
    expect(bank.uses[0].block).toBe([
      "PRECEDENT ATTACHED: Test v. Furnisher, 11th Cir. 2023, at 7 — \"Checking a box is not an investigation.\"",
      "WEIGHT: binding in federal court — controlling circuit? Y",
      "USE HERE BECAUSE: Experian verified in 2 days — Exhibit Z (acdv-response.pdf)",
    ].join("\n"));
    expect(bank.uses[0].problems).toEqual([]);
    const fix = await api.caselaw.save({ ...entry, citation: "1 F.4th 2", supersedesId: first.id });
    await expect(api.caselaw.save({ ...entry, supersedesId: fix.id })).rejects.toThrow(/Edit the draft/);
    await api.caselaw.review({ id: fix.id });
    bank = await api.caselaw.load();
    expect(bank.entries.find((x) => x.id === first.id)?.supersededById).toBe(fix.id);
    expect(bank.uses[0].problems.join(" ")).toMatch(/superseded/);
    await expect(api.caselaw.save({ ...entry, supersedesId: first.id })).rejects.toThrow(/already superseded/);
    await api.caselaw.removeUse({ id: bank.uses[0].id });
  });

  it("serves the same bank to the app", async () => {
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    expect((await app.request("/api/mobile/caselaw")).status).toBe(401);
    const created = await app.request("/api/mobile/caselaw/entries", { method: "POST", headers: auth, body: JSON.stringify({ ...entry, side: "defense", level: "district", circuit: "9" }) });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { caseState: string; entries: { id: number; reviewed: boolean; weight: { outside: boolean } }[]; options: { statutes: unknown[] } };
    expect(body.caseState).toBe("FL");
    expect(body.options.statutes).toHaveLength(9);
    const mine = body.entries[0];
    expect(mine.weight.outside).toBe(true);
    expect((await app.request(`/api/mobile/caselaw/entries/${mine.id}/review`, { method: "POST", headers: auth })).status).toBe(200);
    expect((await app.request(`/api/mobile/caselaw/entries/${mine.id}`, { method: "DELETE", headers: auth })).status).toBe(400);
    const r = await app.request("/api/mobile/caselaw/retrieve?statute=fcra_s2b", { headers: auth });
    expect(((await r.json()) as { defense: { id: number } }).defense.id).toBe(mine.id);
    expect((await app.request("/api/mobile/caselaw/retrieve?statute=bogus", { headers: auth })).status).toBe(400);
    expect((await app.request("/api/mobile/caselaw/entries/999999999/review", { method: "POST", headers: auth })).status).toBe(404);
  });
});
