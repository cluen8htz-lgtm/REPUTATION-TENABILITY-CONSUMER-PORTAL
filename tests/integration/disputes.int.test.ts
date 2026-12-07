/**
 * Dispute Center against a real MySQL/MariaDB database: bureau packets on create, the approval gate, the Doctrine 1
 * lock on furnisher letters, the Proof of service link, violation rows, ownership, and the app API.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/disputes.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");

describe.skipIf(!run)("dispute center (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let violationsBefore = 0;

  const clean = async () => {
    await db.delete(schema.disputeRounds).where(eq(schema.disputeRounds.userId, USER));
    await db.delete(schema.disputeCases).where(eq(schema.disputeCases.userId, USER));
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
    violationsBefore = (await api.fcba.violationLog()).length;
  });
  afterAll(async () => {
    const rows = await api.fcba.violationLog();
    for (const r of rows.slice(violationsBefore)) await api.fcba.removeViolation({ id: r.id });
    await clean();
  });

  const item = { field: "Payment History Profile (18)", reported: "30 days late Mar 2024", correct: "Paid on time", why: "Bank statement shows the payment cleared 2024-03-02." };

  it("creates a dispute with one packet per bureau and enforces approval before mailing", async () => {
    const { id } = await api.disputes.save({ furnisher: "Dade County FCU", accountLast4: "0815", playbook: "late_payments", items: [item], reportPulledDate: "2026-10-01", exhibitIds: [] });
    const d = (await api.disputes.load()).disputes.find((x) => x.id === id)!;
    expect(d.rounds.map((r) => r.bureau)).toEqual(["experian", "equifax", "transunion"]);
    expect(d.next).toMatch(/approve the Experian packet/);
    expect(d.rounds[0].letter).toContain('Payment History Profile (18): reported as "30 days late Mar 2024"');
    await expect(api.disputes.updateRound({ id: d.rounds[0].id, mailedDate: "2026-10-02" })).rejects.toThrow(/approve the packet/);
    await expect(api.disputes.addRound({ disputeId: id, kind: "furnisher_direct" })).rejects.toThrow(/Bureau first/);
  });

  it("unlocks the furnisher only after the bureau cycle, then suggests violation rows", async () => {
    const d0 = (await api.disputes.load()).disputes[0];
    for (const r of d0.rounds) {
      await api.disputes.updateRound({ id: r.id, approved: true });
      await api.disputes.updateRound({ id: r.id, mailedDate: "2026-10-02", deliveredDate: "2026-10-06" });
      await api.disputes.updateRound({ id: r.id, result: r.bureau === "experian" ? "verified" : "corrected", resultDate: "2026-10-30" });
    }
    await expect(api.disputes.updateRound({ id: d0.rounds[0].id, approved: false })).rejects.toThrow(/already mailed/);
    let d = (await api.disputes.load()).disputes[0];
    expect(d.gate.open).toBe(true);
    expect(d.suggestions.map((s) => s.statute)).toEqual(["15 U.S.C. § 1681i(a)(1)(A)", "15 U.S.C. § 1681e(b)"]);
    await api.disputes.addRound({ disputeId: d.id, kind: "furnisher_direct" });
    await expect(api.disputes.addRound({ disputeId: d.id, kind: "furnisher_direct" })).rejects.toThrow(/already started/);
    await expect(api.disputes.addRound({ disputeId: d.id, kind: "escalation" })).rejects.toThrow(/Mail the furnisher/);
    d = (await api.disputes.load()).disputes[0];
    const direct = d.rounds.find((r) => r.kind === "furnisher_direct")!;
    expect(direct.letter).toMatch(/Experian: disputed 2026-10-02; result: Verified/);
    await api.disputes.updateRound({ id: direct.id, approved: true });
    await api.disputes.updateRound({ id: direct.id, mailedDate: "2026-11-01", deliveredDate: "2026-11-03", result: "verified", resultDate: "2026-11-20" });
    d = (await api.disputes.load()).disputes[0];
    expect(d.suggestions.map((s) => s.statute)).toEqual(expect.arrayContaining(["15 U.S.C. § 1681s-2(a)(7)", "15 U.S.C. § 1681s-2(b)"]));
    expect(d.next).toMatch(/escalation letter/);
  });

  it("accepts a suggestion into the violation log exactly once", async () => {
    const d = (await api.disputes.load()).disputes[0];
    const s = d.suggestions.find((x) => x.statute === "15 U.S.C. § 1681s-2(a)(7)")!;
    const r = await api.disputes.acceptViolation({ disputeId: d.id, key: s.key });
    expect(r.solRule).toMatch(/No private right of action/); // § 1681s-2(a) duties: evidence only, no suit deadline
    expect(r.solDeadline).toBeNull();
    expect(s.basis).toMatch(/^Evidence only — no private claim/);
    await expect(api.disputes.acceptViolation({ disputeId: d.id, key: s.key })).rejects.toThrow(/already logged/);
    const after = (await api.disputes.load()).disputes[0];
    expect(after.accepted.map((x) => x.key)).toEqual([s.key]);
    expect((await api.fcba.violationLog()).some((v) => v.statute === "15 U.S.C. § 1681s-2(a)(7)" && v.defendant === "Dade County FCU")).toBe(true);
  });

  it("rejects other users' records and bad links", async () => {
    await expect(api.disputes.updateRound({ id: 999999999, approved: true })).rejects.toThrow(/not found/);
    const d = (await api.disputes.load()).disputes[0];
    await expect(api.disputes.save({ id: d.id, furnisher: "X", accountLast4: "1", items: [], exhibitIds: [999999999] })).rejects.toThrow(/exhibit was not found/);
    await expect(api.disputes.removeRound({ id: d.rounds[0].id })).rejects.toThrow(/can't be removed/);
    const esc = d.rounds.find((r) => r.kind === "furnisher_direct")!;
    await expect(api.disputes.updateRound({ id: esc.id, serviceEntryId: 999999999 })).rejects.toThrow(/Proof of service/);
  });

  it("serves the same Dispute Center to the app", async () => {
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    expect((await app.request("/api/mobile/disputes")).status).toBe(401);
    const created = await app.request("/api/mobile/disputes", { method: "POST", headers: auth, body: JSON.stringify({ furnisher: "LVNV Funding", accountLast4: "4796", playbook: "collection", items: [{ ...item, field: "Original creditor (K1)" }] }) });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { disputes: { id: number; rounds: { id: number; kind: string }[] }[]; playbooks: unknown[]; fields: unknown[] };
    expect(body.playbooks).toHaveLength(5);
    const mine = body.disputes.at(-1)!;
    expect(mine.rounds).toHaveLength(3);
    expect((await app.request(`/api/mobile/disputes/rounds/${mine.rounds[0].id}`, { method: "PATCH", headers: auth, body: JSON.stringify({ mailedDate: "2026-12-01" }) })).status).toBe(400);
    expect((await app.request(`/api/mobile/disputes/rounds/${mine.rounds[0].id}`, { method: "PATCH", headers: auth, body: JSON.stringify({ approved: true }) })).status).toBe(200);
    expect((await app.request(`/api/mobile/disputes/${mine.id}/rounds`, { method: "POST", headers: auth, body: JSON.stringify({ kind: "furnisher_direct" }) })).status).toBe(400);
    expect((await app.request(`/api/mobile/disputes/${mine.id}`, { method: "PUT", headers: auth, body: JSON.stringify({ furnisher: "LVNV Funding LLC", accountLast4: "4796", playbook: "collection", items: [] }) })).status).toBe(200);
    // "Verified as accurate" without the 30-day (a)(7) notice reaches the app as a § 1681s-2(b) row and in the escalation letter.
    type AppDispute = { id: number; furnisher: string; suggestions: { key: string; statute: string; basis: string }[]; rounds: { kind: string; letter: string }[] };
    const dade = ((await (await app.request("/api/mobile/disputes", { headers: auth })).json()) as { disputes: AppDispute[] }).disputes.find((x) => x.furnisher === "Dade County FCU")!;
    const a7 = dade.suggestions.find((x) => x.key.endsWith("-s2b-a7"))!;
    expect(a7.statute).toBe("15 U.S.C. § 1681s-2(b)");
    expect(a7.basis).toMatch(/verified as accurate without producing the § 1681s-2\(a\)\(7\) notice[\s\S]*did not conduct a reasonable investigation/);
    const esc = await app.request(`/api/mobile/disputes/${dade.id}/rounds`, { method: "POST", headers: auth, body: JSON.stringify({ kind: "escalation" }) });
    expect(esc.status).toBe(201);
    const withEsc = ((await esc.json()) as { disputes: AppDispute[] }).disputes.find((x) => x.id === dade.id)!;
    expect(withEsc.rounds.find((r) => r.kind === "escalation")!.letter).toMatch(/verified as accurate, but you did not produce the notice[\s\S]*not a reasonable investigation under § 1681s-2\(b\)/);
    const del = await app.request(`/api/mobile/disputes/${mine.id}`, { method: "DELETE", headers: auth });
    expect(((await del.json()) as { disputes: unknown[] }).disputes).toHaveLength(1);
  });
});
