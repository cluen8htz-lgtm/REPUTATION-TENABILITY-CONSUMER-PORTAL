import { describe, expect, it } from "vitest";
import { callProblems, classify, mergedViolation, outputContract, pipeline, provesProblem, ruleChecks, statusLabel, type OpExhibit, type OperatorInput } from "@contracts/operator";

const ex = (o: Partial<OpExhibit> = {}): OpExhibit => ({
  id: 1, exhibitLabel: "Exhibit A", fileName: "june_statement.pdf", category: "statements", folder: "Exhibits - Periodic Statements", docDate: "2026-06-03",
  source: "Chase online banking", proves: "Payment of $85 cleared 2026-06-01, rebutting the 30-day late mark under 15 U.S.C. § 1681s-2(a)", statute: null,
  filingStatus: "filed", storedAs: "2026-06-03_ExhibitA_x.pdf", parentId: null, subSeq: 0, addendumSeq: 0, series: "letter", createdAt: "2026-06-03T14:07:00.000Z", ...o,
});

describe("classification (Section 6)", () => {
  it("maps document signals to blueprint folders and hooks", () => {
    expect(classify(ex()).folder).toBe("Financial Records");
    expect(classify(ex({ fileName: "green card.jpg", subSeq: 1, category: "tracking" })).folder).toBe("Dispute Documentation");
    const v = classify(ex({ fileName: "experian_results.pdf", category: "responses", proves: "Experian verified the late mark" }));
    expect(v.folder).toBe("Correspondence Received");
    expect(v.hint?.statute).toBe("15 U.S.C. § 1681i(a)");
    expect(classify(ex({ fileName: "capital one denial letter.pdf", category: "scores" })).injuryLikely).toBe(true);
    expect(classify(ex({ fileName: "tu.pdf", category: "credit_reports", proves: null })).folder).toBe("Credit Report Pulls");
    expect(classify(ex({ fileName: "letter.pdf", category: "disputes", proves: null, filingStatus: "received" })).folder).toBe("Correspondence Received");
  });
});

describe("status model (Section 5)", () => {
  it("never says pending", () => {
    expect(statusLabel(ex())).toBe("Filed 14:07");
    expect(statusLabel(ex({ parentId: 4, subSeq: 0 }))).toBe("Addendum · Filed 14:07");
    expect(statusLabel(ex({ filingStatus: "served" }))).toMatch(/^Served/);
  });
});

describe("rule helpers", () => {
  it("flags generic or statute-less proves", () => {
    expect(provesProblem("This is inaccurate", null)).toMatch(/generic/);
    expect(provesProblem("Balance reported as $900 though the account was paid in May", null)).toMatch(/statute/);
    expect(provesProblem("Balance reported as $900 though the account was paid in May", "§ 1681s-2(a)")).toBeNull();
    expect(provesProblem("", null)).toMatch(/empty/);
  });
  it("flags merged violations and vague calls", () => {
    expect(mergedViolation({ statute: "15 U.S.C. § 1681i(a); § 1681e(b)" })).toBe(true);
    expect(mergedViolation({ statute: "15 U.S.C. § 1681i(a)(1)(A)" })).toBe(false);
    expect(callProblems({ id: 1, collectorName: "X", phoneNumber: null, calledAt: "2026-05-01", summary: "rude" })).toHaveLength(3);
    expect(callProblems({ id: 1, collectorName: "X", phoneNumber: "800-555-0100", calledAt: "2026-05-01 09:14", summary: "Said they would sue Friday unless I paid $400 today." })).toEqual([]);
  });
});

describe("ruleChecks (Section 4)", () => {
  const base: OperatorInput = {
    exhibits: [ex()], violations: [{ id: 1, violationDate: "2026-06-10", defendant: "Chase Bank", statute: "15 U.S.C. § 1681s-2(b)", basis: "x", solDeadline: "2028-06-10", solRule: "r", exhibitId: 1 }],
    calls: [], disputes: [], notes: [{ exhibitId: 1, injury: "no", injuryNote: null, hintAccepted: false }], defendant: "Chase", lastBackupAt: "2026-06-11T00:00:00Z", lastChangeAt: "2026-06-10T00:00:00Z",
  };
  const tone = (d: OperatorInput) => Object.fromEntries(ruleChecks(d).map((r) => [r.rule, r.tone]));
  it("passes a clean file", () => {
    expect(tone(base)).toEqual({ 1: "info", 2: "ok", 3: "ok", 4: "ok", 5: "ok", 6: "ok", 7: "info", 8: "ok", 9: "info", 10: "ok" });
  });
  it("warns on each broken rule", () => {
    const t = tone({
      ...base,
      exhibits: [ex({ proves: "wrong", storedAs: null, source: "" })],
      violations: [{ ...base.violations[0], defendant: "Experian", statute: "§ 1681i(a) and § 1681e(b)" }],
      calls: [{ id: 1, collectorName: "X", phoneNumber: null, calledAt: "2026-05-01", summary: "rude" }],
      disputes: [{ furnisher: "Chase", gateOpen: false, furnisherMailed: true }],
      notes: [], lastBackupAt: null,
    });
    for (const r of [1, 2, 3, 4, 5, 6, 7, 8, 10]) expect(t[r]).toBe("warn");
  });
});

describe("output contract (Section 7) and pipeline (Section 3)", () => {
  it("writes the six per-file lines", () => {
    const x = ex({ fileName: "experian_results.pdf", category: "responses", proves: "Experian verified the late mark" });
    const text = outputContract(x, [], undefined);
    expect(text).toMatch(/^1\. DESIGNATION: Exhibit A/);
    expect(text).toMatch(/3\. FOLDER: Correspondence Received/);
    expect(text).toMatch(/\[NOT ASKED\]/);
    expect(text).toMatch(/5\. VIOLATION ROW: suggested — 15 U\.S\.C\. § 1681i\(a\)/);
    expect(text).toMatch(/6\. STATUS: Filed 14:07/);
    expect(text).not.toMatch(/pending/i);
    expect(pipeline(x, []).find((s) => s.step === 5)?.done).toBe(false);
  });
});
