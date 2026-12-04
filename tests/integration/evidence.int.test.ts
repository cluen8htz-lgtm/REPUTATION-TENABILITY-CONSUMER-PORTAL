/**
 * Evidence engine against a real MySQL/MariaDB database: never-reused letters (seeded from existing
 * labels), number series, addenda, removal rules, case info, violation log, list of exhibits, backup.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/evidence.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");
const pdf = (s: string) => Buffer.from(`%PDF-1.4\n% ${s}\n%%EOF\n`).toString("base64");

describe.skipIf(!run)("evidence engine (integration)", () => {
  type Caller = ReturnType<typeof import("../../api/router")["appRouter"]["createCaller"]>;
  let api: Caller;
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];

  const clean = async () => {
    await db.delete(schema.fcbaViolations).where(eq(schema.fcbaViolations.userId, USER));
    await db.delete(schema.fcbaStatements).where(eq(schema.fcbaStatements.userId, USER));
    await db.delete(schema.fcbaViolationLog).where(eq(schema.fcbaViolationLog.userId, USER));
    await db.delete(schema.fcbaCaseInfo).where(eq(schema.fcbaCaseInfo.userId, USER));
    await db.delete(schema.fcbaEvents).where(eq(schema.fcbaEvents.userId, USER));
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

  const file = (name: string, extra: Record<string, unknown> = {}) =>
    api.fcba.uploadStatement({ name, contentBase64: pdf(name), contentType: "application/pdf", category: "disputes", ...extra });

  it("seeds from existing labels, so a removed letter is never handed out again", async () => {
    // A pre-existing client: labels A and C exist (B was removed before this feature shipped).
    for (const label of ["Exhibit A", "Exhibit C"]) {
      await db.insert(schema.fcbaStatements).values({ userId: USER, fileKey: `test/${label}-${Date.now()}`, fileName: `${label}.pdf`, exhibitLabel: label, category: "disputes", folder: "Exhibits - Disputes & Notices" });
    }
    const d = await file("letter.pdf", { docDate: "2026-03-14", source: "Certified mail", proves: "Starts the 30-day clock", statute: "15 U.S.C. §1666(a)" });
    expect(d.exhibitLabel).toBe("Exhibit D");
    expect(d.message).toMatch(/^Filed\./);
    await api.fcba.removeStatement({ id: d.id });
    expect((await file("next.pdf")).exhibitLabel).toBe("Exhibit E");
  });

  it("files every exhibit as Filed with a date-first stored name", async () => {
    const rows = await api.fcba.listStatements();
    const e = rows.find((r) => r.exhibitLabel === "Exhibit E")!;
    expect(e.filingStatus).toBe("filed");
    expect(e.storedAs).toMatch(/^\d{4}-\d{2}-\d{2}_ExhibitE_Exhibits-Disputes-Notices_next.pdf$/);
  });

  it("keeps a separate number series and attaches addenda", async () => {
    expect((await file("depo.pdf", { series: "number" })).exhibitLabel).toBe("Exhibit 1");
    expect((await file("depo2.pdf", { series: "number" })).exhibitLabel).toBe("Exhibit 2");
    const parent = (await api.fcba.listStatements()).find((r) => r.exhibitLabel === "Exhibit A")!;
    const a1 = await file("receipt.pdf", { parentId: parent.id });
    expect(a1.exhibitLabel).toBe("Exhibit A-A1");
    expect((await file("receipt2.pdf", { parentId: parent.id })).exhibitLabel).toBe("Exhibit A-A2");
    await expect(file("bad.pdf", { parentId: a1.id })).rejects.toThrow(/main exhibit/);
    await expect(api.fcba.removeStatement({ id: parent.id })).rejects.toThrow(/addend/);
    expect((await file("after.pdf")).exhibitLabel).toBe("Exhibit F");
  });

  it("edits evidence-log columns and status", async () => {
    const e = (await api.fcba.listStatements()).find((r) => r.exhibitLabel === "Exhibit E")!;
    await api.fcba.updateExhibit({ id: e.id, docDate: "2026-02-01", source: "Bank portal", proves: "Payment posted on time", filingStatus: "served" });
    const after = (await api.fcba.listStatements()).find((r) => r.id === e.id)!;
    expect(after).toMatchObject({ docDate: "2026-02-01", source: "Bank portal", proves: "Payment posted on time", filingStatus: "served" });
    expect(after.storedAs!.startsWith("2026-02-01_ExhibitE_")).toBe(true);
  });

  it("saves the case without resetting the counters", async () => {
    await api.fcba.saveCase({ defendant: "Example Bank", matter: "Doe v. Example Bank" });
    expect(await api.fcba.caseInfo()).toEqual({ defendant: "Example Bank", matter: "Doe v. Example Bank" });
    expect((await file("g.pdf")).exhibitLabel).toBe("Exhibit G");
  });

  it("logs violations with their own deadline", async () => {
    const r = await api.fcba.addViolation({ violationDate: "2026-01-10", defendant: "Example Bank", statute: "15 U.S.C. §1666(a)(3)", basis: "No resolution within two billing cycles." });
    expect(r.solDeadline).toBe("2027-01-10");
    const manual = await api.fcba.addViolation({ violationDate: "2026-01-11", defendant: "Example Bank", statute: "State law", basis: "x", solDeadline: "2029-01-01" });
    expect(manual).toEqual({ solDeadline: "2029-01-01", solRule: "Entered by you" });
    const rows = await api.fcba.violationLog();
    expect(rows).toHaveLength(2);
    await api.fcba.removeViolation({ id: rows[1].id });
    expect(await api.fcba.violationLog()).toHaveLength(1);
  });

  it("builds the list of exhibits and a backup without owner ids", async () => {
    const { text } = await api.fcba.listOfExhibits();
    expect(text).toContain("Case: Doe v. Example Bank");
    expect(text.indexOf("Exhibit A:")).toBeLessThan(text.indexOf("Exhibit A-A1"));
    expect(text.indexOf("Exhibit G:")).toBeLessThan(text.indexOf("Exhibit 1:"));
    const backup = await api.fcba.backup();
    expect(backup.format).toBe("rt-fcba-backup-v1");
    expect(backup.exhibits.find((x) => x.designation === "Exhibit A-A1")?.addendumOf).toBe("Exhibit A");
    expect(JSON.stringify(backup)).not.toContain('"userId"');
  });
});

describe.skipIf(!run)("evidence engine through the app API (integration)", () => {
  it("lists Filed exhibits, edits evidence columns, saves the case and returns the list", async () => {
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    expect(login.status).toBe(200);
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    const form = new FormData();
    form.append("file", new File([Buffer.from("%PDF-1.4\n%app\n%%EOF\n")], "app scan.pdf", { type: "application/pdf" }));
    form.append("category", "statements");
    const filed = await app.request("/api/mobile/fcba/exhibits", { method: "POST", headers: { Authorization: auth.Authorization }, body: form });
    expect(filed.status).toBe(201);

    const list = (await (await app.request("/api/mobile/fcba/exhibits", { headers: auth })).json()) as { exhibits: Array<{ id: number; fileName: string; filingStatus: string; storedAs: string }> };
    const mine = list.exhibits.find((e) => e.fileName === "app scan.pdf")!;
    expect(mine.filingStatus).toBe("filed");
    expect(mine.storedAs).toMatch(/^\d{4}-\d{2}-\d{2}_Exhibit[A-Z]+_Exhibits-Periodic-Statements_app_scan.pdf$/);

    const patch = await app.request(`/api/mobile/fcba/exhibits/${mine.id}`, { method: "PATCH", headers: auth, body: JSON.stringify({ source: "Issuer website", proves: "No itemized credits", filingStatus: "served" }) });
    expect(patch.status).toBe(200);
    expect((await app.request(`/api/mobile/fcba/exhibits/999999999`, { method: "PATCH", headers: auth, body: "{}" })).status).toBe(404);
    expect((await app.request(`/api/mobile/fcba/exhibits/${mine.id}`, { method: "PATCH", headers: auth, body: JSON.stringify({ docDate: "yesterday" }) })).status).toBe(400);

    const saved = await app.request("/api/mobile/fcba/case", { method: "PUT", headers: auth, body: JSON.stringify({ defendant: "App Bank", matter: "Doe v. App Bank" }) });
    const body = (await saved.json()) as { text: string; defendant: string };
    expect(body.defendant).toBe("App Bank");
    expect(body.text).toContain("app scan.pdf");
    expect((await app.request("/api/mobile/fcba/list-of-exhibits")).status).toBe(401);
  });

  it("adds, lists and deletes violation-log rows through the app API", async () => {
    const { Hono } = await import("hono");
    const { registerMobileRoutes } = await import("../../api/mobile-route");
    const app = new Hono();
    registerMobileRoutes(app as never);
    const login = await app.request("/api/mobile/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "scantest", password: "Scan-Test-Pass-1" }) });
    const { token } = (await login.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const before = ((await (await app.request("/api/mobile/fcba/violations", { headers: auth })).json()) as { violations: unknown[] }).violations.length;

    const added = await app.request("/api/mobile/fcba/violations", { method: "POST", headers: auth, body: JSON.stringify({ violationDate: "2026-02-01", defendant: "App Bank", statute: "15 U.S.C. §1692g(a)", basis: "No validation notice within 5 days." }) });
    expect(added.status).toBe(201);
    const body = (await added.json()) as { solDeadline: string; solRule: string; violations: Array<{ id: number; basis: string }> };
    expect(body.solDeadline).toBe("2027-02-01");
    expect(body.solRule).toMatch(/FDCPA/);
    expect(body.violations).toHaveLength(before + 1);

    expect((await app.request("/api/mobile/fcba/violations", { method: "POST", headers: auth, body: JSON.stringify({ violationDate: "Feb 1", defendant: "x", statute: "y", basis: "z" }) })).status).toBe(400);
    expect((await app.request("/api/mobile/fcba/violations", { method: "POST", headers: auth, body: JSON.stringify({ violationDate: "2026-02-01", defendant: "x", statute: "y", basis: "z", exhibitId: 999999999 }) })).status).toBe(400);

    const row = body.violations.find((v) => v.basis.startsWith("No validation"))!;
    const del = await app.request(`/api/mobile/fcba/violations/${row.id}`, { method: "DELETE", headers: auth });
    expect(((await del.json()) as { violations: unknown[] }).violations).toHaveLength(before);
    expect((await app.request("/api/mobile/fcba/violations")).status).toBe(401);
  });
});
