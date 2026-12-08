import { describe, expect, it } from "vitest";
import { addressLines, bureauIds, ID_REQUIRES_PROOF, readyToMail,
  audit, bureauLetters, defectTable, dofdSchedule, dofdScheduleText, escalation, fieldVerdicts, isNegative, monthIndex, noticeDemandLetters, parsePaymentHistory,
  qualityChecks, runFlags, statusCode, type Identity, type Tradeline,
} from "../../contracts/metro2";

const base = (t: Partial<Tradeline> & Pick<Tradeline, "id" | "bureau" | "furnisher" | "accountRoot">): Tradeline => ({ role: "original_creditor", ...t });

// Modeled on the SOP's worked example (fictional identifiers).
const dadeExp = base({ id: 1, bureau: "experian", furnisher: "Dade County FCU", accountRoot: "0815", accountStatus: "30 days past due", paymentHistory: "2024-01:OK, 2024-02:OK, 2024-03:30, 2024-04:30", dofd: "2024-02-05", currentBalance: 800, excerpt: "30 days past due Mar 2024" , ecoa: "1" });
const dadeEfx = base({ id: 2, bureau: "equifax", furnisher: "Dade County FCU", accountRoot: "0815", accountStatus: "150 days past due", paymentHistory: "2024-01:150, 2024-02:OK", dofd: "2024-02-05", currentBalance: 800, ecoa: "1" });
const creditOne = base({ id: 3, bureau: "experian", furnisher: "Credit One Bank", accountRoot: "4796", accountStatus: "Pays as agreed", paymentHistory: "2023-06:OK, 2023-07:OK, 2023-08:OK", currentBalance: 0, ecoa: "3 Authorized user" });
const lvnv = base({ id: 4, bureau: "experian", furnisher: "LVNV Funding", accountRoot: "4796", role: "debt_buyer", originalCreditor: "CREDIT ONE AMERICAN EXPRESS", accountStatus: "Collection", dofd: "2023-10-18", currentBalance: 713, balanceSince: "2024-06-01", dateReported: "2026-10-01", ecoa: "1 Individual", lastPayment: "2025-01-10" });
const jefferson = base({ id: 5, bureau: "experian", furnisher: "Jefferson Capital", accountRoot: "2112", role: "debt_buyer", accountStatus: "Closed", dofd: "2023-10-21", onRecordUntil: "2030-12", currentBalance: 2112, pastDue: 2112, dateOpened: "2025-12-12", firstReported: "2026-07" });
const capOne = base({ id: 6, bureau: "equifax", furnisher: "Capital One", accountRoot: "8922", accountStatus: "Pays As Agreed", paymentHistory: "2020-04:60, 2020-05:90, 2020-06:120, 2020-07:150", currentBalance: 0, dateClosed: "2021-04-30", lastPayment: "2021-06-01" });

describe("parsing", () => {
  it("reads dates in report formats", () => {
    expect(monthIndex("2024-02-05")).toBe(2024 * 12 + 1);
    expect(monthIndex("02/2024")).toBe(2024 * 12 + 1);
    expect(monthIndex("02/05/2024")).toBe(2024 * 12 + 1);
    expect(monthIndex("02/24")).toBe(2024 * 12 + 1);
    expect(monthIndex("soon")).toBeNull();
  });

  it("parses the payment grid and status wording", () => {
    const g = parsePaymentHistory("2024-03:30, 01/2024 150; 2024-04:CO, 2024-05:ZZ");
    expect(g.map((e) => [e.raw, e.code, e.level])).toEqual([["150", "5", 5], ["30", "1", 1], ["CO", "L", 7], ["ZZ", null, null]]);
    expect(statusCode("Pays As Agreed")).toBe("11");
    expect(statusCode("Collection")).toBe("93");
    expect(statusCode("Paid collection")).toBe("62");
    expect(statusCode("Charged off")).toBe("97");
    expect(statusCode("97")).toBe("97");
    expect(isNegative(creditOne)).toBe(false);
    expect(isNegative(lvnv)).toBe(true);
  });
});

