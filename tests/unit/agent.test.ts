import { describe, expect, it } from "vitest";
import { proposalsFrom, type DocumentReading } from "../../api/agent-router";

const base: DocumentReading = { docType: "other", summary: "A letter.", docDate: null, proves: "A letter from the bank.", suggestedPage: "documents", sheetTitle: null, sheet: [], courtCase: null, tradelines: [], events: [], reportIdentity: null, certifiedMail: [] };

describe("agent proposals", () => {
  it("always records a note and files the document as evidence", () => {
    const rows = proposalsFrom({ ...base, docDate: "2026-03-01" }, "a.pdf");
    expect(rows.map((r) => r.kind)).toEqual(["note", "exhibit"]);
    expect(rows[0]).toMatchObject({ kind: "note", status: "info" });
    expect(rows[1].payload).toMatchObject({ category: "disputes", docDate: "2026-03-01", proves: "A letter from the bank." });
  });

  it("logs certified-mail numbers (digits only, 20-22 long, once each) and routes bureau mail as FCRA", () => {
    const rows = proposalsFrom({ ...base, docType: "mail_receipt", certifiedMail: [
      { trackingNumber: "9589 0710 5270 1234 5678 90", addressee: "Equifax Information Services\nP.O. Box 740256", mailedDate: "2026-11-02", letter: null },
      { trackingNumber: "9589071052701234567890", addressee: "Equifax", mailedDate: null, letter: null },
      { trackingNumber: "1234", addressee: "Short Number Co", mailedDate: null, letter: null },
      { trackingNumber: "7019 0700 0000 1111 2222", addressee: null, mailedDate: "Nov 2", letter: "Furnisher dispute" },
    ] }, "receipts.jpg");
    const mail = rows.filter((r) => r.kind === "mail").map((r) => r.payload as Record<string, unknown>);
    expect(mail).toHaveLength(2);
    expect(mail[0]).toMatchObject({ trackingNumber: "9589071052701234567890", letterType: "fcra_bureau", mailedDate: "2026-11-02", letter: "Letter to Equifax Information Services" });
    expect(mail[1]).toMatchObject({ trackingNumber: "70190700000011112222", addressee: "Addressee not printed", letter: "Furnisher dispute" });
    expect(mail[1].mailedDate).toBeUndefined();
    expect(rows.find((r) => r.kind === "exhibit")!.payload).toMatchObject({ category: "tracking" });
  });

  it("keeps the audit letter the agent matched a receipt to", () => {
    const rows = proposalsFrom({ ...base, docType: "mail_receipt", certifiedMail: [
      { trackingNumber: "9589071052701234567890", addressee: "Comenity Bank", mailedDate: null, letter: null, forLetter: "Credit audit: ADS/COMENITY …1234 furnisher dispute" },
      { trackingNumber: "9589071052701234567906", addressee: "Unknown", mailedDate: null, letter: null, forLetter: null },
    ] }, "r.jpg");
    const mail = rows.filter((r) => r.kind === "mail");
    expect(mail[0].payload).toMatchObject({ forLetter: "Credit audit: ADS/COMENITY …1234 furnisher dispute" });
    expect(mail[0].summary).toContain("(for Credit audit: ADS/COMENITY …1234 furnisher dispute)");
    expect(mail[1].payload).not.toHaveProperty("forLetter");
  });

  it("takes a credit report's identity section with the SSN cut to its last 4 digits", () => {
    const rows = proposalsFrom({ ...base, docType: "credit_report", reportIdentity: { bureau: "transunion", names: "JANE DOE\nJANE A DOE", addresses: "1 MAIN ST MIAMI FL", ssnLast4: "XXX-XX-1234", dob: "1980-05-06" } }, "tu.pdf");
    expect(rows.find((r) => r.kind === "identity")!.payload).toMatchObject({ bureau: "transunion", ssnLast4: "1234", dob: "1980-05-06" });
    expect(rows.find((r) => r.kind === "exhibit")!.payload).toMatchObject({ category: "credit_reports" });
  });

  it("keeps valid sheet values and drops bad ones instead of the whole sheet", () => {
    const rows = proposalsFrom({ ...base, sheet: [{ key: "furnisher", value: "Example Bank" }, { key: "amount", value: "$1,234.50" }, { key: "statementDate", value: "March 2024" }] }, "s.pdf");
    const sheet = rows.find((r) => r.kind === "sheet")!;
    expect(sheet.payload).toEqual({ title: "s.pdf", values: { furnisher: "Example Bank", amount: 1234.5 } });
  });

  it("drafts a court case, marks a printed deadline for verification, and ignores unprinted dates", () => {
    const rows = proposalsFrom({ ...base, courtCase: { title: "Bank v. Doe", plaintiff: "Example Bank", defendant: "Jane Doe", court: "County Court", caseNumber: "2026-CC-1", caseType: null, filedOn: "2026-10-01", servedOn: "soon", nextDeadline: "2026-11-20", deadlineLabel: "Answer due", notes: null, originalCreditor: "Example Card Bank", accountType: "credit card", chargeOffDate: "2024-03-31", lastPaymentDate: "bad", allegedBalance: 2450.6, courtLevel: "county" } }, "summons.pdf");
    const c = rows.find((r) => r.kind === "case")!.payload as Record<string, unknown>;
    expect(c).toMatchObject({ filedOn: "2026-10-01", nextDeadline: "2026-11-20", caseType: "Debt collection" });
    expect(c.servedOn).toBeUndefined();
    expect(String(c.deadlineLabel)).toMatch(/verify/);
    expect(c).toMatchObject({ originalCreditor: "Example Card Bank", accountType: "credit card", chargeOffDate: "2024-03-31", allegedBalance: 2451, courtLevel: "county" });
    expect(c.lastPaymentDate).toBeUndefined();
  });

  it("keeps only the last 4 digits of an account and validates tradelines and events", () => {
    const t = { bureau: "experian" as const, furnisher: "LVNV Funding", accountRoot: "4111111111119363", role: "debt_buyer" as const, originalCreditor: null, accountStatus: "Collection", paymentHistory: null, specialComment: null, ccc: null, ecoa: null, creditLimit: null, highCredit: null, currentBalance: 713, pastDue: null, dateOpened: "2019-02", dofd: "2023-04-01", dateClosed: null, lastPayment: null, dateReported: null, firstReported: null, onRecordUntil: null, reportDate: null, reportNumber: null, excerpt: null };
    const rows = proposalsFrom({ ...base, tradelines: [t], events: [{ date: "2026-01-05", event: "Letter sent" }, { date: "Jan 2026", event: "bad date" }] }, "report.pdf");
    const tl = rows.find((r) => r.kind === "tradeline")!.payload as Record<string, unknown>;
    expect(tl).toMatchObject({ accountRoot: "9363", dofd: "2023-04-01", currentBalance: 713 });
    expect(tl.dateOpened).toBe("2019-02"); // month and year only: kept for the DOFD audit
    expect(rows.filter((r) => r.kind === "event")).toHaveLength(1);
  });

  it("keeps credit-report dates printed as month and year only, for the DOFD re-aging audit", () => {
    const line = { bureau: "equifax" as const, furnisher: "Midland Credit", accountRoot: "XXXX5521", role: "debt_buyer" as const, originalCreditor: "Synchrony Bank",
      accountStatus: "Collection", paymentHistory: "2024-01:COLL", specialComment: null, ccc: null, ecoa: "1", creditLimit: null, highCredit: null, currentBalance: 900, pastDue: 900,
      dateOpened: "11/2024", dofd: "2024-03", dateClosed: null, lastPayment: "March 2024", dateReported: "2026-11-30", firstReported: null, onRecordUntil: "03/2031", reportDate: null, reportNumber: null, excerpt: "Collection" };
    const t = proposalsFrom({ ...base, docType: "credit_report", tradelines: [line] }, "efx.pdf").find((r) => r.kind === "tradeline")!.payload;
    expect(t).toMatchObject({ accountRoot: "5521", dateOpened: "2024-11", dofd: "2024-03", onRecordUntil: "2031-03", dateReported: "2026-11-30" });
    expect((t as Record<string, unknown>).lastPayment).toBeUndefined();
  });
});
