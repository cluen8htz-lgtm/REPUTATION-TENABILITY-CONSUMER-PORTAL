/**
 * Template revision against a real MySQL/MariaDB database: the six locks from live records, accept/reject logged,
 * approval freezes and locks, hand-off to the Output contract, ownership and the app API.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/template.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");

describe.skipIf(!run)("template revision (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let paramsBefore: string | null = null;
  let exhibitId = 0;

  beforeAll(async () => {
    const { appRouter } = await import("../../api/router");
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    eq = (await import("drizzle-orm")).eq;
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, USER) });
    if (!user) throw new Error(`test user ${USER} not found`);
    api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user });
    const p = await db.query.intakeParams.findFirst({ where: eq(schema.intakeParams.userId, USER) });
    paramsBefore = p?.data ?? null;
    const data = JSON.stringify({ ...(JSON.parse(paramsBefore ?? "{}") as object), state: "FL", captionName: "Pat Example", opponentName: "Acme Collections LLC" });
    await db.insert(schema.intakeParams).values({ userId: USER, data }).onDuplicateKeyUpdate({ set: { data } });
    [{ id: exhibitId }] = await db.insert(schema.fcbaStatements).values({
      userId: USER, fileKey: `tpl-test-${Date.now()}`, fileName: "validation notice.pdf", exhibitLabel: "Exhibit Y8", category: "correspondence", folder: "test", docDate: "2026-11-20",
    }).$returningId();
  });
  afterAll(async () => {
    const rows = await db.select().from(schema.templateRevisions).where(eq(schema.templateRevisions.userId, USER));
    for (const r of rows) if (r.outputId) await db.delete(schema.outputDeliverables).where(eq(schema.outputDeliverables.id, r.outputId));
    await db.delete(schema.templateRevisions).where(eq(schema.templateRevisions.userId, USER));
    await db.delete(schema.fcbaStatements).where(eq(schema.fcbaStatements.id, exhibitId));
    if (paramsBefore === null) await db.delete(schema.intakeParams).where(eq(schema.intakeParams.userId, USER));
    else await db.update(schema.intakeParams).set({ data: paramsBefore }).where(eq(schema.intakeParams.userId, USER));
  });

  const input = (o: object = {}) => ({
    title: "Validation dispute", kind: "validation" as const,
    original: "[Date]\nTo: [Collector Name]\nRe: Your letter\n\nUnder the FDCPA I dispute this debt. See Exhibit 1.\n\n[Your Name]",
    selections: { exhibitIds: [exhibitId], priorExhibitIds: [exhibitId], violationIds: [], startDate: "2026-11-22" }, ...o,
  });

  it("runs the locks, logs decisions, approves, locks and hands off", async () => {
    const { id } = await api.templates.save(input());
    let t = (await api.templates.load()).revisions.find((x) => x.id === id)!;
    expect(t.text).toMatch(/To: Acme Collections LLC/);
    expect(t.text).toMatch(/Pat Example/);
    expect(t.text).toMatch(/FDCPA \(15 U\.S\.C\. § 1692g\(b\)\)/);
    expect(t.text).toMatch(/See Exhibit Y8\./);
    expect(t.text).toMatch(/Prior-stage evidence: Exhibit Y8/);
    expect(t.text).toMatch(/2026-12-22/);
    expect(t.status).toMatch(/^Needs-user-input/);
    const statute = t.changes.find((c) => c.lock === "statute" && c.before.includes("FDCPA"))!;
    await api.templates.decide({ id, changeId: statute.id, accept: false });
    t = (await api.templates.load()).revisions.find((x) => x.id === id)!;
    expect(t.text).not.toMatch(/FDCPA \(15/);
    expect(t.log.at(-1)?.action).toMatch(/Statute-lock: rejected/);
    await expect(api.templates.sendToOutput({ id })).rejects.toThrow(/Approve/);
    await api.templates.approve({ id });
    await expect(api.templates.save({ ...input(), id })).rejects.toThrow(/locked/);
    await expect(api.templates.remove({ id })).rejects.toThrow(/stay on file/);
    const { outputId } = await api.templates.sendToOutput({ id });
    const out = (await api.output.load()).deliverables.find((x) => x.id === outputId)!;
    expect(out.kind).toBe("notice");
    expect(out.body).toMatch(/NEED FROM YOU/);
    expect(out.nextDate).toBe("2026-12-22");
    const again = await api.templates.reviseAgain({ id });
    expect((await api.templates.load()).revisions.find((x) => x.id === again.id)?.approvedAt).toBeNull();
  });

  it("refuses others' records and serves the app", async () => {
    await expect(api.templates.save(input({ selections: { exhibitIds: [999999999], priorExhibitIds: [], violationIds: [] } }))).rejects.toThrow(/exhibit was not found/);
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    expect((await app.request("/api/mobile/templates")).status).toBe(401);
    const created = await app.request("/api/mobile/templates", { method: "POST", headers: auth, body: JSON.stringify(input()) });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { revisions: { id: number; changes: { id: string }[] }[]; kinds: unknown[] };
    expect(body.kinds).toHaveLength(8);
    const mine = body.revisions[0];
    expect((await app.request(`/api/mobile/templates/${mine.id}/changes`, { method: "POST", headers: auth, body: JSON.stringify({ changeId: mine.changes[0].id, accept: false }) })).status).toBe(200);
    expect((await app.request(`/api/mobile/templates/${mine.id}`, { method: "PUT", headers: auth, body: JSON.stringify({ ...input(), kind: "nope" }) })).status).toBe(400);
    expect((await app.request(`/api/mobile/templates/${mine.id}`, { method: "DELETE", headers: auth })).status).toBe(200);
  });
});
