import { describe, expect, it } from "vitest";
import {
  QUESTIONNAIRE_FIELDS, SHEET_FIELDS, caseParamsMd, cleanValues, clocks, embeddedGaps, extractionSheetText, masterTimeline, redFlags, routing, timelineCsv,
  type Sheet,
} from "@contracts/intake";

const sheet = (id: number, values: Sheet["values"], extra: Partial<Sheet> = {}): Sheet => ({ id, values, ...extra });
const codes = (s: Sheet[]) => redFlags(s).map((f) => f.code);

describe("cleanValues", () => {
  it("keeps known keys, normalizes money and drops blanks", () => {
    const r = cleanValues(SHEET_FIELDS, { furnisher: " LVNV ", f21: "$1,234.50", f22: "", unknown: "x", disputeOpen: false, f8: "R" });
    expect(r.error).toBeUndefined();
    expect(r.values).toEqual({ furnisher: "LVNV", f21: 1234.5, f8: "R" });
  });
  it("rejects bad dates, selects and multis", () => {
    expect(cleanValues(SHEET_FIELDS, { dofd: "02/2024" }).error).toMatch(/YYYY-MM-DD/);
    expect(cleanValues(QUESTIONNAIRE_FIELDS, { opponentRole: "judge" }).error).toMatch(/pick one/);
    expect(cleanValues(QUESTIONNAIRE_FIELDS, { theories: ["fcba", "bogus", "fcba"] }).values.theories).toEqual(["fcba"]);
  });
});

describe("red flags", () => {
  it("RF-1 status 11 with past due", () => {
    expect(codes([sheet(1, { f17a: "11", f22: 75 })])).toContain("RF-1");
    expect(codes([sheet(1, { f17a: "11", f22: 0 })])).not.toContain("RF-1");
  });
  it("RF-2 DOFD missing or inconsistent", () => {
    expect(codes([sheet(1, { f17a: "97" })])).toContain("RF-2");
    expect(codes([sheet(1, { f17a: "97", dofd: "2024-08-01", chargeOffDate: "2024-03-01" })])).toContain("RF-2");
    expect(codes([sheet(1, { f17a: "97", dofd: "2024-01-01", chargeOffDate: "2024-07-01" })])).not.toContain("RF-2");
  });
  it("RF-3 collection without K1 or with placement date as Date Opened", () => {
    expect(codes([sheet(1, { f17a: "93", furnisher: "LVNV" })])).toContain("RF-3");
    const f = redFlags([sheet(1, { f17a: "93", k1: "Credit One", dofd: "2023-10-18", dateOpened: "2024-06-01" })]);
    expect(f.map((x) => x.title)).toContain("Date Opened reported as the collection placement date");
  });
  it("RF-4 open dispute without a CCC", () => {
    expect(codes([sheet(1, { disputeOpen: true })])).toContain("RF-4");
    expect(codes([sheet(1, { disputeOpen: true, f20: "XB" })])).not.toContain("RF-4");
  });
  it("RF-5 embedded B and D", () => {
    expect(embeddedGaps("000B11")).toEqual({ b: true, d: false });
    expect(embeddedGaps("0001BBB")).toEqual({ b: false, d: false });
    expect(embeddedGaps("00D1")).toEqual({ b: false, d: true });
    expect(codes([sheet(1, { f18: "0 0 B 1" })])).toContain("RF-5");
  });
  it("RF-6 duplicates across sheets", () => {
    const f = redFlags([sheet(1, { furnisher: "Midland", accountLast4: "1111", dofd: "2023-01-05" }), sheet(2, { furnisher: "MIDLAND", accountLast4: "2222", dofd: "2023-01-05" })]);
    expect(f.find((x) => x.code === "RF-6")?.sheetIds).toEqual([1, 2]);
    expect(codes([sheet(1, { furnisher: "Midland", accountLast4: "1111", dofd: "2023-01-05" }), sheet(2, { furnisher: "Midland", accountLast4: "1111", dofd: "2023-01-05" })])).not.toContain("RF-6");
  });
  it("RF-7 collection balance above original, RF-8 paid deleted", () => {
    expect(codes([sheet(1, { f17a: "93", k1: "X", dofd: "2023-01-01", f21: 900, originalAmount: 713 })])).toContain("RF-7");
    expect(codes([sheet(1, { paidDeleted: true })])).toContain("RF-8");
  });
});

