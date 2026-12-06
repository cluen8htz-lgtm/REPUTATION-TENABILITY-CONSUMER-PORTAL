/**
 * Output contract against a real MySQL/MariaDB database: the Section 13 block from live records, THE CHIEF's gates,
 * shipping (frozen text, locked record), ownership and the app API.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/output.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");

describe.skipIf(!run)("output contract (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let paramsBefore: string | null = null;
  let exhibitId = 0;
  let violationId = 0;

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
    await db.insert(schema.intakeParams).values({ userId: USER, data: JSON.stringify({ state: "FL" }) }).onDuplicateKeyUpdate({ set: { data: JSON.stringify({ ...(JSON.parse(paramsBefore ?? "{}") as object), state: "FL" }) } });
    [{ id: exhibitId }] = await db.insert(schema.fcbaStatements).values({
      userId: USER, fileKey: `out-test-${Date.now()}`, fileName: "dispute.pdf", exhibitLabel: "Exhibit Y9", category: "disputes", folder: "test", docDate: "2026-11-02",
      source: "Me", proves: "Dispute mailed", storedAs: "2026-11-02_ExhibitY9_dispute.pdf",
    }).$returningId();
    [{ id: violationId }] = await db.insert(schema.fcbaViolationLog).values({
      userId: USER, violationDate: "2026-12-02", defendant: "Experian", statute: "15 U.S.C. § 1681i(a)", basis: "No result in 30 days", solDeadline: "2028-12-02", solRule: "FCRA 2 yr",
    }).$returningId();
  });
  afterAll(async () => {
    await db.delete(schema.outputDeliverables).where(eq(schema.outputDeliverables.userId, USER));
    await db.delete(schema.fcbaViolationLog).where(eq(schema.fcbaViolationLog.id, violationId));
    await db.delete(schema.fcbaStatements).where(eq(schema.fcbaStatements.id, exhibitId));
    if (paramsBefore === null) await db.delete(schema.intakeParams).where(eq(schema.intakeParams.userId, USER));
    else await db.update(schema.intakeParams).set({ data: paramsBefore }).where(eq(schema.intakeParams.userId, USER));
  });

  const draft = {
    title: "Experian dispute", kind: "letter" as const, body: "Dear [NAME], under the FCRA, 15 U.S.C. § 1681i(a), status pending.",
    violationIds: [] as number[], precedentIds: [] as number[], truthAttested: false,
  };

  it("gates a draft and blocks shipping until every gate passes", async () => {
    const { id } = await api.output.save(draft);
    let o = await api.output.load();
    let d = o.deliverables.find((x) => x.id === id)!;
    expect(d.status).toBe("Needs-user-input");
    expect(d.gates.filter((g) => !g.ok).map((g) => g.key)).toEqual(expect.arrayContaining(["brackets", "pending", "filed", "clock", "risk", "truth"]));
    expect(d.block).toMatch(/STATE CONVERSION NOTE \(Florida/);
    await expect(api.output.ship({ id })).rejects.toThrow(/Not ready to ship/);

    await api.output.save({
      ...draft, id, body: "Under the FCRA, 15 U.S.C. § 1681i(a), please reinvestigate.", exhibitId, violationIds: [violationId],
      nextStep: "File suit", nextDate: "2027-01-15", clockBasis: "15 U.S.C. § 1681p", risk: "Bureau may deny receipt.", truthAttested: true,
    });
    o = await api.output.load();
    d = o.deliverables.find((x) => x.id === id)!;
    expect(d.gates.filter((g) => !g.ok)).toEqual([]);
    expect(d.status).toBe("Verified — ready to ship");
    const shipped = await api.output.ship({ id });
    expect(shipped.text).toMatch(/STATUS: Filed as Exhibit Y9[\s\S]*SOL 2028-12-02[\s\S]*COMPLETE — Experian dispute filed as Exhibit Y9/);
    expect(shipped.text).not.toMatch(/pending/i);
    o = await api.output.load();
    expect(o.deliverables.find((x) => x.id === id)!.status).toMatch(/^Shipped /);
    await expect(api.output.save({ ...draft, id })).rejects.toThrow(/locked/);
    await expect(api.output.remove({ id })).rejects.toThrow(/stay on file/);
  });

  it("refuses records that aren't the user's and serves the app", async () => {
    await expect(api.output.save({ ...draft, exhibitId: 999999999 })).rejects.toThrow(/exhibit was not found/);
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    expect((await app.request("/api/mobile/output")).status).toBe(401);
    const created = await app.request("/api/mobile/output", { method: "POST", headers: auth, body: JSON.stringify(draft) });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { deliverables: { id: number; status: string }[]; kinds: unknown[] };
    expect(body.kinds).toHaveLength(5);
    const mine = body.deliverables[0];
    expect(mine.status).toBe("Needs-user-input");
    expect((await app.request(`/api/mobile/output/${mine.id}/ship`, { method: "POST", headers: auth })).status).toBe(400);
    expect((await app.request(`/api/mobile/output/${mine.id}`, { method: "PUT", headers: auth, body: JSON.stringify({ ...draft, kind: "nope" }) })).status).toBe(400);
    expect((await app.request(`/api/mobile/output/${mine.id}`, { method: "DELETE", headers: auth })).status).toBe(200);
  });
});