describe("field verdicts (Phase 4)", () => {
  const verdict = (t: Tradeline, field: string) => fieldVerdicts(t).find((v) => v.field === field);

  it("flags a rating dated before the DOFD as IMPOSSIBLE", () => {
    expect(verdict(dadeEfx, "F25 DOFD")!.verdict).toBe("IMPOSSIBLE");
  });

  it("flags a rating that jumps more than one step a month", () => {
    const t = base({ id: 9, bureau: "experian", furnisher: "X", accountRoot: "1", paymentHistory: "2024-01:30, 2024-02:150" });
    expect(verdict(t, "F18 Payment History")!.verdict).toBe("IMPOSSIBLE");
  });

  it("flags 'pays as agreed' with late marks, and a payment after closing", () => {
    expect(verdict(capOne, "F17A vs F18")!.verdict).toBe("DEFECT");
    expect(verdict(capOne, "F26/F27 Closed / Last Payment")!.verdict).toBe("DEFECT");
  });

  it("checks collection status, K1, cadence and purge date for a debt buyer", () => {
    expect(verdict(jefferson, "F17A Account Status")!.verdict).toBe("DEFECT");
    expect(verdict(jefferson, "K1 Original Creditor")!.verdict).toBe("MISSING");
    expect(verdict(jefferson, "Cadence")!.verdict).toBe("DEFECT");
    // DOFD 2023-10-21 + 180 days + 7 years = 2031-04: "on record until 2030-12" is inside the statutory limit.
    expect(verdict(jefferson, "Purge date")).toBeUndefined();
    const late = verdict({ ...jefferson, onRecordUntil: "2031-06" }, "Purge date")!;
    expect(late.verdict).toBe("DEFECT");
    expect(late.note).toContain("180 days + 7 years = 2031-04");
    expect(verdict(lvnv, "K1 Original Creditor")!.verdict).toBe("DEFECT");
    expect(verdict(lvnv, "F21 Current Balance")!.verdict).toBe("DEFECT");
  });

  it("marks a negative tradeline without a quoted excerpt [REQUIRES PROOF]", () => {
    expect(verdict(dadeEfx, "Quoted excerpt")!.note).toMatch(/REQUIRES PROOF/);
    expect(verdict(dadeExp, "Quoted excerpt")).toBeUndefined();
  });

  it("passes a clean current account", () => {
    expect(fieldVerdicts(creditOne).every((v) => v.verdict === "COMPLIANT")).toBe(true);
  });
});

describe("12-flag matrix (Phase 3)", () => {
  const ids: Identity[] = [
    { bureau: "consumer", names: "Jordan L Rivers", ssnLast4: "2468" },
    { bureau: "experian", names: "Jordan L Rivers; JORDAM L RIVRES", ssnLast4: "1357", addresses: "TAMPATAMPA FL 33601" },
    { bureau: "equifax", names: "Jordan L Rivers", ssnLast4: "2468" },
  ];
  const flags = runFlags([dadeExp, dadeEfx, creditOne, lvnv, jefferson, capOne], ids);
  const has = (n: number, item?: RegExp) => flags.some((f) => f.flag === n && (!item || item.test(f.item)));

  it("finds the case-study defects", () => {
    expect(has(1, /Dade/)).toBe(true); // different F18 between bureaus
    expect(has(3)).toBe(false); // one bureau only: retired, not a defect
    expect(has(4, /LVNV/)).toBe(true); // frozen balance
    expect(has(5, /Dade/)).toBe(true); // rating before DOFD
    expect(has(5, /Capital One/)).toBe(true); // pays as agreed with lates
    expect(has(5, /LVNV/)).toBe(true); // buyer DOFD on a never-late OC account
    expect(has(6, /LVNV/)).toBe(true); // OC $0 vs buyer balance
    expect(has(7, /LVNV/)).toBe(true); // ECOA 1 on an authorized-user debt
    expect(has(8, /LVNV/)).toBe(true); // merged K1 name
    expect(has(9, /Capital One/)).toBe(true); // payment after closing
    expect(has(9, /LVNV/)).toBe(true); // payment while balance frozen
    expect(has(10, /Jefferson/)).toBe(false); // 2030-12 is inside DOFD + 180 days + 7 years (2031-04)
    expect(has(12, /Experian/)).toBe(true); // identifiers
  });

  it("quotes the transcribed values in each finding", () => {
    const f = flags.find((x) => x.flag === 7)!;
    expect(f.defect).toContain('"3 Authorized user"');
    expect(f.defect).toContain('"1 Individual"');
    const id = flags.find((x) => x.flag === 12)!;
    expect(id.defect).toContain('SSN last 4 "1357"');
    expect(id.defect).toContain('"JORDAM L RIVRES"');
    expect(id.defect).toContain('"TAMPATAMPA FL 33601"');
  });

  it("flags stale dispute codes 45+ days after the dispute", () => {
    const t = base({ id: 20, bureau: "equifax", furnisher: "LVNV Funding", accountRoot: "9363", role: "debt_buyer", originalCreditor: "Credit One Bank", accountStatus: "93", ccc: "XB", disputeDate: "2026-06-01", dateReported: "2026-10-01" });
    expect(runFlags([t]).some((f) => f.flag === 11)).toBe(true);
    expect(runFlags([{ ...t, ccc: "XH" }]).some((f) => f.flag === 11)).toBe(false);
  });
});

