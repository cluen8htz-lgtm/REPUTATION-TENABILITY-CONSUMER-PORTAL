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
  let and: typeof import("drizzle-orm")["and"];
  let agent: typeof import("../../api/agent-router");
  let appRouter: typeof import("../../api/router")["appRouter"];
  let client: typeof import("../../db/schema")["users"]["$inferSelect"];
  let docId = 0;
  let USER = 0;
  const union = `local:agent-${Date.now()}@example.test`;
  const key = `test/agent-${Date.now()}.txt`;
  const staff = { id: 999999997, role: "admin" as const } as never;

  const reading: DocumentReading = {
    docType: "court_summons", summary: "Summons from County Court, Example Bank v. Smoke Tester.", docDate: "2026-10-01", proves: "Example Bank sued the client in County Court.", suggestedPage: "cases", sheetTitle: "Summons",
    sheet: [{ key: "furnisher", value: "Example Bank" }, { key: "amount", value: "2,400.00" }],
    courtCase: { title: "Example Bank v. Smoke Tester", plaintiff: "Example Bank", defendant: "Smoke Tester", court: "County Court", caseNumber: "AGENT-TEST-1", caseType: null, filedOn: "2026-10-01", servedOn: null, nextDeadline: null, deadlineLabel: null, notes: null, originalCreditor: null, accountType: null, chargeOffDate: null, lastPaymentDate: null, allegedBalance: null, courtLevel: null },
    tradelines: [], events: [{ date: "2026-10-01", event: "Complaint filed (agent test)" }],
    reportIdentity: null,
    certifiedMail: [{ trackingNumber: "9589 0710 5270 0000 0000 01", addressee: "Example Bank Legal Dept.", mailedDate: "2026-10-05", letter: "Answer copy (agent test)" }],
  };

  const clean = async () => {
    if (USER) await (await import("../../api/account-delete")).deleteAccountData(USER); // every row and file of the test client
  };

  beforeAll(async () => {
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    ({ eq, and } = await import("drizzle-orm"));
    agent = await import("../../api/agent-router");
    ({ appRouter } = await import("../../api/router"));
    const { blob } = await import("../../api/lib/blob");
    await db.insert(schema.users).values({ unionId: union, name: "Agent Test", username: `agent${Date.now()}`, email: union.slice(6), role: "user" });
    client = (await db.query.users.findFirst({ where: eq(schema.users.unionId, union) }))!;
    USER = client.id;
    await db.insert(schema.clientProfiles).values({ userId: USER, state: "FL", county: "Miami-Dade", fullName: "Smoke Tester", address: "1 Main St, Miami, FL 33101" });
    await blob().put(key, new TextEncoder().encode("SUMMONS — Example Bank v. Smoke Tester"), "text/plain");
    const [{ id }] = await db.insert(schema.documents).values({ userId: USER, fileKey: key, fileName: "summons.txt", contentType: "text/plain", size: 40, category: "court", folder: "Court Summons and Complaints" }).$returningId();
    docId = id;
  });
  afterAll(clean);

  it("reads each document once and does the work: evidence, court case, timeline, sheet, certified mail", async () => {
    let prompt = "";
    const fake = async (o: { prompt: string }) => { prompt = o.prompt; return reading; };
    const first = await agent.readNextDocument(USER, fake);
    expect(first.read).toBe("summons.txt");
    expect(prompt).toMatch(/county Miami-Dade/);
    expect((await agent.readNextDocument(USER, fake)).read).toBeNull();
    const rows = await db.select().from(schema.agentProposals).where(eq(schema.agentProposals.userId, USER));
    expect(rows.filter((r) => r.kind !== "note").every((r) => r.status === "accepted")).toBe(true);
    expect(rows.map((r) => r.kind).sort()).toEqual(["case", "event", "exhibit", "mail", "note", "sheet"]);
    const [exhibit] = await db.select().from(schema.fcbaStatements).where(eq(schema.fcbaStatements.userId, USER));
    expect(exhibit).toMatchObject({ fileName: "summons.txt", docDate: "2026-10-01", proves: "Example Bank sued the client in County Court." });
    expect(exhibit.exhibitLabel).toMatch(/^Exhibit /);
    const cases = await db.select().from(schema.courtCases).where(eq(schema.courtCases.userId, USER));
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ caseNumber: "AGENT-TEST-1", state: "FL", county: "Miami-Dade", filedOn: "2026-10-01" });
    const events = await db.select().from(schema.intakeEvents).where(eq(schema.intakeEvents.userId, USER));
    expect(events).toHaveLength(1);
    expect(events[0].exhibitId).toBe(exhibit.id); // linked to the filed exhibit
    const sheets = await db.select().from(schema.intakeSheets).where(eq(schema.intakeSheets.userId, USER));
    expect(sheets).toHaveLength(1);
    expect(sheets[0].confirmed).toBe(false); // still goes through the intake review gate
    const mail = await db.select().from(schema.serviceRegister).where(eq(schema.serviceRegister.userId, USER));
    expect(mail.map((m) => m.trackingNumber)).toEqual(["9589071052700000000001"]);
    const me = await db.select().from(schema.m2Identities).where(eq(schema.m2Identities.userId, USER));
    expect(me[0]).toMatchObject({ bureau: "consumer", names: "Smoke Tester", addresses: "1 Main St, Miami, FL 33101" }); // for the letters
  });

  it("reading again adds nothing twice", async () => {
    const api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client, staff });
    await api.agent.reread({ documentId: docId });
    expect((await agent.readNextDocument(USER, async () => reading)).read).toBe("summons.txt");
    expect(await db.select().from(schema.fcbaStatements).where(eq(schema.fcbaStatements.userId, USER))).toHaveLength(1);
    expect(await db.select().from(schema.courtCases).where(eq(schema.courtCases.userId, USER))).toHaveLength(1);
    expect(await db.select().from(schema.intakeEvents).where(eq(schema.intakeEvents.userId, USER))).toHaveLength(1);
    expect(await db.select().from(schema.intakeSheets).where(eq(schema.intakeSheets.userId, USER))).toHaveLength(1);
    expect(await db.select().from(schema.serviceRegister).where(eq(schema.serviceRegister.userId, USER))).toHaveLength(1);
  });

  it("a credit report fills the audit, and the audit drafts furnisher and bureau letters", async () => {
    const { blob } = await import("../../api/lib/blob");
    const k = `${key}.report`;
    await blob().put(k, new TextEncoder().encode("credit report"), "text/plain");
    await db.insert(schema.documents).values({ userId: USER, fileKey: k, fileName: "report.txt", contentType: "text/plain", size: 13, category: "other", folder: "Other" });
    const t = { bureau: "experian" as const, furnisher: "LVNV Funding", accountRoot: "XXXX9363", role: "debt_buyer" as const, originalCreditor: "Example Bank", accountStatus: "Collection", paymentHistory: null, specialComment: null, ccc: null, ecoa: null, creditLimit: null, highCredit: null, currentBalance: 713, pastDue: 713, dateOpened: "2019-02-01", dofd: "2023-04-01", dateClosed: null, lastPayment: null, dateReported: "2026-10-01", firstReported: null, onRecordUntil: null, reportDate: "2026-10-15", reportNumber: null, excerpt: null };
    await agent.readNextDocument(USER, async () => ({ ...reading, docType: "credit_report", courtCase: null, sheet: [], events: [], certifiedMail: [], tradelines: [t], reportIdentity: { bureau: "experian", names: "SMOKE TESTER", addresses: "1 MAIN ST MIAMI FL", ssnLast4: "XXX-XX-4321", dob: null } }));
    const { loadAudit } = await import("../../api/audit-router");
    const audit = await loadAudit(USER);
    expect(audit.tradelines).toHaveLength(1);
    expect(audit.identities.find((i) => i.bureau === "experian")?.ssnLast4).toBe("4321");
    expect(audit.letters.some((l) => l.kind === "notice_demand" && l.to === "LVNV Funding")).toBe(true);
    expect(audit.letters.some((l) => l.kind === "bureau_dispute")).toBe(true);
    const api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client, staff });
    const { work } = await api.agent.load();
    expect(work).toMatchObject({ tradelines: 1, exhibits: 2 });
    expect(work.letters.length).toBe(audit.letters.length);
    expect(work.certifiedMail).toHaveLength(1);
  });

  it("Read again fills the furnisher address into the same tradeline (no duplicate), even with a slightly different name", async () => {
    const [doc] = await db.select({ id: schema.agentProposals.documentId }).from(schema.agentProposals)
      .where(and(eq(schema.agentProposals.userId, USER), eq(schema.agentProposals.kind, "tradeline")));
    const api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client, staff });
    await api.agent.reread({ documentId: doc.id! });
    const t = { bureau: "experian" as const, furnisher: "LVNV FUNDING LLC", accountRoot: "XXXXXXXX9363", role: "debt_buyer" as const, originalCreditor: "Example Bank", accountStatus: "Collection", paymentHistory: null, specialComment: null, ccc: null, ecoa: null, creditLimit: null, highCredit: null, currentBalance: 713, pastDue: 713, dateOpened: "2019-02-01", dofd: "2023-04-01", dateClosed: null, lastPayment: null, dateReported: "2026-10-01", firstReported: null, onRecordUntil: null, reportDate: "2026-10-15", reportNumber: "1111-2222-33", furnisherAddress: "PO BOX 1269\nGREENVILLE SC 29602", excerpt: null };
    const r = await agent.readNextDocument(USER, async () => ({ ...reading, docType: "credit_report", courtCase: null, sheet: [], events: [], certifiedMail: [], tradelines: [t], reportIdentity: null }));
    expect(r.read).toBe("report.txt");
    const { loadAudit } = await import("../../api/audit-router");
    const audit = await loadAudit(USER);
    expect(audit.tradelines).toHaveLength(1);
    expect(audit.tradelines[0].furnisherAddress).toBe("PO BOX 1269\nGREENVILLE SC 29602");
    const letter = audit.letters.find((l) => l.kind === "notice_demand")!.text;
    expect(letter).toContain("PO BOX 1269\nGREENVILLE SC 29602");
    expect(letter).toContain("Experian (Report ID # 1111-2222-33)");
  });

  it("a client can submit only with contact details saved; submitting stamps the file", async () => {
    const asClient = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client });
    await expect(asClient.agent.submit()).rejects.toThrow(/save your email, phone number on the Contact tab/);
    await asClient.portal.saveIntake({ fullName: "Agent Test", email: "agent@example.test", phone: "305-555-0100", address: "1 Main St, Miami, FL 33101", state: "FL", county: "Miami-Dade", serviceInterest: "Debt-collection lawsuit", contactPreference: "Email" });
    const r = await asClient.agent.submit();
    expect(r.unread).toBe(0); // the summons was already read above
    const p = await db.query.clientProfiles.findFirst({ where: eq(schema.clientProfiles.userId, USER) });
    expect(p?.intakeCompleted).toBe(true);
    expect(p?.submittedAt).toBeInstanceOf(Date);
  });

  it("background reads and staff reads never read the same document twice", async () => {
    const key2 = `${key}.2`;
    const { blob } = await import("../../api/lib/blob");
    await blob().put(key2, new TextEncoder().encode("letter"), "text/plain");
    const [{ id }] = await db.insert(schema.documents).values({ userId: USER, fileKey: key2, fileName: "letter.txt", contentType: "text/plain", size: 6, category: "other", folder: "Other" }).$returningId();
    let calls = 0;
    const slow = async () => { calls++; await new Promise((r) => setTimeout(r, 50)); return { ...reading, courtCase: null, sheet: [], events: [], summary: "Letter." }; };
    await Promise.all([agent.readAllInBackground(USER, slow), agent.readNextDocument(USER, slow)]);
    expect(calls).toBe(1);
    const notes = await db.select().from(schema.agentProposals).where(and(eq(schema.agentProposals.documentId, id), eq(schema.agentProposals.kind, "note")));
    expect(notes).toHaveLength(1);
    await db.delete(schema.agentProposals).where(eq(schema.agentProposals.documentId, id));
    await db.delete(schema.documents).where(eq(schema.documents.id, id));
  });

  it("only staff with a client picked can use it", async () => {
    const asClient = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client });
    await expect(asClient.agent.load()).rejects.toThrow(/Choose a client/);
  });

  it("an entry a page rejects stays open for staff to retry or dismiss", async () => {
    const api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client, staff });
    await db.update(schema.clientProfiles).set({ county: null }).where(eq(schema.clientProfiles.userId, USER));
    const [doc] = await db.select({ id: schema.documents.id }).from(schema.documents).where(eq(schema.documents.fileName, "report.txt"));
    await db.insert(schema.agentProposals).values({ userId: USER, documentId: doc.id, kind: "case", status: "proposed", summary: "Court case: Other v. Tester", payload: JSON.stringify({ title: "Other v. Tester", plaintiff: "Other Co", defendant: "Smoke Tester", caseNumber: "AGENT-TEST-2", caseType: "Debt collection" }) });
    await agent.autopilot(USER, doc.id);
    const { proposals } = await api.agent.load();
    const open = proposals.find((p) => p.status === "proposed")!;
    expect(open.error).toMatch(/state and county/);
    await db.update(schema.clientProfiles).set({ county: "Miami-Dade" }).where(eq(schema.clientProfiles.userId, USER));
    await api.agent.decide({ id: open.id, accept: true });
    expect(await db.select().from(schema.courtCases).where(eq(schema.courtCases.caseNumber, "AGENT-TEST-2"))).toHaveLength(1);
    await expect(api.agent.decide({ id: open.id, accept: true })).rejects.toThrow(/already decided/);
  });
  it("saves nothing if the account is deleted while the document is being read", async () => {
    await db.insert(schema.users).values({ unionId: `${union}.gone`, name: "Gone", username: `gone${Date.now()}`, email: `gone-${Date.now()}@example.test`, role: "user" });
    const gone = (await db.query.users.findFirst({ where: eq(schema.users.unionId, `${union}.gone`) }))!;
    const { blob } = await import("../../api/lib/blob");
    const k = `${key}.gone`;
    await blob().put(k, new TextEncoder().encode("receipt"), "text/plain");
    await db.insert(schema.documents).values({ userId: gone.id, fileKey: k, fileName: "receipt.txt", contentType: "text/plain", size: 7, category: "other", folder: "Other" });
    const { deleteAccountData } = await import("../../api/account-delete");
    const r = await agent.readNextDocument(gone.id, async () => { await deleteAccountData(gone.id); return reading; });
    expect(r.read).toBeNull();
    expect(await db.select().from(schema.agentProposals).where(eq(schema.agentProposals.userId, gone.id))).toHaveLength(0);
    expect(await db.select().from(schema.fcbaStatements).where(eq(schema.fcbaStatements.userId, gone.id))).toHaveLength(0);
    expect(await db.select().from(schema.serviceRegister).where(eq(schema.serviceRegister.userId, gone.id))).toHaveLength(0);
  });
  it("does not read or file the same file twice", async () => {
    const { blob } = await import("../../api/lib/blob");
    const k = `${key}.dup`;
    await blob().put(k, new TextEncoder().encode("SUMMONS — Example Bank v. Smoke Tester"), "text/plain");
    const [{ id }] = await db.insert(schema.documents).values({ userId: USER, fileKey: k, fileName: "summons.txt", contentType: "text/plain", size: 40, category: "court", folder: "Court Summons and Complaints" }).$returningId();
    let calls = 0;
    const r = await agent.readNextDocument(USER, async () => { calls++; return reading; });
    expect(r.read).toBe("summons.txt");
    expect(calls).toBe(0);
    const rows = await db.select().from(schema.agentProposals).where(eq(schema.agentProposals.documentId, id));
    expect(rows.map((x) => x.kind)).toEqual(["note"]);
    expect(rows[0].summary).toMatch(/already read/);
  });
  it("puts a receipt's certified number on the audit letter it was mailed with, with nothing typed", async () => {
    const { saveTradeline, loadAudit } = await import("../../api/audit-router");
    await saveTradeline(USER, null, { bureau: "experian", furnisher: "ADS/ZEPHYR/QUILL CREDIT CARD", accountRoot: "4321", role: "original_creditor", accountStatus: "Charge-off", currentBalance: 500, furnisherAddress: "PO BOX 1\nCOLUMBUS OH 43218" } as never);
    const letter = (await loadAudit(USER)).letters.find((l) => l.kind === "notice_demand" && l.to.includes("QUILL"))!;
    expect(letter.certified).toBeNull();
    const { blob } = await import("../../api/lib/blob");
    const k = `${key}.receipt`;
    await blob().put(k, new TextEncoder().encode("PS Form 3800"), "text/plain");
    await db.insert(schema.documents).values({ userId: USER, fileKey: k, fileName: "receipt-3800.txt", contentType: "text/plain", size: 12, category: "other", folder: "Other" });
    let prompt = "";
    const nums = ["9589071052700000001114", "9589071052700000001121"];
    await agent.readNextDocument(USER, async (o: { prompt: string }) => {
      prompt = o.prompt;
      return { ...reading, docType: "mail_receipt", courtCase: null, sheet: [], events: [], tradelines: [], reportIdentity: null, certifiedMail: [
        // Written differently from the letter's recipient; the agent names the letter.
        { trackingNumber: nums[0], addressee: "Zephyr Bank", mailedDate: "2026-12-07", letter: null, forLetter: letter.mailLabel },
        // A second number for the same letter is not put on it.
        { trackingNumber: nums[1], addressee: "Zephyr Bank", mailedDate: "2026-12-07", letter: null, forLetter: letter.mailLabel },
      ] };
    });
    expect(prompt).toContain(`- ${letter.mailLabel} | ${letter.to} | PO BOX 1, COLUMBUS OH 43218`);
    const after = (await loadAudit(USER)).letters.find((l) => l.mailLabel === letter.mailLabel)!;
    expect(after.certified).toBe(nums[0]);
    expect(after.text).toContain("Certified Mail No. 9589 0710 5270 0000 0011 14");
    const rows = await db.select().from(schema.serviceRegister).where(eq(schema.serviceRegister.userId, USER));
    expect(rows.find((r) => r.trackingNumber === nums[0])!.letter).toBe(letter.mailLabel);
    expect(rows.find((r) => r.trackingNumber === nums[1])!.letter).not.toBe(letter.mailLabel);
  });
  it("re-checks the documents behind receipts filed without a recipient and puts each number on its letter, once", async () => {
    const { loadAudit, lettersAwaitingNumbers } = await import("../../api/audit-router");
    const { blob } = await import("../../api/lib/blob");
    const waiting = await lettersAwaitingNumbers(USER);
    expect(waiting.length).toBeGreaterThan(0);
    const target = waiting[0];
    const k = `${key}.stack`;
    await blob().put(k, new TextEncoder().encode("letters with certified numbers"), "text/plain");
    const [{ id }] = await db.insert(schema.documents).values({ userId: USER, fileKey: k, fileName: "mailed-letters.txt", contentType: "text/plain", size: 30, category: "other", folder: "Other" }).$returningId();
    const nums = ["9589071052700970408339", "9589071052700970408346"];
    await agent.readNextDocument(USER, async () => ({ ...reading, docType: "mail_receipt", courtCase: null, sheet: [], events: [], tradelines: [], reportIdentity: null,
      certifiedMail: nums.map((n) => ({ trackingNumber: n, addressee: null, mailedDate: null, letter: null })) }));
    let a = await loadAudit(USER);
    expect(a.receipts.filter((r) => nums.includes(r.trackingNumber))).toHaveLength(2);
    let calls = 0;
    let seen = "";
    const matcher = async (o: { prompt: string }) => {
      calls++;
      seen = o.prompt;
      return { matches: [
        { trackingNumber: "9589 0710 5270 0970 4083 39", forLetter: target.mailLabel, evidence: "page 2: number above the recipient block" },
        { trackingNumber: nums[1], forLetter: target.mailLabel, evidence: null }, // one letter, one number
        { trackingNumber: "9589071052709999999999", forLetter: target.mailLabel, evidence: null }, // not a number from this document
      ] };
    };
    const r = await agent.matchReceipts(USER, matcher);
    expect(r.assigned).toBeGreaterThanOrEqual(1); // the document's own match, then mailing order for what is left
    expect(seen).toContain(`- ${nums[0]}`);
    expect(seen).toContain(target.mailLabel);
    a = await loadAudit(USER);
    expect(a.letters.find((l) => l.mailLabel === target.mailLabel)!.certified).toBe(nums[0]);
    expect(a.letters.filter((l) => l.certified === nums[1])).toHaveLength(a.letters.some((l) => l.certified === nums[1]) ? 1 : 0); // never on two letters
    const notes = await db.select().from(schema.agentProposals).where(and(eq(schema.agentProposals.documentId, id), eq(schema.agentProposals.kind, "note")));
    expect(notes.some((n) => n.summary.includes("page 2: number above the recipient block"))).toBe(true);
    // Nothing changed since: the AI is not asked again.
    const asked = calls;
    expect(asked).toBeGreaterThan(0);
    expect((await agent.matchReceipts(USER, matcher)).skipped).toBe(true);
    expect(calls).toBe(asked);
  });
  it("by mailing order: the earliest-stamped numbers go on the waiting letters in order; later ones are marked other mail", async () => {
    const { loadAudit, lettersAwaitingNumbers, saveTradeline } = await import("../../api/audit-router");
    const { blob } = await import("../../api/lib/blob");
    const { inArray } = await import("drizzle-orm");
    // Start from no unmatched numbers.
    const stale = (await loadAudit(USER)).receipts.map((r) => r.id);
    if (stale.length) await db.delete(schema.serviceRegister).where(inArray(schema.serviceRegister.id, stale));
    for (const [furnisher, root] of [["ORDER ONE BANK", "1101"], ["ORDER TWO BANK", "2202"]]) {
      await saveTradeline(USER, null, { bureau: "experian", furnisher, accountRoot: root, role: "original_creditor", accountStatus: "Charge-off", currentBalance: 100 } as never);
    }
    const waiting = await lettersAwaitingNumbers(USER);
    expect(waiting.length).toBeGreaterThan(0);
    const nums = waiting.map((_, i) => `958907105270097041${String(10 + i).padStart(2, "0")}00`.slice(0, 22));
    const extras = ["9589071052700970419999", "9589071052700970419988"];
    const k = `${key}.order`;
    await blob().put(k, new TextEncoder().encode("USPS retail receipt"), "text/plain");
    await db.insert(schema.documents).values({ userId: USER, fileKey: k, fileName: "usps-receipt.txt", contentType: "text/plain", size: 19, category: "other", folder: "Other" });
    // The extras come first in the document but were stamped last.
    await agent.readNextDocument(USER, async () => ({ ...reading, docType: "mail_receipt", courtCase: null, sheet: [], events: [], tradelines: [], reportIdentity: null,
      certifiedMail: [...extras, ...nums].map((n) => ({ trackingNumber: n, addressee: null, mailedDate: null, letter: null })) }));
    // Stamps run backwards through the letters' numbers: the last one was mailed first.
    const stamps = new Map<string, string>(nums.map((n, i) => [n, `2026-12-01 ${String(17 - i).padStart(2, "0")}:00`]));
    extras.forEach((n, i) => stamps.set(n, `2026-12-01 20:0${i}`));
    expect(await agent.matchByMailingOrder(USER, stamps)).toBe(waiting.length);
    const letters = (await loadAudit(USER)).letters;
    expect(letters.find((l) => l.mailLabel === waiting[0].mailLabel)!.certified).toBe(nums[nums.length - 1]);
    expect(letters.find((l) => l.mailLabel === waiting[waiting.length - 1].mailLabel)!.certified).toBe(nums[0]);
    const notes = await db.select().from(schema.agentProposals).where(and(eq(schema.agentProposals.userId, USER), eq(schema.agentProposals.kind, "note")));
    expect(notes.some((n) => n.summary.includes("by mailing order (stamped 2026-12-01"))).toBe(true);
    const extraRows = await db.select().from(schema.serviceRegister).where(and(eq(schema.serviceRegister.userId, USER), inArray(schema.serviceRegister.trackingNumber, extras)));
    expect(extraRows.every((r) => r.notes?.includes("Other mail (not an audit letter)"))).toBe(true);
    // A letter added later never gets one of the other-mail numbers.
    await saveTradeline(USER, null, { bureau: "transunion", furnisher: "LATER LENDER", accountRoot: "5150", role: "original_creditor", accountStatus: "Charge-off", currentBalance: 100 } as never);
    expect((await lettersAwaitingNumbers(USER)).length).toBeGreaterThan(0);
    expect(await agent.matchByMailingOrder(USER, stamps)).toBe(0);
  });
});
