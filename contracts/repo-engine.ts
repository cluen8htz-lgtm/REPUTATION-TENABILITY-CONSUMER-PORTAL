/**
 * repo-engine.ts — deterministic repossession screening (FL + CA).
 *
 * Turns the client's answers (and facts read from uploaded notices) into
 * REPO-001…009 screening indicators. Indicators are *issues to investigate*,
 * worded conservatively: e.g. a receivable sold into a securitization trust is
 * commonly still serviced — and lawfully repossessed — by the original lender
 * acting for the trust, so REPO-001/008 flag a question for the SEC/Article 9
 * review rather than a conclusion. Attorney review is always required.
 */
import { z } from "zod";
import { REPO_RULES, STATE_SELF_HELP } from "./repo";
import { addDaysIso, daysBetween, type Severity } from "./fcba-engine";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const tri = z.enum(["yes", "no", "unknown"]);

export const RepoFactsSchema = z.object({
  state: z.enum(["FL", "CA"]),
  /** Vehicle bought primarily for personal, family or household use (the contract's "primary use" box). Decides §9-614 vs §9-613. */
  personalUse: tri.default("unknown"),
  repossessionDate: isoDate,
  saleDate: isoDate,
  noticeOfSaleReceived: tri,
  noticeDate: isoDate,
  noticeStatesTimePlaceOrMethod: tri,
  noticeIdentifiesSecuredParty: tri,
  noticeSenderName: z.string().max(255).nullable(),
  securedPartyOfRecord: z.string().max(255).nullable(),
  receivableSoldToTrustDate: isoDate,
  trustName: z.string().max(255).nullable(),
  /** The contract's assignment clause limits how the creditor may pledge or repledge the contract (e.g., only to secure no more than the buyer owes). */
  assignmentClauseLimitsRepledge: tri.default("unknown"),
  /** The Sale & Servicing Agreement says the servicer is listed as secured party on the title only as agent of the trust (e.g., Toyota 2022-D SSA §4.06). */
  servicerTitledAsTrustAgent: tri.default("unknown"),
  /** The trust's pool was pledged to back notes that outside investment banks (the 424(b)(5) underwriters) paid for (8-K Ex. 4.2; 424(b)(5)). */
  poolPledgedForNotes: tri.default("unknown"),
  /** The contract was transferred to a special-purpose entity and pledged to bank-sponsored asset-backed conduits or other lenders under a private securitization facility (the creditor's response to a §9-210 request, a receivables transfer schedule, or discovery). The creditor's 10-K describing such a facility is not enough by itself. */
  contractPledgedToPrivateConduit: tri.default("unknown"),
  /** The payment ledger shows a credit or remittance to this account of the money paid on the sale or pledge (by the investment banks or the conduit lenders). */
  repledgeProceedsCredited: tri.default("unknown"),
  dmvLienholder: z.string().max(255).nullable(),
  breachOfPeace: z.object({
    objectedAtScene: z.boolean(),
    enteredClosedGarageOrGate: z.boolean(),
    threatsOrConfrontation: z.boolean(),
    policeAssistedWithoutCourtOrder: z.boolean(),
  }),
  repoAgentMisrepresentation: z.boolean(),
  salePrice: z.number().finite().nullable(),
  estimatedValue: z.number().finite().nullable(),
  saleType: z.enum(["public", "private", "unknown"]),
  deficiencyDemanded: tri,
  deficiencyExplanationReceived: tri,
});
export type RepoFacts = z.infer<typeof RepoFactsSchema>;

