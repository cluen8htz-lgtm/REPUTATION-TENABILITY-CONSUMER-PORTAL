import { describe, expect, it } from "vitest";
import { bureauGate, cfpbComplaints, crossCheck1099, letterFor, nextStep, roundClock, suggestions, vagueItems, type Dispute, type Round } from "@contracts/disputes";

const dispute = (over: Partial<Dispute> = {}): Dispute => ({
  id: 1, furnisher: "Dade County FCU", accountLast4: "0815", playbook: "late_payments", reportPulledDate: "2026-11-01",
  items: [{ field: "Payment History Profile (18)", reported: "30 in Mar 2024", correct: "OK in Mar 2024", why: "Paid on time; bank statement shows the payment cleared 2024-03-02." }],
  form1099: null, form1099Date: null, form1099Amount: null, reportedBalance: null, dofd: null, furnisherAddress: null, acceptedKeys: [], ...over,
});
let next = 1;
const round = (over: Partial<Round>): Round => ({ id: next++, kind: "bureau", bureau: null, approved: true, mailedDate: null, deliveredDate: null, extended: false, result: "pending", resultDate: null, noticesProduced: false, docsProduced: false, ...over });
const bureaus = (over: Partial<Round> = {}) => (["experian", "equifax", "transunion"] as const).map((b) => round({ bureau: b, ...over }));
const TODAY = "2026-12-20";

describe("clocks", () => {
  it("starts on delivery: bureau 30 (+15), furnisher 30", () => {
    expect(roundClock(round({ deliveredDate: "2026-11-05" })).deadline).toBe("2026-12-05");
    expect(roundClock(round({ deliveredDate: "2026-11-05", extended: true })).deadline).toBe("2026-12-20");
    expect(roundClock(round({ kind: "furnisher_direct", deliveredDate: "2026-11-05" })).basis).toMatch(/1022\.43/);
    expect(roundClock(round({ mailedDate: "2026-11-01" })).deadline).toBeNull();
  });
});

describe("Doctrine 1 gate and Doctrine 2 specificity", () => {
  it("stays closed until all three bureaus answered or ran out of time", () => {
    const d = dispute();
    expect(bureauGate(d, bureaus(), TODAY).missing).toHaveLength(3);
    const rs = bureaus({ mailedDate: "2026-11-02", deliveredDate: "2026-11-05", result: "verified", resultDate: "2026-11-30" });
    expect(bureauGate(d, rs, TODAY).open).toBe(true);
    rs[2].result = "pending";
    rs[2].deliveredDate = "2026-12-01";
    expect(bureauGate(d, rs, TODAY).open).toBe(false);
    rs[2].deliveredDate = "2026-11-10"; // clock ran out on 2026-12-10 → silence counts as the result
    expect(bureauGate(d, rs, TODAY).open).toBe(true);
    expect(bureauGate(dispute({ reportPulledDate: null }), rs, TODAY).open).toBe(false);
  });
  it("rejects vague items", () => {
    expect(vagueItems(dispute({ items: [] }))[0]).toMatch(/at least one/);
    expect(vagueItems(dispute({ items: [{ field: "DOFD (25)", reported: "", correct: "2023-01-05", why: "" }] }))[0]).toMatch(/reported, why/);
    expect(vagueItems(dispute())).toEqual([]);
  });
});

describe("violation suggestions", () => {
  it("bureau verified or late, furnisher verified without notices or silent", () => {
    const rs = [
      round({ bureau: "experian", mailedDate: "2026-10-01", deliveredDate: "2026-10-05", result: "verified", resultDate: "2026-10-20" }),
      round({ bureau: "equifax", mailedDate: "2026-10-01", deliveredDate: "2026-10-05" }),
      round({ kind: "furnisher_direct", mailedDate: "2026-11-01", deliveredDate: "2026-11-04", result: "verified", resultDate: "2026-11-25" }),
      round({ kind: "escalation", mailedDate: "2026-11-10", deliveredDate: "2026-11-12" }),
    ];
    const s = suggestions(dispute(), rs, TODAY);
    const statutes = s.map((x) => x.statute);
    expect(statutes.filter((x) => x === "15 U.S.C. § 1681i(a)(1)(A)")).toHaveLength(2); // Experian verified + Equifax late
    expect(statutes).toContain("15 U.S.C. § 1681e(b)");
    expect(statutes).toContain("15 U.S.C. § 1681s-2(a)(7)");
    expect(statutes).toContain("15 U.S.C. § 1681s-2(b)"); // verified without records, and escalation silence
    expect(new Set(s.map((x) => x.key)).size).toBe(s.length);
    expect(suggestions(dispute(), [round({ kind: "furnisher_direct", result: "verified", noticesProduced: true, docsProduced: true })], TODAY)).toEqual([]);
  });
  it("cross-checks the 1099-C", () => {
    const d = dispute({ playbook: "charge_off", form1099: "1099-C", form1099Date: "2023-01-10", form1099Amount: 700, reportedBalance: 713, dofd: "2023-06-01" });
    const r = crossCheck1099(d);
    expect(r.suggestions.map((x) => x.key)).toEqual(["1099-dofd", "1099-balance"]);
    expect(r.notes.join(" ")).toMatch(/2030-06-01.*2030-11-28/);
    expect(crossCheck1099(dispute({ playbook: "charge_off" })).notes.join(" ")).toMatch(/No 1099-C[\s\S]*does not by itself make/);
    const c = crossCheck1099(dispute({ playbook: "charge_off", form1099: "1099-C", form1099Date: "2025-01-10", reportedBalance: 500 }));
    expect(c.suggestions.map((s) => s.basis).join(" ")).not.toMatch(/cancelled by/i); // a 1099-C may not discharge the debt
    expect(c.notes.join(" ")).not.toMatch(/1099-C cancelled/);
    expect(c.suggestions.find((s) => s.key === "1099-balance")!.basis).toMatch(/after issuing a 1099-C[\s\S]*\[VERIFY\]/);
    expect(suggestions(dispute({ playbook: "charge_off" }), [round({ kind: "furnisher_direct", result: "verified", noticesProduced: true, docsProduced: true })], TODAY).map((x) => x.statute)).toEqual(["15 U.S.C. § 1681s-2(a)(1)(A)"]);
  });
});

