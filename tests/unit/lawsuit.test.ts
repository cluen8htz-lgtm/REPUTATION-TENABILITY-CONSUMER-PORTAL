import { describe, expect, it } from "vitest";
import { answerEstimate, breakdownScript, isDebtBuyer, promoScript, sceneSeconds, VIDEO_DISCLAIMER } from "@contracts/lawsuit";

const facts = { plaintiff: "LVNV Funding LLC", defendant: "Jane Doe", court: "County Court, Example County", state: "FL", caseNumber: "2026-CC-000123", filedOn: "2026-10-01", servedOn: "2026-10-09", originalCreditor: "Example Card Bank", accountType: "credit card", chargeOffDate: "2024-03-31", lastPaymentDate: "2023-11-15", allegedBalance: 2451, courtLevel: "county" };

describe("debt buyers", () => {
  it("recognizes the big three and leaves banks alone", () => {
    for (const p of ["LVNV Funding, LLC", "Midland Credit Management, Inc.", "Midland Funding LLC", "Portfolio Recovery Associates, LLC", "Cavalry SPV I, LLC"]) expect(isDebtBuyer(p)).toBe(true);
    expect(isDebtBuyer("Example Bank, N.A.")).toBe(false);
  });
});

describe("answer estimate", () => {
  it("Florida county court: 20 days, a weekend rolls to Monday", () => {
    expect(answerEstimate({ state: "FL", servedOn: "2026-10-09", courtLevel: "county" }).date).toBe("2026-10-29");
    // 2026-10-10 + 20 = Fri 2026-10-30; 2026-10-11 + 20 = Sat 2026-10-31 → Mon 2026-11-02
    expect(answerEstimate({ state: "FL", servedOn: "2026-10-11", courtLevel: "county" }).date).toBe("2026-11-02");
  });
  it("Florida small claims has no answer date: the pretrial conference governs", () => {
    const e = answerEstimate({ state: "FL", servedOn: "2026-10-09", courtLevel: "small_claims" });
    expect(e.date).toBeNull();
    expect(e.rule).toMatch(/pretrial conference/);
  });
  it("California: 30 days", () => {
    expect(answerEstimate({ state: "CA", servedOn: "2026-10-01", courtLevel: "superior" }).date).toBe("2026-11-02"); // Sat 10-31 → Mon
  });
  it("Texas: justice court 14 days; county court the Monday next after 20 days", () => {
    expect(answerEstimate({ state: "TX", servedOn: "2026-10-01", courtLevel: "justice" }).date).toBe("2026-10-15");
    expect(answerEstimate({ state: "TX", servedOn: "2026-10-01", courtLevel: "county" }).date).toBe("2026-10-26"); // day 20 = Wed 10-21
    expect(answerEstimate({ state: "TX", servedOn: "2026-10-05", courtLevel: "district" }).date).toBe("2026-10-26"); // day 20 = Sun 10-25
    expect(answerEstimate({ state: "TX", servedOn: "2026-10-06", courtLevel: "district" }).date).toBe("2026-11-02"); // day 20 is a Monday: the NEXT Monday
  });
  it("every estimate is marked for verification and no service date means no date", () => {
    for (const state of ["FL", "CA", "TX", "NY"]) {
      const e = answerEstimate({ state, servedOn: null, courtLevel: null });
      expect(e.date).toBeNull();
      expect(e.cite).toMatch(/\[VERIFY\]/);
      expect(e.note).toMatch(/Estimate only/);
    }
  });
});

describe("breakdown video script", () => {
  const scenes = breakdownScript(facts, "Jane");
  const spoken = scenes.map((s) => s.narration).join(" ");
  it("has the eight scenes in order and greets the client by first name", () => {
    expect(scenes.map((s) => s.key)).toEqual(["welcome", "case", "claim", "deadline", "options", "counterclaim", "help", "next"]);
    expect(scenes[0].narration.startsWith("Jane, ")).toBe(true);
  });
  it("states the facts from the papers", () => {
    expect(spoken).toContain("$2,451.00");
    expect(spoken).toContain("Example Card Bank");
    expect(spoken).toContain("debt buyer");
    expect(spoken).toContain("October 29, 2026");
  });
  it("is not legal advice: disclaimer twice, no promise to file, no claim asserted", () => {
    expect(spoken.split(VIDEO_DISCLAIMER).length - 1).toBe(2);
    expect(spoken).toMatch(/we do not represent you in court and we do not file papers for you/i);
    expect(spoken.replace("Whether you have a claim", "")).not.toMatch(/we (will|can) file|we(.ll| will) represent|you have a (claim|defense|case)\b/i);
    expect(spoken).toMatch(/Whether you have a claim is a legal question for an attorney/);
  });
  it("keeps citations for staff only, off the client's narration", () => {
    expect(spoken).not.toMatch(/U\.S\.C\.|Fla\. Stat|\[CITE-CHECK\]|\[VERIFY\]/);
    expect(scenes.flatMap((s) => s.staffCites ?? []).join(" ")).toMatch(/1692k/);
  });
  it("says plainly when a fact is missing instead of guessing", () => {
    const thin = breakdownScript({ plaintiff: "Example Bank", defendant: "Jane Doe", state: "FL" });
    expect(thin[2].lines.join(" ")).toContain("not stated on the papers we have");
    expect(thin[1].narration).toMatch(/send us the summons or the proof of service/);
    expect(thin.every((s) => sceneSeconds(s) >= 6)).toBe(true);
  });
});

describe("opening hook", () => {
  it("leads with the plaintiff, the amount and the estimated date", () => {
    const [w] = breakdownScript({ plaintiff: "Midland Funding LLC", defendant: "Jane Doe", state: "FL", servedOn: "2026-10-09", allegedBalance: 980, courtLevel: "county" });
    expect(w.heading).toBe("Sued by Midland Funding LLC? Here is what it means.");
    expect(w.lines.slice(0, 2)).toEqual(["$980.00 claimed", "Respond by about October 29, 2026 (estimate)"]);
  });
});

describe("promotional call to action", () => {
  it("ends the personal video with the button, the phone number and the deadline", () => {
    const last = breakdownScript(facts, "Jane").at(-1)!;
    expect(last.heading).toBe("Let's get started");
    expect(last.lines.join(" ")).toMatch(/Yes, help me with my lawsuit.*305-610-5923.*October 29, 2026/);
    expect(last.narration).toContain("3 0 5, 6 1 0, 5 9 2 3"); // read digit by digit
  });
  it("the general promo video sells the service without promising results or offering to file", () => {
    const scenes = promoScript("Jane");
    const spoken = scenes.map((s) => s.narration).join(" ");
    expect(scenes[0].narration.startsWith("Jane, ")).toBe(true);
    expect(spoken).toContain(VIDEO_DISCLAIMER);
    expect(spoken).toMatch(/we do not represent you in court and we do not file papers for you/i);
    expect(spoken).not.toMatch(/guarantee|we (will|can) (win|file|beat|dismiss)|credit score|points/i);
    expect(scenes.at(-1)!.lines.join(" ")).toContain("305-610-5923");
  });
});
