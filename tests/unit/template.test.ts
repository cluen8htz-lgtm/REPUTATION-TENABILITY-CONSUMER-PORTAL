import { describe, expect, it } from "vitest";
import { clocksFor, factFor, placeholders, revise, vagueClaims, vagueSentences, type Input } from "@contracts/template";

const exhibits = [
  { id: 1, exhibitLabel: "Exhibit A", fileName: "experian report.pdf", docDate: "2026-10-01", source: null, proves: null, storedAs: null, folder: "x", createdAt: "2026-10-01T10:00:00.000Z", parentId: null },
  { id: 2, exhibitLabel: "Exhibit B", fileName: "bureau dispute.pdf", docDate: "2026-10-05", source: null, proves: null, storedAs: null, folder: "x", createdAt: "2026-10-05T10:00:00.000Z", parentId: null },
  { id: 3, exhibitLabel: "Exhibit B-1", fileName: "green card.jpg", docDate: null, source: null, proves: null, storedAs: null, folder: "x", createdAt: "2026-10-09T10:00:00.000Z", parentId: 2 },
];
const base = (o: Partial<Input> = {}): Input => ({
  original: "[Date]\n\nTo: {{Creditor Name}}\nRe: Account XXXX\n\nUnder the FCRA, the late payments on this account are inaccurate. See Exhibit 1 and Exhibit 2.\n\nSincerely,\n[Your Name]\n[Phone]",
  kind: "furnisher_dispute", facts: { today: "2026-12-06", opponentName: "Capital One", accountLast4: "4821", yourName: null }, posture: "pre_suit", state: "FL",
  exhibits, selectedExhibitIds: [1, 2], priorExhibitIds: [2], filedAsId: null,
  dispute: { id: 7, furnisher: "Capital One", accountLast4: "4821", items: [{ field: "Payment History Profile (18)", reported: "30 days late 03/2026", correct: "Current", why: "Autopay statement shows payment on time" }] },
  violations: [], startDate: "2026-12-08", rejected: [], ...o,
});

describe("placeholders and facts", () => {
  it("finds the common syntaxes and maps them to facts", () => {
    expect(placeholders("[Date] {{Creditor Name}} <<ADDRESS>> ____ XXXX [CITE-CHECK] [NEED: x]")).toEqual(["[Date]", "{{Creditor Name}}", "<<ADDRESS>>", "____", "XXXX"]);
    expect(factFor("{{Creditor Name}}", null)).toBe("opponentName");
    expect(factFor("[Plaintiff's Name]", "defendant")).toBe("opponentName");
    expect(factFor("[Defendant Name]", "defendant")).toBe("yourName");
    expect(factFor("[Your Address]", null)).toBe("yourAddress");
    expect(factFor("[Case No.]", null)).toBe("caseNumber");
    expect(factFor("[Phone]", null)).toBeNull();
    expect(factFor("{{Bureau Name}}", null)).toBeNull();
    expect(factFor("[Bureau Address]", null)).toBeNull();
  });
  it("flags inaccuracy claims unless they name the field, what is reported, what is correct and why", () => {
    expect(vagueSentences("This account is inaccurate.")).toEqual(["This account is inaccurate."]);
    expect(vagueClaims("This balance is inaccurate.")[0].missing).toEqual(["what is reported", "what is correct", "why it is wrong"]);
    expect(vagueClaims("The Payment Rating is inaccurate and should read 0.")[0].missing).toEqual(["what is reported", "why it is wrong"]);
    expect(vagueSentences("The balance is inaccurate: it is reported as $2,410 but should read $0 because the account was paid in full (see Exhibit C).")).toEqual([]);
    expect(vagueSentences("The Account Status is incorrect and shows 97. It should read 13 because Exhibit D, the payoff letter, confirms payment.")).toEqual([]);
  });
});

describe("revise", () => {
  it("runs all six locks and lists what is still needed", () => {
    const r = revise(base());
    expect(r.text).toMatch(/^2026-12-06\n\nTo: Capital One\nRe: Account 4821\nPrior-stage evidence: Exhibit B \(bureau dispute\.pdf\)\./);
    expect(r.text).toMatch(/FCRA \(15 U\.S\.C\. § 1681s-2\(a\)\(8\); 12 C\.F\.R\. § 1022\.43\),/);
    expect(r.text).toMatch(/1\. Payment History Profile \(18\) — reported: 30 days late 03\/2026; correct: Current/);
    expect(r.text).toMatch(/See Exhibit A and Exhibit B\./);
    expect(r.text).toMatch(/LIST OF EXHIBITS\nExhibit A — experian report\.pdf \(2026-10-01\)\nExhibit B — bureau dispute\.pdf[\s\S]*Exhibit B-1 — green card\.jpg/);
    expect(r.text).toMatch(/STATE CONVERSION NOTE \(Florida/);
    expect(r.text).toMatch(/CLOCKS\n• Response clock: furnisher investigation due: 2027-01-07/);
    expect(r.text).toMatch(/Return receipt slot reserved: \[THIS LETTER'S EXHIBIT\]-1/);
    expect(r.need).toEqual(expect.arrayContaining(["[YOUR NAME]", "[PHONE]", "[CERTIFIED MAIL NUMBER]"]));
    expect(r.text).toMatch(/NEED FROM YOU:\n• \[YOUR NAME\]/);
    expect(new Set(r.changes.map((c) => c.lock))).toEqual(new Set(["fact", "doctrine", "statute", "specificity", "exhibit", "clock"]));
  });
  it("keeps the original wording for a rejected change", () => {
    const first = revise(base());
    const statute = first.changes.find((c) => c.lock === "statute" && c.before === "the FCRA")!;
    const r = revise(base({ rejected: [statute.id] }));
    expect(r.text).not.toMatch(/FCRA \(15 U\.S\.C/);
    expect(r.changes.find((c) => c.id === statute.id)?.accepted).toBe(false);
  });
  it("uses violation-row statutes and warns on missing prior stage", () => {
    const r = revise(base({ kind: "complaint", priorExhibitIds: [], violations: [{ id: 1, violationDate: "2026-11-01", defendant: "Capital One", statute: "15 U.S.C. § 1681s-2(b)", basis: "x", solDeadline: "2028-11-01", solRule: "2 yr" }] }));
    expect(r.text).toMatch(/FCRA \(15 U\.S\.C\. § 1681s-2\(b\)\)/);
    expect(r.warnings.join(" ")).toMatch(/Doctrine 9/);
    expect(r.clocks[0].date).toBe("2028-11-01");
    expect(r.text).not.toMatch(/Certified Mail No/);
  });
  it("names exactly what a vague claim is missing", () => {
    const r = revise(base({ dispute: null, original: "Re: x\n\nThis balance is inaccurate." }));
    const c = r.changes.find((x) => x.lock === "specificity")!;
    expect(c.after).toBe("This balance is inaccurate. [NEED: what is reported, what is correct, why it is wrong]");
    expect(r.need).toContain("[NEED: field-level explanation]");
  });
  it("counts answer deadlines by state", () => {
    expect(clocksFor("answer", "2026-12-01", "FL", [])[0].date).toBe("2026-12-21");
    expect(clocksFor("answer", "2026-12-01", "CA", [])[0].date).toBe("2026-12-31");
    expect(clocksFor("answer", null, "TX", [])[0].date).toMatch(/NEED/);
  });
});
