/**
 * Intake module against a real MySQL/MariaDB database: questionnaire, extraction sheets (red flags, review gate,
 * ownership), master timeline, routing, and the app API.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/intake.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");

describe.skipIf(!run)("intake module (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];

  const clean = async () => {
    await db.delete(schema.intakeParams).where(eq(schema.intakeParams.userId, USER));
    await db.delete(schema.intakeSheets).where(eq(schema.intakeSheets.userId, USER));
    await db.delete(schema.intakeEvents).where(eq(schema.intakeEvents.userId, USER));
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
  });
  afterAll(clean);

  it("saves the questionnaire and routes the case", async () => {
    await api.intake.saveParams({ opponentName: "LVNV Funding LLC", opponentRole: "debt_buyer", state: "FL", suitServed: "2026-11-20", theories: ["collection_suit", "fcra_metro2"], documents: ["summons"], junk: "dropped" });
    const d = await api.intake.load();
    expect(d.params).toEqual({ opponentName: "LVNV Funding LLC", opponentRole: "debt_buyer", state: "FL", suitServed: "2026-11-20", theories: ["collection_suit", "fcra_metro2"], documents: ["summons"] });
    expect(d.caseParamsMd).toContain("Opponent's legal name: LVNV Funding LLC");
    expect(d.routes.find((r) => r.link === "/portal/cases")?.why).toContain("2026-12-10");
    expect(d.clocks.find((c) => c.label.startsWith("Answer"))?.date).toBe("2026-12-10");
    expect(d.missingDocs).toContain("Tri-bureau credit reports");
    expect(d.timeline.some((r) => r.event === "Suit served")).toBe(true);
    await expect(api.intake.saveParams({ suitServed: "Nov 20" })).rejects.toThrow(/YYYY-MM-DD/);
  });

  it("flags extraction sheets and enforces the review gate", async () => {
    await api.intake.saveSheet({ title: "Experian report", values: { furnisher: "LVNV Funding", accountLast4: "4796", f17a: "93", f21: "900", originalAmount: 713, dofd: "2023-10-18", disputeOpen: true } });
    let d = await api.intake.load();
    const s = d.sheets[0];
    expect(s.flags.map((f) => f.code).sort()).toEqual(["RF-3", "RF-4", "RF-7"]);
    expect(d.routes[0].module).toBe("Confirm extraction sheets");
    await api.intake.confirmSheet({ id: s.id, confirmed: true });
    d = await api.intake.load();
    expect(d.sheets[0].confirmed).toBe(true);
    expect(d.routes.some((r) => r.module === "Confirm extraction sheets")).toBe(false);
    await api.intake.saveSheet({ id: s.id, title: "Experian report", values: { ...s.values, k1: "Credit One Bank" } });
    d = await api.intake.load();
    expect(d.sheets[0].confirmed).toBe(false); // an edit re-opens the gate
    expect(d.sheets[0].flags.map((f) => f.code)).not.toContain("RF-3");
    await expect(api.intake.saveSheet({ exhibitId: 999999999, values: {} })).rejects.toThrow(/not found/);
    await expect(api.intake.confirmSheet({ id: 999999999, confirmed: true })).rejects.toThrow(/not found/);
  });

  it("adds and removes manual timeline rows", async () => {
    await api.intake.addEvent({ date: "2026-11-25", event: "Called the clerk: no default entered" });
    let d = await api.intake.load();
    const row = d.timeline.find((r) => r.origin === "manual")!;
    expect(d.timelineCsv).toContain("Called the clerk");
    await api.intake.removeEvent({ id: row.id! });
    d = await api.intake.load();
    expect(d.timeline.some((r) => r.origin === "manual")).toBe(false);
  });

  it("serves the same intake to the app", async () => {
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    expect((await app.request("/api/mobile/intake")).status).toBe(401);
    const got = (await (await app.request("/api/mobile/intake", { headers: auth })).json()) as { questionnaire: unknown[]; sheetSections: unknown[]; sheets: { id: number }[] };
    expect(got.questionnaire).toHaveLength(6);
    expect(got.sheetSections).toHaveLength(4);
    const added = await app.request("/api/mobile/intake/sheets", { method: "POST", headers: auth, body: JSON.stringify({ title: "Statement", values: { f17a: "11", f22: 40 } }) });
    expect(added.status).toBe(201);
    const body = (await added.json()) as { sheets: { id: number; flags: { code: string }[] }[] };
    const mine = body.sheets.at(-1)!;
    expect(mine.flags.map((f) => f.code)).toContain("RF-1");
    expect((await app.request(`/api/mobile/intake/sheets/${mine.id}/confirm`, { method: "POST", headers: auth, body: JSON.stringify({ confirmed: true }) })).status).toBe(200);
    expect((await app.request("/api/mobile/intake/sheets", { method: "POST", headers: auth, body: JSON.stringify({ values: { dofd: "soon" } }) })).status).toBe(400);
    expect((await app.request("/api/mobile/intake/params", { method: "PUT", headers: auth, body: JSON.stringify({ state: "CA", theories: ["fcba"] }) })).status).toBe(200);
    expect((await app.request("/api/mobile/intake/events", { method: "POST", headers: auth, body: JSON.stringify({ date: "2026-12-01", event: "Mailed dispute" }) })).status).toBe(201);
    const del = await app.request(`/api/mobile/intake/sheets/${mine.id}`, { method: "DELETE", headers: auth });
    expect(((await del.json()) as { sheets: unknown[] }).sheets).toHaveLength(1);
    expect((await app.request("/api/mobile/intake/sheets/abc", { method: "DELETE", headers: auth })).status).toBe(400);
  });
});
