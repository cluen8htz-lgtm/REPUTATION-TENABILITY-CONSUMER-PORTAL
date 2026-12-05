/**
 * The Operator against a real MySQL/MariaDB database: rule checks from live records, the per-file output contract,
 * the Rule 6 injury question, accepting a suggested violation row, the Rule 8 backup, ownership and the app API.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/operator.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");

describe.skipIf(!run)("the operator (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let caseBefore: { defendant: string | null; matter: string | null } | null = null;
  const ids: number[] = [];

  const clean = async () => {
    for (const id of ids) {
      await db.delete(schema.fcbaViolationLog).where(eq(schema.fcbaViolationLog.exhibitId, id));
      await db.delete(schema.operatorNotes).where(eq(schema.operatorNotes.exhibitId, id));
      await db.delete(schema.fcbaStatements).where(eq(schema.fcbaStatements.id, id));
    }
    await db.delete(schema.operatorState).where(eq(schema.operatorState.userId, USER));
  };

  beforeAll(async () => {
    const { appRouter } = await import("../../api/router");
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    eq = (await import("drizzle-orm")).eq;
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, USER) });
    if (!user) throw new Error(`test user ${USER} not found`);
    api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user });
    const info = await db.query.fcbaCaseInfo.findFirst({ where: eq(schema.fcbaCaseInfo.userId, USER) });
    caseBefore = info ? { defendant: info.defendant, matter: info.matter } : null;
    await db.insert(schema.fcbaCaseInfo).values({ userId: USER, defendant: "Experian", matter: "Test" }).onDuplicateKeyUpdate({ set: { defendant: "Experian" } });
    for (const [name, category, proves] of [["experian_results.pdf", "responses", "Experian verified the late mark"], ["capital one denial.pdf", "scores", null]] as const) {
      const [{ id }] = await db.insert(schema.fcbaStatements).values({
        userId: USER, fileKey: `op-test-${name}-${Date.now()}`, fileName: name, exhibitLabel: `Exhibit Z${ids.length}`, category, folder: "test", docDate: "2026-11-02",
        source: "", proves, storedAs: `2026-11-02_ExhibitZ_${name}`,
      }).$returningId();
      ids.push(id);
    }
  });
  afterAll(async () => {
    await clean();
    if (caseBefore) await db.update(schema.fcbaCaseInfo).set(caseBefore).where(eq(schema.fcbaCaseInfo.userId, USER));
    else await db.delete(schema.fcbaCaseInfo).where(eq(schema.fcbaCaseInfo.userId, USER));
  });

  it("classifies files, writes the output contract and flags the rules", async () => {
    const o = await api.operator.load();
    const res = o.files.find((f) => f.id === ids[0])!;
    expect(res.blueprintFolder).toBe("Correspondence Received");
    expect(res.hint?.statute).toBe("15 U.S.C. § 1681i(a)");
    expect(res.contract).toMatch(/6\. STATUS: Filed \d{2}:\d{2}/);
    expect(res.contract).not.toMatch(/pending/i);
    const denial = o.files.find((f) => f.id === ids[1])!;
    expect(denial.injuryLikely).toBe(true);
    const r = Object.fromEntries(o.rules.map((x) => [x.rule, x]));
    expect(r[2].items.join(" ")).toMatch(/experian_results/);
    expect(r[5].tone).toBe("warn");
    expect(r[6].items.join(" ")).toMatch(/denial.pdf\) — likely yes/);
    expect(o.backupDue).toBe(true);
  });

  it("answers the injury question, accepts a suggested row and backs up", async () => {
    await api.operator.answerInjury({ exhibitId: ids[1], injury: "yes", injuryNote: "Denied a card on 2026-11-01" });
    await expect(api.operator.acceptHint({ exhibitId: ids[0], basis: "too short" })).rejects.toThrow(/specific/);
    const ok = await api.operator.acceptHint({ exhibitId: ids[0], basis: "Experian verified the 30-day late mark for March 2024 though Exhibit A shows the payment cleared on time." });
    expect(ok.solDeadline).toBeTruthy();
    await expect(api.operator.acceptHint({ exhibitId: ids[0], basis: "Experian verified the 30-day late mark for March 2024 again." })).rejects.toThrow(/no open suggestion/);
    const b = await api.operator.backup();
    const parsed = JSON.parse(b.json);
    expect(parsed.format).toBe("reputation-tenability-backup");
    expect(JSON.stringify(parsed)).not.toMatch(/fileKey|"userId"/);
    const o = await api.operator.load();
    expect(o.backupDue).toBe(false);
    expect(o.files.find((f) => f.id === ids[0])?.hint).toBeNull();
    expect(o.files.find((f) => f.id === ids[1])?.contract).toMatch(/Yes — Denied a card/);
    await expect(api.operator.answerInjury({ exhibitId: 999999999, injury: "no" })).rejects.toThrow(/not found/);
  });

  it("serves the same console to the app", async () => {
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    expect((await app.request("/api/mobile/operator")).status).toBe(401);
    const res = await app.request("/api/mobile/operator", { headers: auth });
    const body = (await res.json()) as { rules: unknown[]; files: { id: number }[]; folders: unknown[] };
    expect(body.rules).toHaveLength(10);
    expect(body.folders).toHaveLength(6);
    expect((await app.request(`/api/mobile/operator/exhibits/${ids[0]}/injury`, { method: "PUT", headers: auth, body: JSON.stringify({ injury: "no" }) })).status).toBe(200);
    expect((await app.request(`/api/mobile/operator/exhibits/${ids[0]}/injury`, { method: "PUT", headers: auth, body: JSON.stringify({ injury: "maybe" }) })).status).toBe(400);
    const bk = await app.request("/api/mobile/operator/backup", { method: "POST", headers: auth });
    expect(((await bk.json()) as { fileName: string }).fileName).toMatch(/^\d{4}-\d{2}-\d{2}_rt-backup\.json$/);
  });
});