describe("timeline, clocks and routing", () => {
  const params = { statementDate: "2026-01-10", validationNotice: "2026-02-01", suitServed: "2026-03-02", state: "FL", dofd: "2023-10-18", theories: ["fcba", "collection_suit"], documents: ["agreement"], opponentRole: "debt_buyer", opposingAttorneys: "Jane Roe, Esq." };
  it("builds a sorted master timeline from every source", () => {
    const rows = masterTimeline({
      params,
      sheets: [sheet(1, { furnisher: "Chase", dofd: "2023-10-18" }, { exhibitLabel: "Exhibit B" })],
      exhibits: [{ exhibitLabel: "Exhibit A", fileName: "stmt.pdf", docDate: "2026-01-10", proves: "Credits $0.00", statute: "§ 1637(b)" }],
      service: [{ letter: "Billing-error notice", trackingNumber: "9589071052700000000000", mailedDate: "2026-02-15", deliveredDate: "2026-02-18", letterExhibit: "Exhibit C" }],
      violations: [{ violationDate: "2026-01-10", basis: "No origination entry", statute: "§ 1637(b)(2)", exhibit: "Exhibit A" }],
      manual: [{ id: 9, date: "2026-02-20", event: "Called creditor", source: null, statute: null, exhibit: null }],
    });
    expect(rows.map((r) => r.date)).toEqual([...rows.map((r) => r.date)].sort());
    expect(rows.find((r) => r.origin === "sheet")?.source).toMatch(/UNCONFIRMED/);
    expect(rows.filter((r) => r.origin === "service")).toHaveLength(2);
    expect(timelineCsv(rows).split("\n")[0]).toBe("Date,Event,Source Doc,Statute Triggered,Exhibit");
  });
  it("estimates clocks", () => {
    const c = clocks(params);
    expect(c.find((x) => x.label.startsWith("FCBA"))?.date).toBe("2026-03-11");
    expect(c.find((x) => x.label.startsWith("Answer"))?.date).toBe("2026-03-22");
    expect(c.find((x) => x.label.startsWith("§ 1692g"))?.date).toBe("2026-03-03");
    expect(c.find((x) => x.label.startsWith("Negative"))?.date).toBe("2031-04-15"); // DOFD + 180 days + 7 years
    const ucc = (state: string) => clocks({ ...params, state, ucc9210Demand: "2026-03-01" }).find((x) => x.label.startsWith("UCC"))!.basis;
    expect(ucc("FL")).toContain("UCC § 9-210(b); Fla. Stat. § 679.210(2)");
    expect(ucc("CA")).toContain("UCC § 9-210(b); Cal. Com. Code § 9210(b)");
    expect(ucc("TX")).toContain("(UCC § 9-210(b))");
  });
  it("routes, lists missing documents and raises the creditor and Heintz notes", () => {
    const r = routing(params, [], [sheet(1, {})]);
    expect(r.routes[0].module).toBe("Confirm extraction sheets");
    expect(r.routes.some((x) => x.link === "/portal/cases" && x.urgent)).toBe(true);
    expect(r.routes.some((x) => x.link === "/portal/billing-error")).toBe(true);
    expect(r.missingDocs).toContain("All periodic statements");
    expect(r.notes.join(" ")).toMatch(/1602\(g\)/);
    expect(r.notes.join(" ")).toMatch(/§ 1641/);
    expect(r.notes.join(" ")).not.toMatch(/Vincent/); // FDCPA false-name case, not assignee liability
    expect(r.notes.join(" ")).toMatch(/Heintz/);
  });
  it("writes case-params.md and extraction sheets", () => {
    const md = caseParamsMd(params);
    expect(md).toMatch(/## SECTION A — PARTIES/);
    expect(md).toMatch(/Theories: FCBA billing error; Collection suit/);
    expect(md).toMatch(/Case number: \[TBD\]/);
    const s = sheet(1, { furnisher: "LVNV", f17a: "93", f21: 713 });
    expect(extractionSheetText(s, redFlags([s]))).toMatch(/NOT YET CONFIRMED[\s\S]*RF-3/);
  });
});
