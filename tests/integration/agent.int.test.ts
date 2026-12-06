/**
 * Back-office AI agent against a real database, with a fake reader in place of Claude: a document is read once,
 * its drafts are stored as proposals, accepted entries land in their modules, rejected ones don't, and only staff
 * with a picked client can use it.
 *   RT_INTEGRATION_DB=1 npx vitest run --config vitest.integration.config.ts tests/integration/agent.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DocumentReading } from "../../api/agent-router";

const run = process.env.RT_INTEGRATION_DB === "1";

describe.skipIf(!run)("back-office AI agent (integration)", () => {
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let agent: typeof import("../../api/agent-router");
  let appRouter: typeof import("../../api/router")["appRouter"];
  let client: typeof import("../../db/schema")["users"]["$inferSelect"];
  let docId = 0;
  let USER = 0;
  const union = `local:agent-${Date.now()}@example.test`;
  const key = `test/agent-${Date.now()}.txt`;
  const staff = { id: 999999997, role: "admin" as const } as never;

  const reading: DocumentReading = {
    docType: "court_summons", summary: "Summons from County Court, Example Bank v. Smoke Tester.", suggestedPage: "cases", sheetTitle: "Summons",
    sheet: [{ key: "furnisher", value: "Example Bank" }, { key: "amount", value: "2,400.00" }],
    courtCase: { title: "Example Bank v. Smoke Tester", plaintiff: "Example Bank", defendant: "Smoke Tester", court: "County Court", caseNumber: "AGENT-TEST-1", caseType: null, filedOn: "2026-10-01", servedOn: null, nextDeadline: null, deadlineLabel: null, notes: null },
    tradelines: [], events: [{ date: "2026-10-01", event: "Complaint filed (agent test)" }],
  };

  const clean = async () => {
    await db.delete(schema.agentProposals).where(eq(schema.agentProposals.userId, USER));
    await db.delete(schema.courtCases).where(eq(schema.courtCases.caseNumber, "AGENT-TEST-1"));
    await db.delete(schema.intakeEvents).where(eq(schema.intakeEvents.event, "Complaint filed (agent test)"));
    await db.delete(schema.intakeSheets).where(eq(schema.intakeSheets.title, "Summons"));
    if (docId) await db.delete(schema.documents).where(eq(schema.documents.id, docId));
    await db.delete(schema.clientProfiles).where(eq(schema.clientProfiles.userId, USER));
    await db.delete(schema.users).where(eq(schema.users.id, USER));
  };

  beforeAll(async () => {
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    eq = (await import("drizzle-orm")).eq;
    agent = await import("../../api/agent-router");
    ({ appRouter } = await import("../../api/router"));
    const { blob } = await import("../../api/lib/blob");
    await db.insert(schema.users).values({ unionId: union, name: "Agent Test", username: `agent${Date.now()}`, email: union.slice(6), role: "user" });
    client = (await db.query.users.findFirst({ where: eq(schema.users.unionId, union) }))!;
    USER = client.id;
    await db.insert(schema.clientProfiles).values({ userId: USER, state: "FL", county: "Miami-Dade" });
    await blob().put(key, new TextEncoder().encode("SUMMONS — Example Bank v. Smoke Tester"), "text/plain");
    const [{ id }] = await db.insert(schema.documents).values({ userId: USER, fileKey: key, fileName: "summons.txt", contentType: "text/plain", size: 40, category: "court", folder: "Court Summons and Complaints" }).$returningId();
    docId = id;
  });
  afterAll(clean);

  it("reads each document once and stores drafts, not module rows", async () => {
    let prompt = "";
    const fake = async (o: { prompt: string }) => { prompt = o.prompt; return reading; };
    const first = await agent.readNextDocument(USER, fake);
    expect(first.read).toBe("summons.txt");
    expect(prompt).toMatch(/county Miami-Dade/);
    const again = await agent.readNextDocument(USER, fake);
    expect(again.read).toBeNull();
    const rows = await db.select().from(schema.agentProposals).where(eq(schema.agentProposals.userId, USER));
    expect(rows.map((r) => r.kind).sort()).toEqual(["case", "event", "note", "sheet"]);
    expect(await db.select().from(schema.courtCases).where(eq(schema.courtCases.caseNumber, "AGENT-TEST-1"))).toHaveLength(0);
  });

  it("only staff with a client picked can use it", async () => {
    const asClient = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client });
    await expect(asClient.agent.load()).rejects.toThrow(/Choose a client/);
  });

  it("accepting saves to the module; rejecting doesn't; decisions are final", async () => {
    const api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client, staff });
    const { proposals } = await api.agent.load();
    const kase = proposals.find((p) => p.kind === "case")!;
    const event = proposals.find((p) => p.kind === "event")!;
    await api.agent.decide({ id: kase.id, accept: true });
    await api.agent.decide({ id: event.id, accept: false });
    const cases = await db.select().from(schema.courtCases).where(eq(schema.courtCases.caseNumber, "AGENT-TEST-1"));
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ userId: USER, state: "FL", county: "Miami-Dade", filedOn: "2026-10-01" });
    expect(await db.select().from(schema.intakeEvents).where(eq(schema.intakeEvents.event, "Complaint filed (agent test)"))).toHaveLength(0);
    await expect(api.agent.decide({ id: kase.id, accept: true })).rejects.toThrow(/already decided/);
    const all = await api.agent.acceptAll({});
    expect(all).toEqual({ accepted: 1, failed: [] }); // the sheet
    const sheets = await db.select().from(schema.intakeSheets).where(eq(schema.intakeSheets.title, "Summons"));
    expect(sheets).toHaveLength(1);
    expect(sheets[0].confirmed).toBe(false); // still goes through the intake review gate
  });
});
