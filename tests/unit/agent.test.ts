import { describe, expect, it } from "vitest";
import { proposalsFrom, type DocumentReading } from "../../api/agent-router";

const base: DocumentReading = { docType: "other", summary: "A letter.", suggestedPage: "documents", sheetTitle: null, sheet: [], courtCase: null, tradelines: [], events: [] };

describe("agent proposals", () => {
  it("always records a note and nothing else for an empty reading", () => {
    const rows = proposalsFrom(base, "a.pdf");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "note", status: "info" });
  });

  it("keeps valid sheet values and drops bad ones instead of the whole sheet", () => {
    const rows = proposalsFrom({ ...base, sheet: [{ key: "furnisher", value: "Example Bank" }, { key: "amount", value: "$1,234.50" }, { key: "statementDate", value: "March 2024" }] }, "s.pdf");
    const sheet = rows.find((r) => r.kind === "sheet")!;
    expect(sheet.payload).toEqual({ title: "s.pdf", values: { furnisher: "Example Bank", amount: 1234.5 } });
  });

  it("drafts a court case, marks a printed deadline for verification, and ignores unprinted dates", () => {
    const rows = proposalsFrom({ ...base, courtCase: { title: "Bank v. Doe", plaintiff: "Example Bank", defendant: "Jane Doe", court: "County Court", caseNumber: "2026-CC-1", caseType: null, filedOn: "2026-10-01", servedOn: "soon", nextDeadline: "2026-11-20", deadlineLabel: "Answer due", notes: null } }, "summons.pdf");
    const c = rows.find((r) => r.kind === "case")!.payload as Record<string, unknown>;
    expect(c).toMatchObject({ filedOn: "2026-10-01", nextDeadline: "2026-11-20", caseType: "Debt collection" });
    expect(c.servedOn).toBeUndefined();
    expect(String(c.deadlineLabel)).toMatch(/verify/);
  });

  it("keeps only the last 4 digits of an account and validates tradelines and events", () => {
    const t = { bureau: "experian" as const, furnisher: "LVNV Funding", accountRoot: "4111111111119363", role: "debt_buyer" as const, originalCreditor: null, accountStatus: "Collection", paymentHistory: null, specialComment: null, ccc: null, ecoa: null, creditLimit: null, highCredit: null, currentBalance: 713, pastDue: null, dateOpened: "2019-02", dofd: "2023-04-01", dateClosed: null, lastPayment: null, dateReported: null, firstReported: null, onRecordUntil: null, reportDate: null, reportNumber: null, excerpt: null };
    const rows = proposalsFrom({ ...base, tradelines: [t], events: [{ date: "2026-01-05", event: "Letter sent" }, { date: "Jan 2026", event: "bad date" }] }, "report.pdf");
    const tl = rows.find((r) => r.kind === "tradeline")!.payload as Record<string, unknown>;
    expect(tl).toMatchObject({ accountRoot: "9363", dofd: "2023-04-01", currentBalance: 713 });
    expect(tl.dateOpened).toBeUndefined();
    expect(rows.filter((r) => r.kind === "event")).toHaveLength(1);
  });
});
