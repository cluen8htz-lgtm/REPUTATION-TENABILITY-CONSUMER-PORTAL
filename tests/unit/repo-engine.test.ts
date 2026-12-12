import { describe, expect, it } from "vitest";
import { EMPTY_REPO_FACTS, evaluateRepo, missingEvidence, redemptionWindow, repoRiskScore } from "../../contracts/repo-engine";

describe("evaluateRepo", () => {
  it("is quiet when nothing is known", () => {
    expect(evaluateRepo(EMPTY_REPO_FACTS)).toEqual([]);
  });

  it("builds the securitization pattern from the blueprint", () => {
    const hits = evaluateRepo({
      ...EMPTY_REPO_FACTS,
      repossessionDate: "2026-03-10",
      receivableSoldToTrustDate: "2024-06-01",
      trustName: "Auto Receivables Owner Trust 2024-B",
      noticeSenderName: "Lender Motor Credit Corp.",
      securedPartyOfRecord: "Auto Receivables Owner Trust 2024-B",
      noticeOfSaleReceived: "yes",
      noticeStatesTimePlaceOrMethod: "no",
      deficiencyDemanded: "yes",
    });
    expect(hits.map((h) => h.ruleId)).toEqual(["REPO-001", "REPO-002", "REPO-003", "REPO-007", "REPO-008"]);
    expect(repoRiskScore(hits)).toBe(90);
  });

  it("cites §9-614 for a personal-use vehicle and §9-613 otherwise", () => {
    const base = { ...EMPTY_REPO_FACTS, noticeIdentifiesSecuredParty: "no" as const };
    const consumer = evaluateRepo({ ...base, personalUse: "yes" }).find((h) => h.ruleId === "REPO-002")!;
    expect(consumer.statute).toContain("UCC 9-614(1)(A)");
    expect(consumer.statute).toContain("§679.614");
    expect(consumer.statute).toContain("Branch v. Credit Union of Texas");
    expect(consumer.excerpt).not.toContain("primary-use box");

    const business = evaluateRepo({ ...base, personalUse: "no", state: "CA" }).find((h) => h.ruleId === "REPO-002")!;
    expect(business.statute).toContain("UCC 9-613(1)(A)");
    expect(business.statute).toContain("Cal. Com. Code §9613");
    expect(business.statute).not.toContain("9-614");

    const unknown = evaluateRepo(base).find((h) => h.ruleId === "REPO-002")!;
    expect(unknown.statute).toContain("9-614");
    expect(unknown.statute).toContain("9-613");
    expect(unknown.excerpt).toContain("primary-use box");
    expect(unknown.excerpt).not.toContain("title-agent");

    const sold = evaluateRepo({ ...base, personalUse: "yes", trustName: "Auto Receivables 2022-D Owner Trust" }).find((h) => h.ruleId === "REPO-002")!;
    expect(sold.excerpt).toContain("title-agent clause");
    expect(sold.excerpt).toContain("(Auto Receivables 2022-D Owner Trust)");
    expect(sold.statute).toContain("Branch v. Credit Union of Texas");
    expect(sold.statute).toContain("SSA §4.06");
    expect(consumer.statute).not.toContain("SSA §4.06");
  });

  it("uses the title-agent answer for REPO-002", () => {
    const sentByTitled = { ...EMPTY_REPO_FACTS, personalUse: "yes" as const, trustName: "Auto Receivables 2022-D Owner Trust", noticeSenderName: "Servicer Corp", securedPartyOfRecord: "Servicer Corp" };
    expect(evaluateRepo(sentByTitled).some((h) => h.ruleId === "REPO-002")).toBe(false);

    const agent = evaluateRepo({ ...sentByTitled, servicerTitledAsTrustAgent: "yes" }).find((h) => h.ruleId === "REPO-002")!;
    expect(agent.excerpt).toContain('Notice sent by "Servicer Corp", which is on the title only as the trust\'s agent.');
    expect(agent.excerpt).toContain("the trust (Auto Receivables 2022-D Owner Trust) is the secured party the notice had to name");
    expect(agent.excerpt).not.toContain("Check the Sale & Servicing Agreement");
    expect(agent.statute).toContain("SSA §4.06");
    expect(agent.statute).toContain("UCC 9-318(a)");
    expect(agent.excerpt).toContain("the seller kept no legal or equitable interest in it (§9-318(a))");

    expect(evaluateRepo({ ...sentByTitled, servicerTitledAsTrustAgent: "yes", noticeIdentifiesSecuredParty: "yes" }).some((h) => h.ruleId === "REPO-002")).toBe(false);

    const notAgent = evaluateRepo({ ...sentByTitled, servicerTitledAsTrustAgent: "no", noticeIdentifiesSecuredParty: "no" }).find((h) => h.ruleId === "REPO-002")!;
    expect(notAgent.excerpt).not.toContain("title-agent");
    expect(notAgent.excerpt).not.toContain("as agent of the Issuer");
    expect(evaluateRepo({ ...EMPTY_REPO_FACTS, noticeIdentifiesSecuredParty: "no" }).find((h) => h.ruleId === "REPO-002")!.excerpt).not.toContain("9-318");
  });

  it("flags repledge money not applied (REPO-009) only when the pool was pledged and no credit is confirmed", () => {
    const pledged = { ...EMPTY_REPO_FACTS, poolPledgedForNotes: "yes" as const, trustName: "Auto Receivables 2022-D Owner Trust" };
    const hit = evaluateRepo(pledged).find((h) => h.ruleId === "REPO-009")!;
    expect(hit.severity).toBe("major");
    expect(hit.statute).toContain("9-207(c)(2)");
    expect(hit.excerpt).toContain("Auto Receivables 2022-D Owner Trust's pool");
    expect(hit.excerpt).toContain("no credit or remittance of that money has been confirmed");
    expect(evaluateRepo({ ...pledged, repledgeProceedsCredited: "no" }).find((h) => h.ruleId === "REPO-009")!.excerpt).toContain("the payment ledger shows no credit");
    expect(evaluateRepo({ ...pledged, repledgeProceedsCredited: "yes" }).some((h) => h.ruleId === "REPO-009")).toBe(false);
    expect(evaluateRepo({ ...EMPTY_REPO_FACTS, repledgeProceedsCredited: "no" }).some((h) => h.ruleId === "REPO-009")).toBe(false);
    expect(missingEvidence(pledged, [])).toContain("Complete payment ledger showing every credit posted to the account (REPO-009)");
    expect(hit.excerpt).toContain("outside investment banks");
    expect(hit.excerpt).toContain("did not cut off the right to redeem");
    expect(hit.excerpt).toContain("Official Comment 5 to §9-207");
    expect(hit.annotation).toContain("Step 7 (redemption survives the repledge)");
    expect(hit.statute).toContain("UCC 9-623");
    expect(hit.excerpt).toContain("Check your contract's assignment clause");
    expect(evaluateRepo({ ...pledged, assignmentClauseLimitsRepledge: "yes" }).find((h) => h.ruleId === "REPO-009")!.excerpt).toContain("compare the clause with the indenture's Granting Clause");
    expect(evaluateRepo({ ...pledged, assignmentClauseLimitsRepledge: "no" }).find((h) => h.ruleId === "REPO-009")!.excerpt).toContain("sets no limit on pledging it");
    expect(evaluateRepo({ ...pledged, assignmentClauseLimitsRepledge: "no" }).find((h) => h.ruleId === "REPO-009")!.excerpt).toContain("A secondary source (ArentFox Schiff");
    expect(hit.excerpt).toContain("a secondary source (ArentFox Schiff");
    expect(hit.excerpt).not.toContain("the Comments leave");
    expect(evaluateRepo({ ...EMPTY_REPO_FACTS, assignmentClauseLimitsRepledge: "yes" }).some((h) => h.ruleId === "REPO-009")).toBe(false);
  });

  it("flags REPO-009 for a confirmed private conduit pledge", () => {
    const conduit = { ...EMPTY_REPO_FACTS, contractPledgedToPrivateConduit: "yes" as const };
    const hit = evaluateRepo(conduit).find((h) => h.ruleId === "REPO-009")!;
    expect(hit.severity).toBe("major");
    expect(hit.excerpt).toContain("Your contract was transferred to a special-purpose entity and pledged to bank-sponsored asset-backed conduits");
    expect(hit.excerpt).toContain("no credit or remittance of that money has been confirmed");
    expect(hit.excerpt).toContain("even though the conduit lenders hold the pledge");
    expect(hit.excerpt).toContain("get the vehicle back from the conduit lenders");
    expect(hit.excerpt).toContain("the receivables transfer agreement and the schedule listing this contract");
    expect(hit.excerpt).not.toContain("424(b)(5)");
    expect(hit.excerpt).not.toContain("trust's pool");
    expect(evaluateRepo({ ...conduit, assignmentClauseLimitsRepledge: "yes" }).find((h) => h.ruleId === "REPO-009")!.excerpt).toContain("compare the clause with the facility's security agreement");
    expect(evaluateRepo({ ...conduit, repledgeProceedsCredited: "yes" }).some((h) => h.ruleId === "REPO-009")).toBe(false);
    expect(evaluateRepo({ ...EMPTY_REPO_FACTS, contractPledgedToPrivateConduit: "no" }).some((h) => h.ruleId === "REPO-009")).toBe(false);
    expect(evaluateRepo({ ...EMPTY_REPO_FACTS, contractPledgedToPrivateConduit: "unknown" }).some((h) => h.ruleId === "REPO-009")).toBe(false);
    const missing = missingEvidence(conduit, []);
    expect(missing.some((m) => m.startsWith("Private conduit facility documents"))).toBe(true);
    expect(missing).toContain("Complete payment ledger showing every credit posted to the account (REPO-009)");
    expect(missing.some((m) => m.startsWith("424(b)(5) Underwriting"))).toBe(false);

    const both = evaluateRepo({ ...conduit, poolPledgedForNotes: "yes" }).filter((h) => h.ruleId === "REPO-009");
    expect(both).toHaveLength(1);
    expect(both[0].excerpt).toContain("was also transferred to a special-purpose entity");
    expect(both[0].excerpt).toContain("424(b)(5) Underwriting");
    expect(both[0].excerpt).toContain("the loan and security agreement");
    expect(missingEvidence({ ...conduit, poolPledgedForNotes: "yes" }, []).filter((m) => m.startsWith("Complete payment ledger"))).toHaveLength(1);
  });

  it("applies California's 15-day Notice of Intent rule", () => {
    const hits = evaluateRepo({ ...EMPTY_REPO_FACTS, state: "CA", noticeOfSaleReceived: "yes", noticeStatesTimePlaceOrMethod: "yes", noticeDate: "2026-03-01", saleDate: "2026-03-12" });
    expect(hits).toHaveLength(1);
    expect(hits[0].statute).toContain("2983.2");
  });

  it("flags breach of the peace with the state citation", () => {
    const hits = evaluateRepo({ ...EMPTY_REPO_FACTS, breachOfPeace: { ...EMPTY_REPO_FACTS.breachOfPeace, objectedAtScene: true } });
    expect(hits[0].ruleId).toBe("REPO-005");
    expect(hits[0].statute).toContain("679.609");
  });
});

describe("helpers", () => {
  it("lists missing evidence", () => {
    expect(missingEvidence(EMPTY_REPO_FACTS, ["contract"])).not.toContain("Retail installment contract (RC) and amendments");
  });
  it("computes the redemption window", () => {
    expect(redemptionWindow({ ...EMPTY_REPO_FACTS, saleDate: "2026-03-20" }, "2026-03-10").daysLeft).toBe(10);
    expect(redemptionWindow({ ...EMPTY_REPO_FACTS, saleDate: "2026-03-01" }, "2026-03-10").open).toBe(false);
  });
});