describe("letters and next step", () => {
  const c = { name: "Jordan L Rivers", address: "1 Main St, Tampa, FL 33601", ssnLast4: "2468" };
  it("labels § 1681s-2(a) suggestions as evidence only and skips (a)(7) for collectors", () => {
    const r = round({ kind: "furnisher_direct", result: "verified", noticesProduced: false, docsProduced: true });
    const lp = suggestions(dispute(), [r], TODAY);
    const a7 = lp.find((x) => x.statute.includes("(a)(7)"))!;
    expect(a7.basis).toMatch(/^Evidence only — no private claim/);
    expect(suggestions(dispute({ playbook: "collection" }), [r], TODAY).some((x) => x.statute.includes("(a)(7)"))).toBe(false);
  });
  it("drafts the bureau packet, the playbook demand and the escalation", () => {
    const rs = bureaus({ mailedDate: "2026-11-02", deliveredDate: "2026-11-05", result: "verified", resultDate: "2026-11-30", trackingNumber: "9589071052700000000001" });
    const b = letterFor(dispute(), rs[0], rs, c, ["Exhibit A — Experian report"], "2026-12-01");
    expect(b).toMatch(/P\.O\. Box 4500[\s\S]*Payment History Profile \(18\): reported as "30 in Mar 2024"[\s\S]*Exhibit A — Experian report[\s\S]*9589071052700000000001/);
    const f = round({ kind: "furnisher_direct" });
    const fl = letterFor(dispute({ playbook: "collection" }), f, [...rs, f], c, [], "2026-12-01");
    expect(fl).toMatch(/Experian: disputed 2026-11-02; result: Verified/);
    expect(fl).toMatch(/K1 original-creditor segment/);
    expect(fl).not.toMatch(/Novak|1681s-2\(a\)\(7\)/); // (a)(7) is a creditor's duty, not a collector's
    expect(fl).toMatch(/original-creditor record you took it from/);
    expect(letterFor(dispute(), f, [...rs, f], c, [], "2026-12-01")).not.toMatch(/Novak/); // staff letter does not establish (a)(7) duties
    const oc = letterFor(dispute(), f, [...rs, f], c, [], "2026-12-01");
    for (const cite of ["(A)(i)", "(B)(i)", "(B)(ii)", "(C)(i)", "(C)(ii)", "§ 6809", "§ 1637(a)", "Appendix B", "§ 1681s-2(b)(1)(E)"]) expect(oc).toContain(cite);
    expect(oc).toMatch(/cannot be verified[\s\S]*\(i\) modified, \(ii\) deleted, or \(iii\) permanently blocked/);
    expect(oc).not.toContain("[CITE-CHECK");
    expect(fl).not.toMatch(/permanently blocked/);
    expect(b).toMatch(/NOTICE OF NEGATIVE INFORMATION[\s\S]*§ 1637\(a\)[\s\S]*§ 1681i\(a\)\(5\)\(A\)/);
    expect(letterFor(dispute({ playbook: "collection" }), rs[0], rs, c, [], "2026-12-01")).not.toMatch(/1681s-2\(a\)\(7\)/);
    expect(fl).toMatch(/\[CERTIFIED NUMBER\]/);
    const e = round({ kind: "escalation" });
    expect(letterFor(dispute(), e, [...rs, { ...f, mailedDate: "2026-12-02", result: "verified" }, e], c, [], "2026-12-20")).toMatch(/without the § 1681s-2\(a\)\(7\) notices/);
  });
  it("treats \"verified as accurate\" without the 30-day (a)(7) notice as no reasonable investigation", () => {
    const verified = round({ kind: "furnisher_direct", mailedDate: "2026-11-01", deliveredDate: "2026-11-04", result: "verified", resultDate: "2026-11-25", docsProduced: true });
    const s2b = suggestions(dispute(), [verified], TODAY).find((x) => x.key.endsWith("-s2b-a7"))!;
    expect(s2b.statute).toBe("15 U.S.C. § 1681s-2(b)");
    expect(s2b.basis).toMatch(/verified as accurate without producing the § 1681s-2\(a\)\(7\) notice[\s\S]*within 30 days[\s\S]*did not conduct a reasonable investigation\.$/);
    expect(s2b.basis).not.toContain("[CITE-CHECK");
    expect(suggestions(dispute(), [{ ...verified, noticesProduced: true }], TODAY).some((x) => x.key.endsWith("-s2b-a7"))).toBe(false);
    expect(suggestions(dispute({ playbook: "collection" }), [verified], TODAY).some((x) => x.key.endsWith("-s2b-a7"))).toBe(false);
    const e = round({ kind: "escalation" });
    const letter = letterFor(dispute(), e, [verified, e], c, [], "2026-12-20");
    expect(letter).toMatch(/verified as accurate, but you did not produce the notice[\s\S]*no later than 30 days after[\s\S]*not a reasonable investigation under § 1681s-2\(b\)\.\n/);
    expect(letter).not.toContain("[CITE-CHECK");
    expect(letterFor(dispute(), e, [{ ...verified, noticesProduced: true }, e], c, [], "2026-12-20")).not.toMatch(/did not produce the notice/);
    expect(letterFor(dispute({ playbook: "collection" }), e, [verified, e], c, [], "2026-12-20")).not.toMatch(/did not produce the notice/);
  });
  it("walks the Doctrine 1 order", () => {
    expect(nextStep(dispute({ items: [] }), bureaus(), TODAY)).toMatch(/at least one/);
    expect(nextStep(dispute(), bureaus({ approved: false }), TODAY)).toMatch(/approve the Experian packet/);
    const done = bureaus({ mailedDate: "2026-11-02", deliveredDate: "2026-11-05", result: "verified", resultDate: "2026-11-30" });
    expect(nextStep(dispute(), done, TODAY)).toMatch(/Start the furnisher direct dispute/);
    expect(nextStep(dispute(), [...done, round({ kind: "furnisher_direct", mailedDate: "2026-12-01", deliveredDate: "2026-12-03" })], TODAY)).toMatch(/until 2027-01-02/);
    expect(nextStep(dispute(), [...done, round({ kind: "furnisher_direct", mailedDate: "2026-11-01", deliveredDate: "2026-11-03", result: "verified" })], TODAY)).toMatch(/escalation letter/);
    expect(nextStep(dispute(), bureaus({ mailedDate: "2026-11-02", result: "deleted" }), TODAY)).toMatch(/corrected or deleted/);
  });
});