export const EMPTY_REPO_FACTS: RepoFacts = {
  state: "FL",
  personalUse: "unknown",
  repossessionDate: null,
  saleDate: null,
  noticeOfSaleReceived: "unknown",
  noticeDate: null,
  noticeStatesTimePlaceOrMethod: "unknown",
  noticeIdentifiesSecuredParty: "unknown",
  noticeSenderName: null,
  securedPartyOfRecord: null,
  receivableSoldToTrustDate: null,
  trustName: null,
  assignmentClauseLimitsRepledge: "unknown",
  servicerTitledAsTrustAgent: "unknown",
  poolPledgedForNotes: "unknown",
  contractPledgedToPrivateConduit: "unknown",
  repledgeProceedsCredited: "unknown",
  dmvLienholder: null,
  breachOfPeace: { objectedAtScene: false, enteredClosedGarageOrGate: false, threatsOrConfrontation: false, policeAssistedWithoutCourtOrder: false },
  repoAgentMisrepresentation: false,
  salePrice: null,
  estimatedValue: null,
  saleType: "unknown",
  deficiencyDemanded: "unknown",
  deficiencyExplanationReceived: "unknown",
};

export type RepoHit = {
  ruleId: (typeof REPO_RULES)[number]["id"];
  title: string;
  statute: string;
  severity: Severity;
  excerpt: string;
  annotation: string;
};

/**
 * Statute for REPO-002 (secured party not identified on the disposition notice). A consumer-goods transaction
 * (personal, family or household use) is governed by §9-614, which incorporates the §9-613(1) contents; any other
 * transaction by §9-613 alone. With the purpose unknown, both are cited.
 */
export function noticeContentStatute(facts: Pick<RepoFacts, "state" | "personalUse">): string {
  const fl = facts.state === "FL";
  if (facts.personalUse === "yes") {
    return fl
      ? "UCC 9-614(1)(A) (consumer goods; incorporates 9-613(1)(A)); Fla. Stat. §679.614 (incorporating §679.613); Branch v. Credit Union of Texas (M.D. Fla.)"
      : "UCC 9-614(1)(A) (consumer goods; incorporates 9-613(1)(A)); Cal. Com. Code §9614 (incorporating §9613); Branch v. Credit Union of Texas (M.D. Fla.)";
  }
  if (facts.personalUse === "no") {
    return fl
      ? "UCC 9-613(1)(A) (non-consumer goods); Fla. Stat. §679.613; Branch v. Credit Union of Texas (M.D. Fla.)"
      : "UCC 9-613(1)(A) (non-consumer goods); Cal. Com. Code §9613; Branch v. Credit Union of Texas (M.D. Fla.)";
  }
  return REPO_RULES.find((rule) => rule.id === "REPO-002")!.statute;
}

