import { describe, expect, it } from "vitest";
import {
  attachmentProblems, bankEntryLine, coverage, entryText, forumFromIntake, missingParts, pickQuote, precedentBlock, retrieve, warnings, weight, type Entry,
} from "@contracts/caselaw";

const base: Entry = {
  id: 1, caseName: "Alpha v. Bank", citation: "100 F.4th 1", court: "11th Cir.", year: 2022, judge: "Doe, J.", posture: "appeal", level: "circuit", circuit: "11",
  state: null, holding: "A furnisher must review the documents it holds.", statutes: ["fcra_s2b"], elements: ["Furnisher failed to reasonably investigate, report or correct"],
  issue: "Verification without document review", side: "consumer", winningFacts: "Verified in 3 days", losingFacts: "", damages: "Actual and statutory",
  quotes: [{ text: "A cursory check is not enough.", pinpoint: "5", topic: "reasonable_reinvestigation" }], reviewed: true, supersedesId: null, supersededById: null,
};
const e = (over: Partial<Entry>): Entry => ({ ...base, ...over });
const FED = { state: "FL", forum: "federal" as const };
const STATE = { state: "FL", forum: "state" as const };

describe("ingestion checks", () => {
  it("lists missing parts and pinpoints", () => {
    const m = missingParts(e({ caseName: "", holding: "", quotes: [{ text: "x", pinpoint: "", topic: null }], level: "state_high", state: "" }));
    expect(m).toEqual(expect.arrayContaining(["1. Case name", "2. Holding", "6. Quote 1: pinpoint page", "1. State"]));
    expect(missingParts(base)).toEqual([]);
  });
  it("warns on multi-sentence holdings and missing judges", () => {
    expect(warnings(e({ holding: "One. Two.", judge: null })).join(" ")).toMatch(/one sentence[\s\S]*No judge/);
  });
});

describe("weight (Doctrine 12)", () => {
  it("binds in the controlling circuit only, and only in federal court", () => {
    expect(weight(base, FED).binding).toBe(true);
    const st = weight(base, STATE);
    expect(st.binding).toBe(false);
    expect(st.note).toMatch(/not bound by federal circuit decisions/);
    const unset = weight(base, "FL");
    expect(unset.binding).toBe(false);
    expect(unset.label).toBe("Binding in federal court only");
    expect(unset.note).toMatch(/Intake → Forum/);
    const arb = weight(base, { state: "FL", forum: "arbitration" });
    expect(arb.binding).toBe(false);
    expect(arb.note).toMatch(/arbitrat/);
    const ca = weight(base, "CA");
    expect(ca.binding).toBe(false);
    expect(ca.outside).toBe(true);
    expect(ca.note).toMatch(/9th/);
  });
  it("treats district courts as persuasive and the Supreme Court as binding", () => {
    expect(weight(e({ level: "district" }), "FL").binding).toBe(false);
    expect(weight(e({ level: "supreme", circuit: null }), "CA").binding).toBe(true);
    expect(weight(e({ level: "supreme", circuit: null }), { state: "FL", forum: "arbitration" }).label).toBe("Governing law (arbitration)");
  });
  it("binds state appellate decisions in their own state", () => {
    expect(weight(e({ level: "state_appellate", circuit: null, state: "fl" }), STATE).binding).toBe(true);
    expect(weight(e({ level: "state_appellate", circuit: null, state: "fl" }), FED).binding).toBe(false); // evidence of state law, not binding
    expect(weight(e({ level: "state_high", circuit: null, state: "FL" }), FED).label).toBe("Binding on state-law questions");
    expect(weight(e({ level: "state_appellate", circuit: null, state: "fl" }), "FL").label).toBe("Binding in state court only");
    expect(weight(e({ level: "state_appellate", circuit: null, state: "GA" }), "FL").outside).toBe(true);
  });
  it("asks for the case state when unknown", () => {
    expect(weight(base, null).note).toMatch(/Intake/);
  });
});

describe("retrieval", () => {
  const bank = [
    base,
    e({ id: 2, level: "district", circuit: "11", year: 2024 }),
    e({ id: 3, level: "circuit", circuit: "9", year: 2023 }),
    e({ id: 4, side: "defense", level: "district", circuit: "5" }),
    e({ id: 5, reviewed: false, level: "supreme", circuit: null }),
    e({ id: 6, supersededById: 7, level: "supreme", circuit: null }),
  ];
  it("returns strongest binding, persuasive and defense, skipping unreviewed and superseded", () => {
    const r = retrieve(bank, { statute: "fcra_s2b", topic: "reasonable_reinvestigation" }, FED);
    expect(r.binding?.id).toBe(1);
    expect(r.persuasive?.id).toBe(3);
    expect(r.defense?.id).toBe(4);
    expect(r.gaps).toEqual([]);
  });
  it("reports gaps", () => {
    const r = retrieve(bank, { statute: "fdcpa" }, "");
    expect(r.binding).toBeNull();
    expect(r.gaps.join(" ")).toMatch(/defense-side[\s\S]*Intake/);
  });
  it("finds no binding circuit case in state court, and asks for the court system when unset", () => {
    expect(retrieve(bank, { statute: "fcra_s2b" }, STATE).binding).toBeNull();
    expect(retrieve(bank, { statute: "fcra_s2b" }, "FL").gaps.join(" ")).toMatch(/court system/);
  });
  it("maps the Intake forum answer", () => {
    expect([forumFromIntake("state_court"), forumFromIntake("federal_court"), forumFromIntake("aaa"), forumFromIntake("court"), forumFromIntake(undefined)]).toEqual(["state", "federal", "arbitration", null, null]);
  });
});

describe("output", () => {
  it("writes the bank line and full dissection", () => {
    expect(bankEntryLine(base, FED)).toBe(
      "Verification without document review | FCRA § 1681s-2(b) | 11th Cir. 2022 | A furnisher must review the documents it holds. | \"A cursory check is not enough.\" at 5 | Furnisher failed to reasonably investigate, report or correct | Binding",
    );
    expect(bankEntryLine(base, "CA")).toMatch(/Persuasive — OUTSIDE/);
    expect(entryText(e({ reviewed: false }), FED)).toMatch(/NOT YET REVIEWED[\s\S]*8\. BANK ENTRY/);
  });
  it("writes the PRECEDENT ATTACHED block", () => {
    const b = precedentBlock(base, pickQuote(base, "reasonable_reinvestigation")!, FED, { exhibitLabel: "Exhibit D", fileName: "acdv.pdf" }, "Bureau verified in 3 days");
    expect(b).toBe([
      "PRECEDENT ATTACHED: Alpha v. Bank, 11th Cir. 2022, at 5 — \"A cursory check is not enough.\"",
      "WEIGHT: binding in federal court — controlling circuit? Y",
      "USE HERE BECAUSE: Bureau verified in 3 days — Exhibit D (acdv.pdf)",
    ].join("\n"));
  });
  it("blocks unmatched citations (check 4b)", () => {
    expect(attachmentProblems(e({ reviewed: false }), { text: "x", pinpoint: "", topic: null }, false, "")).toHaveLength(4);
    expect(attachmentProblems(base, base.quotes[0], true, "why")).toEqual([]);
  });
  it("counts coverage of the seeded pattern banks", () => {
    const c = coverage([base]);
    expect(c.find((b) => b.statute === "fcra_s2b")?.count).toBe(1);
    expect(c.find((b) => b.statute === "fcba")?.count).toBe(0);
  });
});