describe("SOP § 5C.5: three-line name and address blocks", () => {
  it("splits street and city from the report's line breaks, a comma, or one run-on line", () => {
    expect(addressLines("PO BOX 9786 CEDAR RAPIDS IA 52409")).toEqual(["PO BOX 9786", "CEDAR RAPIDS IA 52409"]);
    expect(addressLines("20 NW 1st Ave, Miami, FL 33101-0001")).toEqual(["20 NW 1ST AVE", "MIAMI FL 33101-0001"]);
    expect(addressLines("20 NW 1ST AVE MIAMI FL 33101-0001")).toEqual(["20 NW 1ST AVE", "MIAMI FL 33101-0001"]);
    expect(addressLines("123 Main St Apt 4 Port St Lucie FL 34952")).toEqual(["123 MAIN ST APT 4", "PORT ST LUCIE FL 34952"]);
    expect(addressLines("P.O. Box 1\nExample City, ST 00000")).toEqual(["PO BOX 1", "EXAMPLE CITY ST 00000"]);
    expect(addressLines("1 Elm Rd SW West Palm Beach FL 33401")).toEqual(["1 ELM RD SW", "WEST PALM BEACH FL 33401"]);
    expect(addressLines("20 NW 1ST AVE MIAMI, FL 33101-0001")).toEqual(["20 NW 1ST AVE", "MIAMI FL 33101-0001"]); // comma before the state only
    expect(addressLines("Bayview Tower, Miami, FL 33101")).toEqual(["BAYVIEW TOWER", "MIAMI FL 33101"]); // no suffix: the comma decides
  });
  it("prints the furnisher block as NAME / STREET / CITY STATE ZIP, and marks a letter without it not ready", () => {
    const x = base({ id: 9, bureau: "experian", furnisher: "Example Motor Credit", accountRoot: "1234", accountStatus: "Charge-off", furnisherAddress: "PO Box 1, Cedar Rapids, IA 52409" });
    const ok = noticeDemandLetters([x], [], { name: "Jordan Rivers", address: "1 Main St, Tampa, FL 33601" }, "2026-12-07")[0].text;
    expect(ok).toContain("JORDAN RIVERS\n1 MAIN ST\nTAMPA FL 33601\n");
    expect(ok).toContain("EXAMPLE MOTOR CREDIT\nPO BOX 1\nCEDAR RAPIDS IA 52409\n");
    const missing = noticeDemandLetters([{ ...x, furnisherAddress: null }], [], { name: "Jordan Rivers", address: "1 Main St, Tampa, FL 33601" }, "2026-12-07")[0].text;
    expect(missing).toContain("[REQUIRES PROOF — copy the furnisher address");
    expect(readyToMail(missing)).toBe(false);
  });
});