describe("CFPB complaint drafts", () => {
  const c = { name: "Jordan Rivers", address: "1 Main St, Tampa, FL 33601" };
  it("drafts nothing until a letter fails", () => {
    expect(cfpbComplaints(dispute(), bureaus({ mailedDate: "2026-11-02", deliveredDate: "2026-11-05", result: "deleted" }), c, [], "2026-12-01")).toEqual([]);
  });

  it("presses the missing (a)(7) notice against the creditor and each bureau that verified", () => {
    const rs = [...bureaus({ mailedDate: "2026-11-02", deliveredDate: "2026-11-05", result: "verified", resultDate: "2026-11-30" }),
      round({ kind: "furnisher_direct", mailedDate: "2026-12-02", deliveredDate: "2026-12-04", result: "verified", resultDate: "2026-12-20" })];
    const out = cfpbComplaints(dispute(), rs, c, ["Exhibit A — Experian report"], "2026-12-21");
    expect(out.map((x) => x.company)).toEqual([dispute().furnisher, "Experian", "Equifax", "TransUnion"]);
    const f = out[0].text;
    for (const cite of ["§ 1681s-2(a)(7)", "(B)(i)", "(B)(ii)", "§ 1637(a)", "Appendix B", "§ 1681s-2(b)(1)(E)", "§ 1681s-2(c)–(d)", "[VERIFY", "Exhibit A — Experian report"]) expect(f).toContain(cite);
    expect(f).toMatch(/did not produce it/);
    expect(out.map((x) => x.text).join()).not.toContain("[CITE-CHECK");
    expect(f).toMatch(/Furnisher direct dispute mailed 2026-12-02 \(delivered 2026-12-04\) by certified mail: verified as accurate/);
    expect(out[1].text).toMatch(/§ 1681s-2\(a\)\(7\)[\s\S]*§ 1681i\(a\)\(5\)\(A\)/);
  });

  it("counts silence past the deadline, and leaves (a)(7) out for a collector", () => {
    const rs = [round({ kind: "furnisher_direct", mailedDate: "2026-11-01", deliveredDate: "2026-11-03" })];
    const out = cfpbComplaints(dispute({ playbook: "collection" }), rs, c, [], "2026-12-20");
    expect(out).toHaveLength(1);
    expect(out[0].text).toMatch(/no response by the deadline/);
    expect(out[0].text).not.toMatch(/1681s-2\(a\)\(7\)/);
  });
});

