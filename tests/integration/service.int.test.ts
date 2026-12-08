/**
 * Proof of Service (Stage 10) against a real MySQL/MariaDB database: register rows, status ladder,
 * Served marking, delivery confirmation as addendum (C-A1), green card as sub-exhibit (C-1), clocks,
 * untracked letters, exhibit removal, and the app API.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/service.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");
const pdf = (s: string) => Buffer.from(`%PDF-1.4\n% ${s}\n%%EOF\n`).toString("base64");
const NUMBER = "9589 0710 5270 3758 1565 69";

describe.skipIf(!run)("proof of service (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let letterId = 0;

  const clean = async () => {
    for (const t of [schema.serviceRegister, schema.fcbaViolations, schema.fcbaStatements, schema.fcbaViolationLog, schema.fcbaCaseInfo, schema.fcbaEvents]) {
      await db.delete(t).where(eq(t.userId, USER));
    }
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

  it("lists an unregistered correspondence exhibit as unserved", async () => {
    const letter = await api.fcba.uploadStatement({ name: "billing-error-notice.pdf", contentBase64: pdf("notice"), contentType: "application/pdf", category: "disputes" });
    letterId = letter.id;
    expect(letter.exhibitLabel).toBe("Exhibit A");
    const reg = await api.service.register();
    expect(reg.entries).toEqual([]);
    expect(reg.untracked.map((u) => u.label)).toEqual(["Exhibit A"]);
  });

  it("logs a certified letter with its service block", async () => {
    const r = await api.service.add({ letter: "Billing-error notice", letterType: "fcba_billing_error", addressee: "Chase, P.O. Box 15299, Wilmington, DE 19850", trackingNumber: NUMBER, mailedDate: "2026-12-01", letterExhibitId: letterId });
    expect(r.warning).toBeNull();
    const reg = await api.service.register();
    expect(reg.untracked).toEqual([]);
    const e = reg.entries[0];
    expect(e.trackingNumber).toBe("9589071052703758156569");
    expect(e.status).toBe("label_created");
    expect(e.served).toBe(false);
    expect(e.letterExhibit).toBe("Exhibit A");
    expect(e.serviceBlock).toBe("Served via U.S. Mail, Certified No. 9589071052703758156569, Return Receipt Requested — 2026-12-01");
    expect(reg.registerText).toContain("NOT YET SERVED (Label created)");
  });

  it("warns when the check digit doesn't match, and rejects numbers of the wrong length", async () => {
    const r = await api.service.add({ letter: "Typo", addressee: "X", trackingNumber: "9589071052703758156560" });
    expect(r.warning).toMatch(/check digit/);
    await expect(api.service.add({ letter: "Short", addressee: "X", trackingNumber: "12345" })).rejects.toThrow(/20 to 22 digits/);
    const typo = (await api.service.register()).entries.find((e) => e.letter === "Typo")!;
    await api.service.remove({ id: typo.id });
  });

  it("shows the fix-path on an exception, then marks the letter Served on delivery and starts its clocks", async () => {
    const id = (await api.service.register()).entries[0].id;
    await api.service.update({ id, status: "notice_left", statusAt: "2026-12-03 09:15" });
    let e = (await api.service.register()).entries[0];
    expect(e.exceptionFix).toMatch(/15 days/);
    expect(e.clocks).toEqual([]);
    await api.service.update({ id, status: "delivered", statusAt: "2026-12-04 10:12" });
    e = (await api.service.register()).entries[0];
    expect(e.served).toBe(true);
    expect(e.deliveredDate).toBe("2026-12-04");
    expect(e.clocks.map((c) => c.deadline)).toEqual(["2027-01-03", "2027-03-04"]);
    const letter = (await api.fcba.listStatements()).find((s) => s.id === letterId)!;
    expect(letter.filingStatus).toBe("served");
  });

  it("files the delivery confirmation as addendum A-A1 and the green card as sub-exhibit A-1", async () => {
    const id = (await api.service.register()).entries[0].id;
    const d = await api.service.attachProof({ id, kind: "delivery", name: "delivery.pdf", contentBase64: pdf("delivered"), contentType: "application/pdf", docDate: "2026-12-04" });
    expect(d.exhibitLabel).toBe("Exhibit A-A1");
    const g = await api.service.attachProof({ id, kind: "receipt", name: "green-card.pdf", contentBase64: pdf("3811"), contentType: "application/pdf", docDate: "2026-12-08" });
    expect(g.exhibitLabel).toBe("Exhibit A-1");
    const reg = await api.service.register();
    const e = reg.entries[0];
    expect(e.status).toBe("return_receipt");
    expect(e.deliveredDate).toBe("2026-12-04");
    expect([e.deliveryExhibit, e.receiptExhibit]).toEqual(["Exhibit A-A1", "Exhibit A-1"]);
    expect(reg.registerText).toContain("Proof: delivery confirmation Exhibit A-A1; return receipt Exhibit A-1");
    const stmts = await api.fcba.listStatements();
    const receipt = stmts.find((s) => s.exhibitLabel === "Exhibit A-1")!;
    expect(receipt.folder).toBe("Exhibits - Proof of Service");
    expect(receipt.proves).toMatch(/Signed return receipt/);
    const list = await api.fcba.listOfExhibits();
    expect(list.text).toContain("Exhibit A-1 (sub-exhibit): green-card.pdf");
    expect(list.text).toContain("Exhibit A-A1 (addendum): delivery.pdf");
    // The next main exhibit still takes the next letter.
    expect((await api.fcba.uploadStatement({ name: "next.pdf", contentBase64: pdf("n"), contentType: "application/pdf", category: "disputes" })).exhibitLabel).toBe("Exhibit B");
  });

  it("drops register links when a linked exhibit is removed", async () => {
    const stmts = await api.fcba.listStatements();
    await api.fcba.removeStatement({ id: stmts.find((s) => s.exhibitLabel === "Exhibit A-1")!.id });
    expect((await api.service.register()).entries[0].receiptExhibit).toBeNull();
    await expect(api.fcba.removeStatement({ id: letterId })).rejects.toThrow(/attached exhibit/);
  });

  it("serves the same register to the app", async () => {
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}` };
    const list = await app.request("/api/mobile/service", { headers: auth });
    expect(list.status).toBe(200);
    expect((await list.json()).entries[0].letter).toBe("Billing-error notice");
    const bad = await app.request("/api/mobile/service", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ letter: "X", addressee: "Y", trackingNumber: "1" }) });
    expect(bad.status).toBe(400);
    const id = (await (await app.request("/api/mobile/service", { headers: auth })).json()).entries[0].id;
    const form = new FormData();
    form.set("file", new File([Buffer.from(pdf("again"), "base64")], "green-card-2.pdf", { type: "application/pdf" }));
    form.set("kind", "receipt");
    const up = await app.request(`/api/mobile/service/${id}/proof`, { method: "POST", headers: auth, body: form });
    expect(up.status).toBe(201);
    expect((await up.json()).exhibitLabel).toBe("Exhibit A-2");
  });
  it("tracks USPS automatically: moves the status, records delivery at the scan time and files the tracking record", async () => {
    const { checkTracking } = await import("../../api/fcba/tracking");
    const num = "9589071052700000002227";
    await api.service.add({ letter: "Tracking test letter", addressee: "Example Bank\nPO Box 1\nAnytown FL 33101", trackingNumber: num, mailedDate: "2026-12-01", letterType: "other" });
    const entry = (await api.service.register()).entries.find((e) => e.trackingNumber === num)!;
    const events = [{ at: "2026-12-02 15:41", text: "USPS in possession of item", place: "MIAMI FL", code: "03" }];
    const r1 = await checkTracking(USER, entry.id, async () => ({ status: "Accepted", summary: "", events }));
    expect(r1).toMatchObject({ status: "in_possession", changed: true, filed: null });
    const delivered = [{ at: "2026-12-05 10:23", text: "Delivered, In/At Mailbox", place: "ANYTOWN FL 33101", code: "01" }, ...events];
    const r2 = await checkTracking(USER, entry.id, async () => ({ status: "Delivered", summary: "Delivered.", events: delivered }));
    expect(r2.status).toBe("delivered");
    expect(r2.filed).toBeTruthy();
    const after = (await api.service.register()).entries.find((e) => e.trackingNumber === num)!;
    expect(after.status).toBe("delivered");
    expect(after.served).toBe(true);
    expect(after.deliveredDate).toBe("2026-12-05");
    expect(after.deliveryExhibit).toBe(r2.filed);
    const [file] = await db.select().from(schema.fcbaStatements).where(eq(schema.fcbaStatements.exhibitLabel, r2.filed!));
    expect(file.fileName).toBe(`USPS_tracking_${num}.pdf`);
    // Asking again changes nothing and files nothing twice.
    expect(await checkTracking(USER, entry.id, async () => ({ status: "Delivered", summary: "", events: delivered }))).toMatchObject({ changed: false, filed: null });
    const { UspsNotFound } = await import("../../api/lib/usps");
    const other = (await api.service.register()).entries.find((e) => e.trackingNumber !== num);
    if (other) expect((await checkTracking(USER, other.id, async () => { throw new UspsNotFound("none"); })).note).toMatch(/no record/);
  });
  it("puts a receipt filed without its recipient on the one audit letter addressed to the ZIP USPS delivered it to", async () => {
    const { checkTracking, destinationZip } = await import("../../api/fcba/tracking");
    const { saveTradeline, loadAudit } = await import("../../api/audit-router");
    await saveTradeline(USER, null, { bureau: "equifax", furnisher: "ZIPTEST LENDER", accountRoot: "7788", role: "original_creditor", accountStatus: "Charge-off", currentBalance: 300, furnisherAddress: "PO BOX 77\nSPRINGFIELD IL 62794" } as never);
    try {
      const letter = (await loadAudit(USER)).letters.find((l) => l.to === "ZIPTEST LENDER")!;
      const num = "9589071052700000003330";
      await api.service.add({ letter: "Letter to Addressee not printed", addressee: "Addressee not printed", trackingNumber: num, letterType: "other" });
      const entry = (await api.service.register()).entries.find((e) => e.trackingNumber === num)!;
      const reading = { status: "Delivered", summary: "", events: [{ at: "2026-12-06 11:00", text: "Delivered, PO Box", place: "SPRINGFIELD IL 62794", code: "01" }] };
      expect(destinationZip(reading)).toBe("62794");
      await checkTracking(USER, entry.id, async () => reading);
      const after = (await loadAudit(USER)).letters.find((l) => l.mailLabel === letter.mailLabel)!;
      expect(after.certified).toBe(num);
    } finally {
      await db.delete(schema.m2Tradelines).where(eq(schema.m2Tradelines.userId, USER));
    }
  });
});
