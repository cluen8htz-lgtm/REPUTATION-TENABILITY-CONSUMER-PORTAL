/**
 * Metro 2 audit against a real MySQL/MariaDB database: tradelines per bureau, identifiers (upsert),
 * findings, letters, ownership, and the app API.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/audit.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");

describe.skipIf(!run)("metro 2 audit (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];

  const clean = async () => {
    await db.delete(schema.m2Tradelines).where(eq(schema.m2Tradelines.userId, USER));
    await db.delete(schema.m2Identities).where(eq(schema.m2Identities.userId, USER));
    const { and, like } = await import("drizzle-orm");
    await db.delete(schema.serviceRegister).where(and(eq(schema.serviceRegister.userId, USER), like(schema.serviceRegister.letter, "Credit audit: %")));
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

  it("stores tradelines from two bureaus and runs the flags", async () => {
    await api.audit.saveTradeline({ bureau: "experian", furnisher: "Dade County FCU", accountRoot: "0815", accountStatus: "30 days past due", paymentHistory: "2024-01:OK, 2024-03:30, 2024-04:30", dofd: "2024-02-05", currentBalance: 800, excerpt: "30 days past due Mar 2024" });
    await api.audit.saveTradeline({ bureau: "equifax", furnisher: "Dade County FCU", accountRoot: "0815", accountStatus: "150 days past due", paymentHistory: "2024-01:150, 2024-02:OK", dofd: "2024-02-05", currentBalance: 800 });
    const a = await api.audit.load();
    expect(a.tradelines).toHaveLength(2);
    expect(a.findings.map((f) => f.flag)).toEqual(expect.arrayContaining([1, 5]));
    expect(a.letters.map((l) => l.kind)).toEqual(["notice_demand", "bureau_dispute", "bureau_dispute"]);
    expect(a.defectTable).toContain("EXECUTIVE DEFECT TABLE");
  });

  it("edits a tradeline and rejects bad dates", async () => {
    const t = (await api.audit.load()).tradelines.find((x) => x.bureau === "equifax")!;
    await api.audit.saveTradeline({ ...t, id: t.id, excerpt: "150 days past due Jan 2024" } as never);
    expect((await api.audit.load()).tradelines.find((x) => x.id === t.id)!.excerpt).toBe("150 days past due Jan 2024");
    await expect(api.audit.saveTradeline({ bureau: "experian", furnisher: "X", accountRoot: "1", dofd: "last spring" })).rejects.toThrow(/YYYY-MM-DD/);
    await expect(api.audit.saveTradeline({ id: 999999999, bureau: "experian", furnisher: "X", accountRoot: "1" })).rejects.toThrow(/not found/);
  });

  it("upserts identifiers and flags corrupted ones, using yours on the letters", async () => {
    await api.audit.saveIdentity({ bureau: "consumer", names: "Jordan L Rivers", ssnLast4: "2468", addresses: "1 Main St, Tampa, FL 33601" });
    await api.audit.saveIdentity({ bureau: "experian", names: "JORDAM L RIVRES", ssnLast4: "1357" });
    await api.audit.saveIdentity({ bureau: "experian", names: "JORDAM L RIVRES", ssnLast4: "1357", addresses: "TAMPATAMPA FL 33601" });
    const a = await api.audit.load();
    expect(a.identities.filter((i) => i.bureau === "experian")).toHaveLength(1);
    expect(a.findings.find((f) => f.flag === 12)!.defect).toContain("TAMPATAMPA");
    expect(a.letters[0].text).toContain("JORDAN L RIVERS\n1 MAIN ST\nTAMPA FL 33601\n");
    expect(a.letters[0].text).not.toContain("2468");
    await expect(api.audit.saveIdentity({ bureau: "consumer", ssnLast4: "123456789" })).rejects.toThrow(/last 4/);
  });

  it("prints a logged certified number on its letter and logs it in Proof of service; a correction updates the same entry", async () => {
    const before = (await api.audit.load()).letters[0];
    expect(before.text).toContain("Sent by USPS Certified Mail, Return Receipt Requested.");
    const r = await api.audit.logCertified({ mailLabel: before.mailLabel, trackingNumber: "9589 0710 5270 0000 0000 11", mailedDate: "2026-12-07" });
    expect(r.ok).toBe(true);
    let l = (await api.audit.load()).letters.find((x) => x.mailLabel === before.mailLabel)!;
    expect(l.certified).toBe("9589071052700000000011");
    expect(l.text).toContain("Sent by USPS Certified Mail No. 9589 0710 5270 0000 0000 11, Return Receipt Requested.");
    await api.audit.logCertified({ mailLabel: before.mailLabel, trackingNumber: "9589071052700000000028" });
    l = (await api.audit.load()).letters.find((x) => x.mailLabel === before.mailLabel)!;
    expect(l.text).toContain("Certified Mail No. 9589 0710 5270 0000 0000 28,");
    const { getDb } = await import("../../api/queries/connection");
    const { serviceRegister } = await import("../../db/schema");
    const { eq } = await import("drizzle-orm");
    const rows = (await getDb().select().from(serviceRegister).where(eq(serviceRegister.userId, USER))).filter((x) => x.letter === before.mailLabel);
    expect(rows).toHaveLength(1);
    expect(rows[0].trackingNumber).toBe("9589071052700000000028");
    await expect(api.audit.logCertified({ mailLabel: "Credit audit: nobody", trackingNumber: "9589071052700000000028" })).rejects.toThrow(/no longer in the audit/);
    await expect(api.audit.logCertified({ mailLabel: before.mailLabel, trackingNumber: "123" })).rejects.toThrow(/20 to 22 digits/);
  });

  it("refuses a number already on another letter, and checks the label photo against the letter's number", async () => {
    const [first, second] = (await api.audit.load()).letters;
    const taken = first.certified!;
    await expect(api.audit.logCertified({ mailLabel: second.mailLabel, trackingNumber: taken })).rejects.toThrow(/already used on the letter/);
    expect((await api.audit.load()).letters.find((x) => x.mailLabel === second.mailLabel)!.certified).not.toBe(taken);
    // The same letter can keep (re-save) its own number.
    await expect(api.audit.logCertified({ mailLabel: first.mailLabel, trackingNumber: taken })).resolves.toMatchObject({ ok: true });

    const entry = (await api.service.register()).entries.find((e) => e.letter === first.mailLabel)!;
    expect(entry.hasLabelPhoto).toBe(false);
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4//8/AwMDAwAm/AT8xlfm8AAAAABJRU5ErkJggg==";
    await expect(api.service.attachLabelPhoto({ id: entry.id, contentBase64: Buffer.from("not a photo").toString("base64") })).rejects.toThrow(/JPG or PNG/);
    const r = await api.service.attachLabelPhoto({ id: entry.id, contentBase64: png, contentType: "image/png" });
    expect(r.ok).toBe(true);
    let e = (await api.service.register()).entries.find((x) => x.id === entry.id)!;
    expect(e.hasLabelPhoto).toBe(true);
    const { labelPhotosByNumber, labelPhoto } = await import("../../api/fcba/service");
    expect((await labelPhotosByNumber(USER)).has(taken)).toBe(true);
    expect((await labelPhoto(USER, entry.id))!.contentType).toBe("image/png");
    // A new number means a different label: the old photo is dropped.
    await api.audit.logCertified({ mailLabel: first.mailLabel, trackingNumber: "9589071052700000000097" });
    e = (await api.service.register()).entries.find((x) => x.id === entry.id)!;
    expect(e.hasLabelPhoto).toBe(false);
    await api.service.attachLabelPhoto({ id: entry.id, contentBase64: png, contentType: "image/png" });
    await api.service.removeLabelPhoto({ id: entry.id });
    expect((await api.service.register()).entries.find((x) => x.id === entry.id)!.hasLabelPhoto).toBe(false);
    await api.audit.logCertified({ mailLabel: first.mailLabel, trackingNumber: taken });
  });

  it("prints a number recorded in Proof of service another way (e.g. read from a receipt) when exactly one entry fits the recipient", async () => {
    const { getDb } = await import("../../api/queries/connection");
    const { serviceRegister } = await import("../../db/schema");
    const { and, eq, inArray } = await import("drizzle-orm");
    const nums = ["9589071052700000000035", "9589071052700000000042"];
    const drop = () => getDb().delete(serviceRegister).where(and(eq(serviceRegister.userId, USER), inArray(serviceRegister.trackingNumber, nums)));
    try {
      const target = (await api.audit.load()).letters.find((x) => !x.certified)!;
      expect(target.text).toContain("Sent by USPS Certified Mail, Return Receipt Requested.");
      await api.service.add({ letter: `Letter to ${target.to}`, addressee: `${target.to}, Inc.\nP.O. Box 1\nAnytown FL 33101`, trackingNumber: nums[0], mailedDate: "2026-12-07", letterType: "other" });
      let a = await api.audit.load();
      let l = a.letters.find((x) => x.mailLabel === target.mailLabel)!;
      expect(l.certified).toBe(nums[0]);
      expect(l.text).toContain("Sent by USPS Certified Mail No. 9589 0710 5270 0000 0000 35, Return Receipt Requested.");
      expect(a.certifiedFrom[target.mailLabel]).toBe(`Letter to ${target.to}`);
      await api.service.add({ letter: `Second letter to ${target.to}`, addressee: target.to, trackingNumber: nums[1], letterType: "other" });
      a = await api.audit.load();
      l = a.letters.find((x) => x.mailLabel === target.mailLabel)!;
      expect(l.certified).toBeNull(); // two receipts for one recipient: staff pick the number
      expect(l.text).toContain("Sent by USPS Certified Mail, Return Receipt Requested.");
    } finally {
      await drop();
    }
  });

  it("matches a receipt by a distinctive name word, lists unused numbers, and lets staff use one under a letter", async () => {
    const { getDb } = await import("../../api/queries/connection");
    const { serviceRegister } = await import("../../db/schema");
    const { and, eq, inArray } = await import("drizzle-orm");
    const nums = ["9589071052700000000066", "9589071052700000000073", "9589071052700000000080"];
    const rows = () => getDb().select().from(serviceRegister).where(and(eq(serviceRegister.userId, USER), inArray(serviceRegister.trackingNumber, nums)));
    try {
      const open = (await api.audit.load()).letters.filter((x) => !x.certified);
      const eqx = open.find((x) => /equifax/i.test(x.to))!, exp = open.find((x) => /experian/i.test(x.to))!;
      // Read from a receipt: the addressee doesn't start with the letter's recipient, but shares the word EQUIFAX.
      await api.service.add({ letter: "Receipt from upload", addressee: "Consumer Dispute Dept, Equifax\nP.O. Box 1\nAnytown GA 30301", trackingNumber: nums[0], letterType: "other" });
      await api.service.add({ letter: "Letter to Sample Payee", addressee: "Sample Payee", trackingNumber: nums[1], letterType: "other" });
      await api.service.add({ letter: "Letter to Other Payee", addressee: "Other Payee", trackingNumber: nums[2], letterType: "other" });
      let a = await api.audit.load();
      expect(a.letters.find((x) => x.mailLabel === eqx.mailLabel)!.certified).toBe(nums[0]);
      expect(a.receipts.map((r) => r.trackingNumber).sort()).toEqual([nums[1], nums[2]]);
      expect(a.receiptFits[exp.mailLabel]).toEqual([]);
      // Staff pick a listed number for the Experian letter: it prints there and the entry moves under the letter.
      const pick = a.receipts.find((r) => r.trackingNumber === nums[1])!;
      await api.audit.useReceipt({ mailLabel: exp.mailLabel, entryId: pick.id });
      a = await api.audit.load();
      expect(a.letters.find((x) => x.mailLabel === exp.mailLabel)!.certified).toBe(nums[1]);
      expect(a.receipts.map((r) => r.trackingNumber)).toEqual([nums[2]]);
      await expect(api.audit.useReceipt({ mailLabel: exp.mailLabel, entryId: a.receipts[0].id })).rejects.toThrow(/already has a number/);
      // Typing a number that is already in Proof of service reuses that entry instead of logging it twice.
      await api.audit.logCertified({ mailLabel: exp.mailLabel, trackingNumber: nums[2] });
      expect((await api.audit.load()).letters.find((x) => x.mailLabel === exp.mailLabel)!.certified).toBe(nums[2]);
      const mine = await rows();
      expect(mine).toHaveLength(3); // no number logged twice
      expect(mine.filter((r) => r.letter === exp.mailLabel).map((r) => r.trackingNumber)).toEqual([nums[2]]);
      expect((await api.audit.load()).receipts.map((r) => r.trackingNumber)).toEqual([nums[1]]); // the replaced number is listed again
    } finally {
      await getDb().delete(serviceRegister).where(and(eq(serviceRegister.userId, USER), inArray(serviceRegister.trackingNumber, nums)));
    }
  });

  it("does not offer a second copy of a number already on a letter, and letters that print a number are not waiting", async () => {
    const { getDb } = await import("../../api/queries/connection");
    const { serviceRegister } = await import("../../db/schema");
    const { and, eq } = await import("drizzle-orm");
    const { lettersAwaitingNumbers } = await import("../../api/audit-router");
    const num = "9589071052700000004443";
    try {
      const letter = (await api.audit.load()).letters.find((l) => l.certified)!;
      expect((await lettersAwaitingNumbers(USER)).map((l) => l.mailLabel)).not.toContain(letter.mailLabel);
      // The same number as the one printed on a letter, filed again from a receipt.
      await api.service.add({ letter: "Letter to Addressee not printed", addressee: "Addressee not printed", trackingNumber: letter.certified!, letterType: "other" }).catch(() => null);
      await api.service.add({ letter: "Letter to Addressee not printed", addressee: "Addressee not printed", trackingNumber: num, letterType: "other" });
      const r = (await api.audit.load()).receipts.map((x) => x.trackingNumber);
      expect(r).toContain(num);
      expect(r).not.toContain(letter.certified);
    } finally {
      await getDb().delete(serviceRegister).where(and(eq(serviceRegister.userId, USER), eq(serviceRegister.letter, "Letter to Addressee not printed")));
    }
  });

  it("leaves an account out of the furnisher letter and every bureau letter, and keeps it out after an edit", async () => {
    await api.audit.saveTradeline({ bureau: "experian", furnisher: "Zephyr Motor Credit", accountRoot: "7301", accountStatus: "60 days past due", dofd: "2024-03-01", currentBalance: 500 });
    await api.audit.saveTradeline({ bureau: "transunion", furnisher: "ZEPHYR MOTOR CREDIT CORP", accountRoot: "7301", accountStatus: "60 days past due", dofd: "2024-03-01", currentBalance: 500 });
    const mine = (a: Awaited<ReturnType<typeof api.audit.load>>) => a.tradelines.filter((t) => t.accountRoot === "7301").map((t) => t.id);
    try {
      const before = await api.audit.load();
      const ids = mine(before);
      expect(ids).toHaveLength(2);
      expect(before.letters.some((l) => l.tradelineIds.some((id) => ids.includes(id)))).toBe(true);

      const r = await api.audit.setLeftOut({ id: ids[0], leftOut: true });
      expect(r.updated).toBe(2);
      const after = await api.audit.load();
      expect(after.tradelines.filter((t) => ids.includes(t.id)).every((t) => t.leftOut)).toBe(true);
      expect(after.letters.some((l) => l.tradelineIds.some((id) => ids.includes(id)) || /zephyr/i.test(l.text))).toBe(false);

      const t = after.tradelines.find((x) => x.id === ids[1])!;
      const { leftOut: _drop, ...rest } = t;
      void _drop;
      await api.audit.saveTradeline({ ...rest, id: t.id, excerpt: "edited" } as never);
      expect((await api.audit.load()).tradelines.find((x) => x.id === t.id)!.leftOut).toBe(true);

      await api.audit.setLeftOut({ id: ids[0], leftOut: false });
      const back = await api.audit.load();
      expect(back.letters.some((l) => l.tradelineIds.some((id) => ids.includes(id)))).toBe(true);
    } finally {
      for (const id of mine(await api.audit.load())) await api.audit.removeTradeline({ id });
    }
  });

  it("serves the same audit to the app", async () => {
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    expect((await app.request("/api/mobile/audit")).status).toBe(401);
    const added = await app.request("/api/mobile/audit/tradelines", { method: "POST", headers: auth, body: JSON.stringify({ bureau: "transunion", furnisher: "LVNV Funding", accountRoot: "4796", role: "debt_buyer", accountStatus: "Collection", currentBalance: 713 }) });
    expect(added.status).toBe(201);
    const body = (await added.json()) as { tradelines: { id: number; bureau: string }[]; findings: { flag: number }[] };
    expect(body.tradelines).toHaveLength(3);
    expect(body.findings.some((f) => f.flag === 8)).toBe(true); // K1 missing
    const tu = body.tradelines.find((t) => t.bureau === "transunion")!;
    expect((await app.request(`/api/mobile/audit/tradelines/${tu.id}`, { method: "PUT", headers: auth, body: JSON.stringify({ bureau: "transunion", furnisher: "LVNV Funding", accountRoot: "4796", role: "debt_buyer", originalCreditor: "Credit One Bank" }) })).status).toBe(200);
    expect((await app.request("/api/mobile/audit/tradelines", { method: "POST", headers: auth, body: JSON.stringify({ bureau: "transunion" }) })).status).toBe(400);
    expect((await app.request("/api/mobile/audit/identity", { method: "PUT", headers: auth, body: JSON.stringify({ bureau: "transunion", ssnLast4: "2468" }) })).status).toBe(200);
    const out = await app.request(`/api/mobile/audit/tradelines/${tu.id}/leave-out`, { method: "POST", headers: auth, body: JSON.stringify({ leftOut: true }) });
    expect(out.status).toBe(200);
    const outBody = (await out.json()) as { updated: number; audit: { tradelines: { id: number; leftOut: boolean }[]; letters: { tradelineIds: number[] }[] } };
    expect(outBody.updated).toBeGreaterThanOrEqual(1);
    expect(outBody.audit.tradelines.find((t) => t.id === tu.id)!.leftOut).toBe(true);
    expect(outBody.audit.letters.some((l) => l.tradelineIds.includes(tu.id))).toBe(false);
    expect((await app.request(`/api/mobile/audit/tradelines/${tu.id}/leave-out`, { method: "POST", headers: auth, body: JSON.stringify({}) })).status).toBe(400);
    expect((await app.request("/api/mobile/audit/tradelines/999999999/leave-out", { method: "POST", headers: auth, body: JSON.stringify({ leftOut: true }) })).status).toBe(404);
    expect((await app.request(`/api/mobile/audit/tradelines/${tu.id}/leave-out`, { method: "POST", headers: auth, body: JSON.stringify({ leftOut: false }) })).status).toBe(200);
    const del = await app.request(`/api/mobile/audit/tradelines/${tu.id}`, { method: "DELETE", headers: auth });
    expect(((await del.json()) as { tradelines: unknown[] }).tradelines).toHaveLength(2);
    const letter = (await api.audit.load()).letters[0];
    const cert = await app.request("/api/mobile/audit/certified", { method: "POST", headers: auth, body: JSON.stringify({ mailLabel: letter.mailLabel, trackingNumber: "9589071052700000000059" }) });
    expect(cert.status).toBe(200);
    const certBody = (await cert.json()) as { warning: string | null; audit: { letters: { mailLabel: string; certified: string | null; text: string }[] } };
    const printed = certBody.audit.letters.find((x) => x.mailLabel === letter.mailLabel)!;
    expect(printed.certified).toBe("9589071052700000000059");
    expect(printed.text).toContain("Certified Mail No. 9589 0710 5270 0000 0000 59,");
    const svc = (await (await app.request("/api/mobile/service", { headers: auth })).json()) as { entries: { letter: string; trackingNumber: string }[] };
    expect(svc.entries.find((e) => e.letter === letter.mailLabel)?.trackingNumber).toBe("9589071052700000000059");
    expect((await app.request("/api/mobile/audit/certified", { method: "POST", headers: auth, body: JSON.stringify({ mailLabel: letter.mailLabel, trackingNumber: "123" }) })).status).toBe(400);
    expect((await app.request("/api/mobile/audit/certified", { method: "POST", headers: auth, body: JSON.stringify({ mailLabel: "Credit audit: nobody", trackingNumber: "9589071052700000000059" }) })).status).toBe(404);
    // A number already in Proof of service (e.g. from an uploaded receipt) is listed, and the app can put it on a letter.
    const { getDb } = await import("../../api/queries/connection");
    const { serviceRegister } = await import("../../db/schema");
    const { and, eq } = await import("drizzle-orm");
    try {
      await api.service.add({ letter: "Letter to Sample Payee", addressee: "Sample Payee", trackingNumber: "9589071052700000000097", letterType: "other" });
      const listed = (await (await app.request("/api/mobile/audit", { headers: auth })).json()) as { receipts: { id: number; trackingNumber: string }[]; receiptFits: Record<string, number[]>; letters: { mailLabel: string; certified: string | null }[] };
      const r = listed.receipts.find((x) => x.trackingNumber === "9589071052700000000097")!;
      const target = listed.letters.find((x) => !x.certified)!;
      expect(listed.receiptFits[target.mailLabel]).toEqual([]);
      const used = await app.request("/api/mobile/audit/use-receipt", { method: "POST", headers: auth, body: JSON.stringify({ mailLabel: target.mailLabel, entryId: r.id }) });
      expect(used.status).toBe(200);
      const usedBody = (await used.json()) as { audit: { letters: { mailLabel: string; certified: string | null }[]; receipts: unknown[] } };
      expect(usedBody.audit.letters.find((x) => x.mailLabel === target.mailLabel)!.certified).toBe("9589071052700000000097");
      expect((await app.request("/api/mobile/audit/use-receipt", { method: "POST", headers: auth, body: JSON.stringify({ mailLabel: target.mailLabel, entryId: r.id }) })).status).toBe(409);
      expect((await app.request("/api/mobile/audit/use-receipt", { method: "POST", headers: auth, body: JSON.stringify({ mailLabel: target.mailLabel }) })).status).toBe(400);
    } finally {
      await getDb().delete(serviceRegister).where(and(eq(serviceRegister.userId, USER), eq(serviceRegister.trackingNumber, "9589071052700000000097")));
    }
  });
});
