/**
 * Debt-collection lawsuit page against a real MySQL/MariaDB database: staff save the complaint facts, the client
 * sees them with the deadline estimate and video script, and clients cannot edit or reach another client's case.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/lawsuit.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");
const CASE_NO = "LAWSUIT-TEST-1";

describe.skipIf(!run)("debt-collection lawsuit (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let client: Caller;
  let office: Caller;
  let caseId = 0;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let and: typeof import("drizzle-orm")["and"];
  let eq: typeof import("drizzle-orm")["eq"];

  const clean = () => db.delete(schema.courtCases).where(and(eq(schema.courtCases.userId, USER), eq(schema.courtCases.caseNumber, CASE_NO)));

  beforeAll(async () => {
    const { appRouter } = await import("../../api/router");
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    ({ and, eq } = await import("drizzle-orm"));
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, USER) });
    if (!user) throw new Error(`test user ${USER} not found`);
    const ctx = { req: new Request("http://localhost/"), resHeaders: new Headers(), user };
    client = appRouter.createCaller(ctx);
    office = appRouter.createCaller({ ...ctx, staff: { id: 999999996, role: "admin" } as never });
    await clean();
    const [{ id }] = await db.insert(schema.courtCases).values({ userId: USER, title: "Test lawsuit", plaintiff: "Example Bank", defendant: "Smoke Tester", state: "FL", county: "Miami-Dade", caseNumber: CASE_NO }).$returningId();
    caseId = id;
  });
  afterAll(clean);

  it("staff save the complaint facts; the client sees them with the estimate and script", async () => {
    await office.lawsuit.saveFacts({ id: caseId, plaintiff: "LVNV Funding LLC", court: "County Court", courtLevel: "county", caseNumber: CASE_NO, filedOn: "2026-10-01", servedOn: "2026-10-09", originalCreditor: "Example Card Bank", accountType: "credit card", chargeOffDate: "2024-03-31", lastPaymentDate: "", allegedBalance: 2451 });
    const c = (await client.lawsuit.list()).find((x) => x.id === caseId)!;
    expect(c).toMatchObject({ plaintiff: "LVNV Funding LLC", allegedBalance: 2451, courtLevel: "county", lastPaymentDate: null, debtBuyer: true });
    expect(c.estimate.date).toBe("2026-10-29");
    expect(c.script).toHaveLength(8);
    expect(c.script[2].narration).toContain("$2,451.00");
  });

  it("the client asks for help once; staff see when; the promo video is there for clients with no case", async () => {
    await client.lawsuit.requestHelp({ id: caseId });
    const first = (await client.lawsuit.list()).find((x) => x.id === caseId)!.helpRequestedAt;
    expect(first).toBeTruthy();
    await client.lawsuit.requestHelp({ id: caseId });
    expect((await office.lawsuit.list()).find((x) => x.id === caseId)!.helpRequestedAt).toEqual(first);
    await expect(client.lawsuit.requestHelp({ id: 2_000_000_000 })).rejects.toThrow(/not on your file/);
    expect((await client.lawsuit.promo()).map((s) => s.key)).toEqual(["hook", "papers", "breakdown", "help", "next"]);
  });

  it("clients cannot edit facts and staff cannot edit a case off this client's file", async () => {
    await expect(client.lawsuit.saveFacts({ id: caseId, plaintiff: "Someone Else" })).rejects.toThrow(/back office/);
    await expect(office.lawsuit.saveFacts({ id: 2_000_000_000, plaintiff: "Someone Else" })).rejects.toThrow(/not on this client's file/);
  });
});