const norm = (value: string | null) => (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** California's Notice of Intent must precede disposition by at least 15 days (Cal. Civ. Code §2983.2). */
export const CA_NOI_MIN_DAYS = 15;
/** UCC 9-612(b) 10-day safe harbor applies to non-consumer transactions; used here only as a screening yardstick. */
export const SAFE_HARBOR_DAYS = 10;

export function evaluateRepo(facts: RepoFacts): RepoHit[] {
  const hits: RepoHit[] = [];
  const fire = (id: RepoHit["ruleId"], severity: Severity, excerpt: string, statuteExtra?: string, statuteBase?: string) => {
    const rule = REPO_RULES.find((item) => item.id === id)!;
    const base = statuteBase ?? rule.statute;
    hits.push({ ruleId: id, title: rule.title, statute: statuteExtra ? `${base}; ${statuteExtra}` : base, severity, excerpt, annotation: rule.annotation });
  };
  const sold = facts.receivableSoldToTrustDate;
  const sender = norm(facts.noticeSenderName);
  const record = norm(facts.securedPartyOfRecord);

  if (sold && facts.repossessionDate && daysBetween(sold, facts.repossessionDate) > 0) {
    fire("REPO-001", "major", `Receivable appears to have been sold${facts.trustName ? ` to ${facts.trustName}` : " to a trust"} on ${sold}, before the ${facts.repossessionDate} repossession. Verify in the Sale & Servicing Agreement whether the repossessing entity held authority (servicers often act for the trust).`);
  }
  const titledAgentSentNotice = facts.servicerTitledAsTrustAgent === "yes" && facts.noticeIdentifiesSecuredParty !== "yes" && !!sender && !!record && sender === record;
  if (facts.noticeIdentifiesSecuredParty === "no" || (sender && record && sender !== record) || titledAgentSentNotice) {
    const purposeNote = facts.personalUse === "unknown"
      ? " Confirm the contract's primary-use box: personal, family or household use means §9-614 governs the notice; otherwise §9-613."
      : "";
    const trustLabel = facts.trustName ? ` (${facts.trustName})` : "";
    const soldNote = facts.receivableSoldToTrustDate || facts.trustName
      ? ` Once the contract was sold${facts.receivableSoldToTrustDate ? ` on ${facts.receivableSoldToTrustDate}` : ""}, the seller kept no legal or equitable interest in it (§9-318(a)), so a notice from the original creditor or servicer alone did not name the secured party.`
      : "";
    const titleAgentNote = facts.servicerTitledAsTrustAgent === "yes"
      ? ` The Sale & Servicing Agreement lists the servicer as secured party on the title only "as agent of the Issuer" (e.g., Toyota 2022-D SSA §4.06), so the trust${trustLabel} is the secured party the notice had to name.`
      : facts.servicerTitledAsTrustAgent === "unknown" && (facts.receivableSoldToTrustDate || facts.trustName)
      ? ` Check the Sale & Servicing Agreement's title-agent clause (e.g., Toyota 2022-D SSA §4.06): if the servicer is listed on the title only "as agent of the Issuer," the trust${trustLabel} is the secured party the notice had to name.`
      : "";
    fire("REPO-002", "major", (sender && record && sender !== record
      ? `Notice sent by "${facts.noticeSenderName}" but the secured party of record is "${facts.securedPartyOfRecord}".`
      : titledAgentSentNotice
      ? `Notice sent by "${facts.noticeSenderName}", which is on the title only as the trust's agent.`
      : "The disposition notice does not identify the secured party.") + soldNote + titleAgentNote + purposeNote,
      titleAgentNote && facts.personalUse !== "unknown" ? "UCC 9-318(a); Sale & Servicing Agreement title-agent clause (e.g., Toyota 2022-D SSA §4.06)" : undefined,
      noticeContentStatute(facts));
  }
  const noticeGap = facts.noticeDate && facts.saleDate ? daysBetween(facts.noticeDate, facts.saleDate) : null;
  if (facts.noticeOfSaleReceived === "no") {
    fire("REPO-003", "critical", "No notification of disposition was received before the sale, so the right to redeem could not be exercised.");
  } else if (facts.noticeStatesTimePlaceOrMethod === "no") {
    fire("REPO-003", "critical", "The notice did not state the time and place of a public sale or the date after which a private sale would occur.");
  } else if (noticeGap !== null && facts.state === "CA" && noticeGap < CA_NOI_MIN_DAYS) {
    fire("REPO-003", "critical", `Notice of Intent dated ${facts.noticeDate} preceded the ${facts.saleDate} sale by only ${noticeGap} day(s); California requires at least ${CA_NOI_MIN_DAYS}.`, "Cal. Civ. Code §2983.2");
  } else if (noticeGap !== null && noticeGap < SAFE_HARBOR_DAYS) {
    fire("REPO-003", "major", `Notice dated ${facts.noticeDate} preceded the ${facts.saleDate} sale by only ${noticeGap} day(s) — shorter than the ${SAFE_HARBOR_DAYS}-day UCC 9-612 benchmark; timeliness is a question of fact.`);
  }
  if (facts.salePrice !== null && facts.estimatedValue && facts.salePrice < facts.estimatedValue * 0.6) {
    const pct = Math.round((facts.salePrice / facts.estimatedValue) * 100);
    fire("REPO-004", "major", `Sale price $${facts.salePrice.toLocaleString()} is ${pct}% of the estimated $${facts.estimatedValue.toLocaleString()} value — a low price alone is not dispositive but invites scrutiny of every aspect of the sale.`);
  } else if (facts.saleType === "private" && facts.noticeStatesTimePlaceOrMethod !== "yes") {
    fire("REPO-004", "minor", "Private sale without a disclosed method of disposition.");
  }
  const bop = facts.breachOfPeace;
  const bopReasons = [
    bop.objectedAtScene && "the debtor objected at the scene",
    bop.enteredClosedGarageOrGate && "agents entered a closed garage or gate",
    bop.threatsOrConfrontation && "threats or confrontation occurred",
    bop.policeAssistedWithoutCourtOrder && "police assisted without a court order",
  ].filter(Boolean) as string[];
  if (bopReasons.length) {
    fire("REPO-005", "critical", `Reported: ${bopReasons.join("; ")}.`, STATE_SELF_HELP[facts.state].citation);
  }
  if (facts.repoAgentMisrepresentation) {
    fire("REPO-006", "major", "The repossession agent reportedly made threats or false statements about its right to take the vehicle.");
  }
  if (facts.deficiencyDemanded === "yes" && facts.deficiencyExplanationReceived !== "yes") {
    fire("REPO-007", "major", "A deficiency balance was demanded without the explanation of how it was calculated.");
  }
  if (sold && (facts.noticeIdentifiesSecuredParty === "no" || (sender && record && sender !== record))) {
    fire("REPO-008", "major", "SEC filings indicate the receivable was securitized, yet the notices did not disclose the trust as secured party. Confirm against the 424B5, 10-K, 8-K, and UCC-1.");
  }
  const publicPledge = facts.poolPledgedForNotes === "yes";
  const conduitPledge = facts.contractPledgedToPrivateConduit === "yes";
  if ((publicPledge || conduitPledge) && facts.repledgeProceedsCredited !== "yes") {
    const pool = facts.trustName ? `${facts.trustName}'s pool` : "The trust's pool";
    const ledger = facts.repledgeProceedsCredited === "no"
      ? "the payment ledger shows no credit or remittance of that money"
      : "no credit or remittance of that money has been confirmed on the payment ledger";
    const clause = facts.assignmentClauseLimitsRepledge === "yes"
      ? publicPledge
        ? " Your contract's assignment clause limits how the creditor may pledge it, yet the pool was pledged to secure all of the trust's notes: compare the clause with the indenture's Granting Clause."
        : " Your contract's assignment clause limits how the creditor may pledge it, yet the receivables were pledged to secure the special-purpose entity's borrowings from the conduits: compare the clause with the facility's security agreement."
      : facts.assignmentClauseLimitsRepledge === "no"
      ? " Your contract's assignment clause sets no limit on pledging it. A secondary source (ArentFox Schiff, \"Avoiding Collateral Damage: Taking the (Re)Pledge,\" Jan. 5, 2024) reads the §9-207 Comments as leaving any cap to the agreement, so the pledge may secure more than you owe, which is why the right to redeem and the damages claim below matter."
      : " Check your contract's assignment clause: a secondary source (ArentFox Schiff, \"Avoiding Collateral Damage: Taking the (Re)Pledge,\" Jan. 5, 2024) reads the §9-207 Comments as leaving to the agreement whether the creditor may pledge it to secure more than you owe.";
    const pledgeLine = publicPledge && conduitPledge
      ? `${pool}, including this receivable, was pledged to back notes that outside investment banks (the 424(b)(5) underwriters) paid for, and the contract was also transferred to a special-purpose entity and pledged to bank-sponsored asset-backed conduits under a private securitization facility`
      : publicPledge
      ? `${pool}, including this receivable, was pledged to back notes that outside investment banks (the 424(b)(5) underwriters) paid for`
      : "Your contract was transferred to a special-purpose entity and pledged to bank-sponsored asset-backed conduits or other lenders under a private securitization facility";
    const holder = publicPledge ? "the indenture trustee holds the pool" : "the conduit lenders hold the pledge";
    const from = publicPledge ? "the trustee" : "the conduit lenders";
    const proof = [
      ...(publicPledge ? ["the 424(b)(5) Underwriting and Use of Proceeds sections, the underwriting agreement, the purchase-price clause of the Receivables Purchase Agreement, the ABS-EE balance at cutoff"] : []),
      ...(conduitPledge ? ["the creditor's 10-K description of the conduit facility, the receivables transfer agreement and the schedule listing this contract, the loan and security agreement and the collateral agent, the advance rate and purchase price paid for the pool, any release of this contract from the facility"] : []),
      "the contract's assignment clause, and the full ledger",
    ].join(", ");
    fire("REPO-009", "major", `${pledgeLine}, and ${ledger}.${clause} If this receivable's share had been applied under §9-207(c)(2), the balance may have been reduced or satisfied before the repossession (no default, so no present right to possession). The repledge also did not cut off the right to redeem: under §9-623 and Official Comment 5 to §9-207 you keep that right against the original creditor on payment of all obligations secured, even though ${holder}, and if the original creditor cannot get the vehicle back from ${from} and return it, it may be liable to you for conversion or damages. Prove it with ${proof}.`);
  }
  return hits;
}

export function repoRiskScore(hits: Pick<RepoHit, "severity">[]): number {
  return Math.min(100, hits.reduce((total, hit) => total + (hit.severity === "critical" ? 30 : hit.severity === "major" ? 15 : 5), 0));
}

/** Items the client should still gather, derived from what is unknown. */
export function missingEvidence(facts: RepoFacts, uploadedDocTypes: string[]): string[] {
  const has = (type: string) => uploadedDocTypes.includes(type);
  const out: string[] = [];
  if (!has("contract")) out.push("Retail installment contract (RC) and amendments");
  if (!has("notice_611") && !has("notice_of_sale")) out.push("Notice of intent / notice of disposition (§9-611)");
  if (facts.deficiencyDemanded === "yes" && !has("notice_616")) out.push("Deficiency explanation (§9-616) — request it in writing");
  if (!has("ucc1") && !has("dmv_title")) out.push("Title / UCC-1 showing the lienholder of record");
  if (!has("prospectus_424b5")) out.push("424B5 prospectus for the auto-receivables trust (SEC EDGAR)");
  if (!has("sales_servicing_agreement")) out.push("Sale & Servicing Agreement (424B5 exhibit or 8-K), including the title-agent clause on whose behalf the servicer is listed on the title (REPO-002)");
  if (!has("repo_work_order")) out.push("Repossession agency work order and assignment");
  if (facts.poolPledgedForNotes === "yes") {
    out.push("424(b)(5) Underwriting and Use of Proceeds sections, the underwriting agreement (8-K exhibit), the Receivables Purchase Agreement purchase-price clause, and the contract's assignment / repledge clause (REPO-009)");
  }
  if (facts.contractPledgedToPrivateConduit === "yes") {
    out.push("Private conduit facility documents: the receivables transfer agreement and the schedule listing this contract, the loan and security agreement and the collateral agent, the advance rate and purchase price, and any release of this contract from the facility (REPO-009)");
  }
  if ((facts.poolPledgedForNotes === "yes" || facts.contractPledgedToPrivateConduit === "yes") && facts.repledgeProceedsCredited !== "yes") {
    out.push("Complete payment ledger showing every credit posted to the account (REPO-009)");
  }
  if (!facts.repossessionDate) out.push("Exact date and time of the repossession");
  return out;
}

/** Redemption remains available until disposition (UCC 9-623(c)). */
export function redemptionWindow(facts: RepoFacts, todayIso: string): { open: boolean; daysLeft: number | null; message: string } {
  if (!facts.saleDate) return { open: true, daysLeft: null, message: "No sale date known — the right to redeem generally continues until the vehicle is disposed of." };
  const daysLeft = daysBetween(todayIso, facts.saleDate);
  if (daysLeft < 0) return { open: false, daysLeft, message: `Sale date ${facts.saleDate} has passed; redemption rights generally ended at disposition.` };
  return { open: true, daysLeft, message: `${daysLeft} day(s) remain before the scheduled ${facts.saleDate} disposition to redeem or reinstate.` };
}

export function demandResponseDue(sentIso: string): string {
  return addDaysIso(sentIso, 30);
}