describe("SOP § 5C: bureau identifiers and finalized letters", () => {
  const exp = base({ id: 1, bureau: "experian", furnisher: "Example Bank", accountRoot: "XXXX1111", accountStatus: "Charge-off", currentBalance: 500, reportNumber: "1111-2222-33", furnisherAddress: "PO Box 1\nExample City, ST 00000" });
  const efx = base({ id: 2, bureau: "equifax", furnisher: "Example Bank", accountRoot: "XXXX1111", accountStatus: "Charge-off", currentBalance: 450, reportNumber: "9999999999" });
  const tu = base({ id: 3, bureau: "transunion", furnisher: "Other Co", accountRoot: "2222", accountStatus: "Current" });
  const lines = [exp, efx, tu];
  it("collects one bureau identifier per bureau", () => {
    expect(bureauIds(lines)).toEqual({ experian: "1111-2222-33", equifax: "9999999999", transunion: null });
  });
  it("furnisher letter: report address, masked root, balances, Reported to line with each bureau ID", () => {
    const t = noticeDemandLetters(lines, runFlags(lines), { name: "A B" }, "2026-12-07")[0].text;
    expect(t).toContain("EXAMPLE BANK\nPO BOX 1\nEXAMPLE CITY ST 00000\n");
    expect(t).toContain("Account: ending 1111; reported balance: Experian $500; Equifax $450");
    expect(t).toContain("Reported to: Experian (Report ID # 1111-2222-33); Equifax (Confirmation # 9999999999).");
  });
  it("bureau letter carries its identifier, or REQUIRES PROOF when the report has none", () => {
    const tuNeg = { ...tu, accountStatus: "Collection", role: "debt_buyer" as const };
    const letters = bureauLetters([exp, efx, tuNeg], [], {}, "2026-12-07");
    expect(letters.find((l) => l.to === "Experian")!.text).toContain("Experian Report ID #: 1111-2222-33");
    expect(letters.find((l) => l.to === "Equifax")!.text).toContain("Equifax Confirmation #: 9999999999");
    expect(letters.find((l) => l.to === "TransUnion")!.text).toContain(`TransUnion File #: ${ID_REQUIRES_PROOF}`);
    for (const l of letters) expect(l.text).not.toMatch(/SSN|Not legal advice|\[Confirm|\[CERTIFIED/);
  });
});

describe("letters and checklists (Phases 5–8)", () => {
  const lines = [dadeExp, dadeEfx, lvnv];
  const findings = runFlags(lines);
  const consumer = { name: "Jordan Rivers", address: "1 Main St, Tampa, FL 33601", dob: "1980-05-06" };

  it("writes one furnisher dispute per furnisher per negative tradeline, with all four blocks", () => {
    const letters = noticeDemandLetters(lines, findings, consumer, "2026-12-05");
    expect(letters.map((l) => l.to)).toEqual(["Dade County FCU", "LVNV Funding"]);
    const t = letters[0].text;
    for (const block of ["BLOCK 1", "BLOCK 2", "BLOCK 3", "BLOCK 4"]) expect(t).toContain(block);
    expect(t).toContain("prior to, or no later than 30 days after, furnishing the negative information");
    expect(t).toContain("JORDAN RIVERS\n1 MAIN ST\nTAMPA FL 33601\nDate of birth: 1980-05-06\n");
    expect(t).not.toMatch(/SSN|XXX-XX/); // SOP § 5C.4.3
    expect(t).toContain('Experian: "30 days past due Mar 2024"');
    expect(t).toContain("Equifax: [REQUIRES PROOF");
    expect(t).toContain("Sent by USPS Certified Mail, Return Receipt Requested.");
    expect(t).not.toContain("Not legal advice"); // SOP § 5C.4.1
    expect(t).not.toMatch(/\[(CERTIFIED NUMBER|DATE MAILED|FURNISHER DISPUTE ADDRESS|Confirm the current|No field defect)/); // § 5C.4.2
    expect(t).not.toMatch(/Each monthly Metro 2 transmission/);
    expect(t).toMatch(/§§ 1681n and 1681o for any failure to investigate under § 1681s-2\(b\)/);
    const buyer = letters[1].text; // LVNV is a debt buyer: no (a)(7) demand
    expect(buyer).not.toMatch(/1681s-2\(a\)\(7\)\(B\)/);
    expect(buyer).toContain("BLOCK 1 — ORIGINAL CREDITOR AND DOFD");
  });

  it("writes one dispute letter per bureau with numbered items", () => {
    const letters = bureauLetters(lines, findings, {}, "2026-12-05");
    expect(letters.map((l) => l.to)).toEqual(["Experian", "Equifax"]);
    expect(letters[0].text).toContain("EXPERIAN\nPO BOX 4500\nALLEN TX 75013\n");
    expect(letters[0].text).toContain("1. Dade County FCU, account ending 0815");
    expect(letters[0].text).toContain("§ 1681i(a)(7)");
    expect(letters[0].text).toContain("[REQUIRES PROOF — client's full name]");
    expect(readyToMail(letters[0].text)).toBe(false);
  });

  it("computes the escalation dates and the QC checklist", () => {
    expect(escalation("2026-12-05").map((e) => e.date)).toEqual(["2026-12-05", "2027-01-04", "2027-01-05", "2027-01-19"]);
    const qc = qualityChecks(lines, []);
    expect(qc.find((x) => x.check.startsWith("Every negative"))!.ok).toBe(false);
    expect(qc.find((x) => x.check.startsWith("Reports from two"))!.ok).toBe(true);
  });

  it("assembles the whole audit and the defect table", () => {
    const a = audit(lines, [], consumer, "2026-12-05");
    expect(a.letters.length).toBe(4);
    expect(a.verdicts.length).toBe(3);
    expect(defectTable(a.findings)).toContain("EXECUTIVE DEFECT TABLE");
    expect(defectTable([])).toContain("(no defects found)");
  });

  it("demands proof of every § 1681s-2(a)(7) notice element from the creditor, and says an unproven item cannot be verified", () => {
    const a = audit(lines, [], consumer, "2026-12-05");
    const oc = a.letters.find((l) => l.kind === "notice_demand" && l.to === "Dade County FCU")!;
    for (const cite of ["(A)(i)", "(B)(i)", "(B)(ii)", "(C)(i)", "(C)(ii)", "§ 6809", "§ 1637(a)", "Appendix B", "written policies and procedures"]) expect(oc.text).toContain(cite);
    expect(oc.text).toMatch(/§ 1681s-2\(b\)\(1\)\(E\)[\s\S]*\(i\) modified, \(ii\) deleted, or \(iii\) permanently blocked/);
    const buyer = a.letters.find((l) => l.kind === "notice_demand" && l.to === "LVNV Funding")!;
    expect(buyer.text).not.toMatch(/§ 1637\(a\)|permanently blocked/);
    const exp = a.letters.find((l) => l.kind === "bureau_dispute" && l.to.includes("Experian"))!.text;
    for (const cite of ["§ 1681i(a)(5)(A)", "(A)(i)", "(B)(i)", "(B)(ii)", "(C)(ii)", "§ 1637(a)", "Appendix B"]) expect(exp).toContain(cite);
    expect(exp).not.toContain("[CITE-CHECK");
    expect(oc.text).not.toContain("[CITE-CHECK");
    expect(exp).toMatch(/NOTICE OF NEGATIVE INFORMATION[^\n]*Dade County FCU/);
    expect(exp).not.toMatch(/NOTICE OF NEGATIVE INFORMATION[^\n]*LVNV/); // a debt buyer owes no (a)(7) notice
  });

  it("keeps a left-out account in the findings but out of the furnisher letter, every bureau letter and the DOFD schedule", () => {
    const out = lines.map((t) => (t.furnisher === "Dade County FCU" ? { ...t, leftOut: true } : t));
    const a = audit(out, [], consumer, "2026-12-05");
    const dadeIds = out.filter((t) => t.leftOut).map((t) => t.id);
    expect(a.findings.some((f) => f.tradelineIds.some((id) => dadeIds.includes(id)))).toBe(true);
    for (const l of a.letters) {
      expect(l.tradelineIds.some((id) => dadeIds.includes(id))).toBe(false);
      expect(l.text).not.toContain("Dade County FCU");
    }
    expect(a.letters.some((l) => l.kind === "notice_demand" && l.to === "Dade County FCU")).toBe(false);
    expect(a.dofd.some((r) => dadeIds.includes(r.tradelineId))).toBe(false);
  });
});

describe("Pass 0: § 1681s-2(a)(5) DOFD / anti-re-aging (SOP-FCRA-001 v2.1)", () => {
  const row = (lines: Tradeline[], id: number) => dofdSchedule(lines).find((r) => r.tradelineId === id)!;

  it("derives the first late month from the grid and flags a later reported DOFD as RE-AGED", () => {
    const r = row([dadeEfx], 2);
    expect(r.firstLate).toBe("2024-01");
    expect(r.varianceMonths).toBe(1);
    expect(r.verdict).toBe("RE-AGED");
    const ok = row([dadeExp], 1); // first late 2024-03, DOFD 2024-02 (the missed payment before the first 30-day mark)
    expect(ok.varianceMonths).toBe(-1);
    expect(ok.verdict).toBe("COMPLIANT");
  });

  it("flags a collection DOFD after, or equal to, the month the collection was opened", () => {
    const after = base({ id: 30, bureau: "transunion", furnisher: "Midland Credit", accountRoot: "5521", role: "debt_buyer", originalCreditor: "Synchrony Bank", accountStatus: "Collection", dofd: "2025-03-01", dateOpened: "2024-11-15", currentBalance: 900 });
    expect(row([after], 30).verdict).toBe("IMPOSSIBLE");
    const proxy = { ...after, id: 31, dofd: "2024-11-15" }; // SOP § 5B: the same month does not predate the collection
    expect(row([proxy], 31).verdict).toBe("IMPOSSIBLE");
    expect(row([proxy], 31).reasons.some((x) => /open date appears to be used/.test(x.text))).toBe(true);
    const flags = runFlags([after, proxy]);
    expect(flags.filter((f) => f.flag === 0).map((f) => f.verdict)).toEqual(["IMPOSSIBLE", "IMPOSSIBLE"]);
  });

  it("flags DOFD drift between bureaus and from the original creditor to the buyer as a CONTINUITY BREAK", () => {
    const tu = { ...dadeExp, id: 32, bureau: "transunion" as const, dofd: "2024-06-01", paymentHistory: "2024-03:30" };
    expect(row([dadeExp, tu], 1).verdict).toBe("CONTINUITY BREAK");
    const oc = base({ id: 33, bureau: "experian", furnisher: "Synchrony Bank", accountRoot: "5521", accountStatus: "Charged off", paymentHistory: "2023-01:30, 2023-02:60, 2023-03:CO", dofd: "2023-01-01" });
    const buyer = base({ id: 34, bureau: "experian", furnisher: "Midland Credit", accountRoot: "5521", role: "debt_buyer", originalCreditor: "Synchrony Bank", accountStatus: "Collection", dofd: "2023-09-01", dateOpened: "2023-10-01" });
    expect(row([oc, buyer], 34).verdict).toBe("CONTINUITY BREAK");
    expect(row([oc, buyer], 34).reasons.some((x) => /must be the same/.test(x.text))).toBe(true);
  });

  it("measures the purge date from the first late month and reports it as a flag 0 defect", () => {
    const t = base({ id: 35, bureau: "equifax", furnisher: "Chase", accountRoot: "1010", accountStatus: "Charged off", paymentHistory: "2019-01:30, 2019-02:60, 2019-03:CO", dofd: "2021-01", onRecordUntil: "2028-06", currentBalance: 500 });
    const r = row([t], 35);
    expect(r.lawfulPurge).toBe("2026-06");
    expect(r.verdict).toBe("RE-AGED");
    expect(runFlags([t]).some((f) => f.flag === 0 && /2026-06/.test(f.defect))).toBe(true);
    expect(() => fieldVerdicts({ ...t, dofd: "01/2021" })).not.toThrow();
  });

  it("marks a DOFD on a never-late account IMPOSSIBLE and missing data REQUIRES PROOF", () => {
    const never = base({ id: 36, bureau: "experian", furnisher: "Bank", accountRoot: "7", accountStatus: "Paid, closed", paymentHistory: "2022-01:OK, 2022-02:OK", dofd: "2022-02-01", pastDue: 10 });
    expect(row([never], 36).verdict).toBe("IMPOSSIBLE");
    expect(row([jefferson], 5).verdict).toBe("REQUIRES PROOF"); // no grid transcribed
  });

  it("adds the DOFD schedule and § 1681s-2(a)(5) demands to every letter", () => {
    const lines = [dadeExp, dadeEfx, lvnv];
    const findings = runFlags(lines);
    const [dade, buyer] = noticeDemandLetters(lines, findings, {}, "2026-12-05");
    expect(dade.text).toContain("BLOCK 5 — DATE OF FIRST DELINQUENCY");
    expect(dade.text).toContain("Dade County FCU …0815 | Equifax | 2024-01 | 2024-02-05 | +1 mo");
    expect(buyer.text).toContain("not later than 90 days after furnishing the information");
    expect(buyer.text).toContain("§ 1681s-2(a)(5)(B)(i)");
    expect(buyer.text).toContain("Correct the date of first delinquency to the first late month");
    expect(buyer.text).not.toMatch(/Each monthly Metro 2 transmission/);
    expect(buyer.text).toContain("SPECIAL NOTE TO COLLECTION COMPANIES — NOTICE OF RE-AGING OF ACCOUNT");
    expect(buyer.text).toContain("a false certification under § 1681i(a)(7).\nEND OF SPECIAL NOTE\n");
    expect(buyer.text).not.toContain("[CITE-CHECK"); // staff note stays on the audit page (§ 5C.4.2)
    expect(dade.text).not.toContain("SPECIAL NOTE"); // original creditor: no collection-company note
    const efx = bureauLetters(lines, findings, {}, "2026-12-05").find((l) => l.to === "Equifax")!;
    expect(efx.text).toContain("EXHIBIT A — DOFD SCHEDULE");
    expect(efx.text).toContain("Date of first delinquency (Exhibit A): RE-AGED");
    expect(dofdScheduleText(dofdSchedule(lines))).toContain("DOFD SCHEDULE");
    expect(audit(lines, [], {}, "2026-12-05").dofd.length).toBe(3);
  });
});
