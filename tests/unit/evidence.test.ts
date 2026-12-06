import { describe, expect, it } from "vitest";
import { addYears, addendumLabel, datedFileName, letterIndex, listOfExhibits, noPrivateClaim, numberIndex, numberLabel, solDeadline } from "../../contracts/evidence";
import { exhibitLabel } from "../../contracts/fcba-engine";

describe("exhibit designations", () => {
  it("round-trips letter labels, including past Z", () => {
    for (const i of [0, 1, 25, 26, 27, 51, 52, 701, 702]) expect(letterIndex(exhibitLabel(i))).toBe(i);
    expect(exhibitLabel(26)).toBe("Exhibit AA");
    expect(letterIndex("Exhibit C-A1")).toBeNull();
    expect(letterIndex("Exhibit 3")).toBeNull();
  });
  it("numbers and addenda", () => {
    expect(numberLabel(7)).toBe("Exhibit 7");
    expect(numberIndex("Exhibit 12")).toBe(12);
    expect(numberIndex("Exhibit C")).toBeNull();
    expect(addendumLabel("Exhibit C", 2)).toBe("Exhibit C-A2");
  });
  it("names files date-first so folders sort by date", () => {
    expect(datedFileName("2026-03-14", "Exhibit C", "Exhibits - Disputes & Notices", "dispute letter (TU).pdf"))
      .toBe("2026-03-14_ExhibitC_Exhibits-Disputes-Notices_dispute_letter_TU.pdf");
    expect(datedFileName("2026-03-14", "Exhibit C-A1", "X", "a.pdf").startsWith("2026-03-14_ExhibitC-A1_")).toBe(true);
  });
});

describe("limitation estimates", () => {
  it("gives § 1681s-2(a)-only rows no suit deadline (no private right of action)", () => {
    for (const st of ["15 U.S.C. § 1681s-2(a)(7)", "15 U.S.C. § 1681s-2(a)(8)(E); 12 C.F.R. § 1022.43(e)", "15 U.S.C. § 1681s-2(a)(1)(A)"]) {
      expect(noPrivateClaim(st)).toBe(true);
      const e = solDeadline({ statute: st, violationDate: "2026-01-01" });
      expect(e.deadline).toBeNull();
      expect(e.rule).toMatch(/No private right of action.*1681s-2\(c\)–\(d\)/);
      expect(e.rule.length).toBeLessThanOrEqual(160); // fcbaViolationLog.solRule is varchar(160)
    }
    for (const st of ["15 U.S.C. § 1681s-2(b)", "15 U.S.C. § 1681i(a)(1)(A)", "15 U.S.C. § 1681s-2(a)(7), (b)", "15 U.S.C. § 1681s-2(a)(2); 15 U.S.C. § 1692e"]) {
      expect(noPrivateClaim(st)).toBe(false);
      expect(solDeadline({ statute: st, violationDate: "2026-01-01" }).deadline).not.toBeNull();
    }
  });
  it("adds years and handles leap days", () => {
    expect(addYears("2024-02-29", 1)).toBe("2025-02-28");
    expect(addYears("2026-01-15", 2)).toBe("2028-01-15");
  });
  it("FCRA: 2 years from discovery, capped at 5 years from the violation", () => {
    expect(solDeadline({ statute: "15 U.S.C. § 1681i(a)", violationDate: "2026-01-10" }).deadline).toBe("2028-01-10");
    expect(solDeadline({ statute: "FCRA 1681s-2(b)", violationDate: "2020-01-10", discoveryDate: "2024-06-01" }).deadline).toBe("2025-01-10");
  });
  it("FDCPA and TILA/FCBA: 1 year", () => {
    expect(solDeadline({ statute: "15 U.S.C. §1692g(a)", violationDate: "2026-05-01" }).deadline).toBe("2027-05-01");
    expect(solDeadline({ statute: "15 U.S.C. §1666(a)(3)", violationDate: "2026-05-01" }).deadline).toBe("2027-05-01");
  });
  it("earliest wins when several statutes are named; unknown statutes ask for a date", () => {
    expect(solDeadline({ statute: "1681i and 1692e", violationDate: "2026-05-01" }).deadline).toBe("2027-05-01");
    const unknown = solDeadline({ statute: "State UDAP", violationDate: "2026-05-01" });
    expect(unknown.deadline).toBeNull();
    expect(unknown.rule).toMatch(/Enter the deadline/);
  });
});

describe("list of exhibits", () => {
  it("orders letters, then numbers, with addenda under their parent", () => {
    const text = listOfExhibits({ matter: "Doe v. Bank", defendant: "Bank" }, [
      { id: 3, exhibitLabel: "Exhibit 1", fileName: "depo.pdf", folder: "F", docDate: null, parentId: null, series: "number" },
      { id: 2, exhibitLabel: "Exhibit B", fileName: "b.pdf", folder: "F", docDate: "2026-02-01", parentId: null, series: "letter" },
      { id: 1, exhibitLabel: "Exhibit A", fileName: "a.pdf", folder: "F", docDate: "2026-01-01", parentId: null, series: "letter" },
      { id: 4, exhibitLabel: "Exhibit A-A1", fileName: "receipt.pdf", folder: "F", docDate: null, parentId: 1, series: "letter" },
    ]);
    const lines = text.split("\n");
    expect(lines.slice(0, 3)).toEqual(["LIST OF EXHIBITS", "Case: Doe v. Bank", "Defendant: Bank"]);
    expect(lines.slice(4)).toEqual([
      "Exhibit A: a.pdf (F, dated 2026-01-01)",
      "    Exhibit A-A1 (addendum): receipt.pdf",
      "Exhibit B: b.pdf (F, dated 2026-02-01)",
      "Exhibit 1: depo.pdf (F)",
    ]);
  });
});
