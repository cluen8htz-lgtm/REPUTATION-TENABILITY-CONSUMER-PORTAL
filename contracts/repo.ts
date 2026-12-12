/**
 * repo.ts — Self-Help Repossession violation engine (Florida + California).
 *
 * Encoded from the Toyota Motor Credit securitization breakdown blueprint:
 * the retail installment contract (RC) was securitized — Toyota Motor Credit
 * sold the paper into a trust (e.g., TMVT / "trust ventures"), so the named
 * creditor on the notices may hold NO security interest while the DMV title
 * still shows the old lienholder. The agent treats this as the core
 * misrepresentation pattern and verifies it against SEC filings.
 */

export const UCC_SELF_HELP = {
  "9-609": "Secured party's right to take possession after default — without breach of the peace (self-help), or by judicial process.",
  "9-610": "Disposition of collateral must be conducted in every aspect commercially reasonable.",
  "9-611": "Notification before disposition: every debtor, secondary obligor, and (for consumer goods) all subordinate secured parties must be notified.",
  "9-613": "Contents & form of notification (non-consumer-goods transactions): 9-613(1)(A) — must describe the debtor and the SECURED PARTY; also the collateral, the method of disposition, the right to an accounting, and the time and place of sale.",
  "9-614": "Contents & form of notification in a CONSUMER-GOODS transaction: 9-614(1)(A) incorporates the 9-613(1) information (including the debtor and the SECURED PARTY), plus deficiency liability, a telephone number for the redemption amount, and a contact for more information; 9-614(3) safe-harbor form opens with the secured party's name and address.",
  "9-615": "Application of proceeds; debtor's surplus / deficiency obligations.",
  "9-616": "Explanation of calculation of surplus or deficiency (consumer-goods transactions, on request).",
  "9-620": "Acceptance of collateral in full/partial satisfaction (strict foreclosure).",
  "9-621": "Notification of proposal to accept collateral.",
  "9-622": "Effect of acceptance — discharges the obligation to the extent of the collateral's value.",
  "9-623": "Right to redeem collateral — tender fulfillment of all obligations plus expenses; only a debtor/secondary obligor may redeem.",
} as const;

export const STATE_SELF_HELP = {
  FL: {
    citation: "Fla. Stat. §679.609",
    text: "A secured party, after default, may take possession of the collateral by any method permitted by law, including without breach of the peace under §679.609(2)(b) self-help, or proceed by action under §679.609(1).",
    companions: ["§679.610 (commercially reasonable disposition)", "§679.611 (notification)", "§679.613 (contents/form)", "§679.616 (explanation)", "§679.623 (redemption)"],
  },
  CA: {
    citation: "Cal. Com. Code §9609",
    text: "California analogue: secured party may take possession after default without breach of the peace; §9610 commercially reasonable; §9613 notice contents; §9623 redemption.",
  },
} as const;

export const FDCPA_REPO = {
  "1692f(6)": "15 U.S.C. §1692f(6): taking or threatening to take nonjudicial action to effect dispossession or disablement of property if there is NO present right to possession — the property may NOT be taken, or the debtor may not be deprived of it, without a present right to possession.",
  repoAgentCoverage: "A repossession agency is generally NOT a 'debt collector' under the FDCPA. 15 U.S.C. §1692a(6) creates a limited exception: for purposes of §1692f(6) only, the term includes any person whose business has the principal purpose of enforcing security interests. Such an agency is liable under §1692f(6) when it takes or disables property with no present right to possession, e.g., where the repossession breached the peace (Wright v. Santander, M.D. Fla.; Lee v. Toyota Motor Sales, N.D. Cal.).",
} as const;

/**
 * Case-law anchors (upload the full PACER files into the agent before running analysis).
 * Citations marked [VERIFY] were entered from the operator's notes and must be checked against
 * PACER / Westlaw / Lexis before any filing. Do not cite a pinpoint until the opinion is uploaded.
 */
export const CASE_ANCHORS = [
  {
    id: "wright-santander",
    name: "Wright v. Santander Consumer USA, Inc.",
    citation: "No. 6:18-cv-2740 (M.D. Fla.) [VERIFY docket number, decision date and reporter cite; notes listed the year as 2028, which cannot be right]",
    court: "M.D. Fla. (Middle District of Florida)",
    holding: "A repossession agency that breached the peace during the repossession lacked a present right to possession, and therefore qualified as a debt collector for purposes of 15 U.S.C. §1692f(6) under the limited exception in §1692a(6).",
    statutes: ["15 U.S.C. §1692a(6)", "15 U.S.C. §1692f(6)", "UCC 9-609(b)(2) / Fla. Stat. §679.609"],
    supports: ["REPO-001", "REPO-005", "REPO-006"],
    role: "Federal complaint template + wrongful-repossession theory: breach of the peace eliminates the present right to possession, which brings the repossession agency within §1692f(6).",
    mustUpload: true,
  },
  {
    id: "lee-toyota",
    name: "Lee v. Toyota Motor Sales, U.S.A., Inc.",
    citation: "No. 16-cv-03195-TCS (N.D. Cal. 2016) [VERIFY case name, judge initials, and reporter / WL cite]",
    court: "N.D. Cal. (Northern District of California)",
    holding: "Although a repossession agency generally is not a debt collector, 15 U.S.C. §1692a(6) creates a limited exception where the principal purpose of the business is the enforcement of security interests; such an agency violates §1692f(6) by dispossessing a person of property when there is no present right to possession.",
    statutes: ["15 U.S.C. §1692a(6)", "15 U.S.C. §1692f(6)", "Cal. Com. Code §9609"],
    supports: ["REPO-001", "REPO-006"],
    role: "California / Ninth Circuit authority for the §1692a(6) security-interest-enforcer exception as applied to repossession agencies under §1692f(6).",
    mustUpload: true,
  },
  {
    id: "leal-toyota",
    name: "Leal v. Toyota Motor Credit Corp.",
    citation: "[NEED citation] [VERIFY whether this is the same case as Lee v. Toyota Motor Sales above; if so, merge the two entries]",
    court: "California",
    holding: "[NEED holding from the uploaded opinion]",
    statutes: ["UCC 9-613", "UCC 9-614", "Cal. Com. Code §§9613, 9614"],
    supports: ["REPO-002", "REPO-008"],
    role: "Toyota Motor Credit-specific repossession/securitization authority; embodies the consumer-law and SEC-attorney analytical frame for the TMVT trust structure.",
    mustUpload: true,
  },
  {
    id: "branch-cu-texas",
    name: "Branch v. Credit Union of Texas",
    citation: "No. 8:__-cv-467-T-27EAJ (M.D. Fla.) [VERIFY year prefix of the docket number, decision date, reporter or WL cite, and the plaintiff's name as captioned]",
    court: "M.D. Fla. (Middle District of Florida)",
    holding: "Notifications of disposition under UCC 9-613 and 9-614 must identify the secured party; a notice that does not do so fails the statute. [VERIFY holding and pinpoint from the opinion; entered from the operator's description]",
    statutes: ["UCC 9-613(1)(A)", "UCC 9-614(1)(A)", "Fla. Stat. §§679.613, 679.614"],
    supports: ["REPO-002", "REPO-008"],
    role: "Notice-content authority: the disposition notice must name the actual secured party (the trust that owns the chattel paper), not only the original creditor or servicer.",
    mustUpload: true,
  },
] as const;

/** Official UCC commentary the screening relies on. Shown beside the key cases; not case law. */
export const OFFICIAL_COMMENTARY = [
  {
    id: "ucc-9-207-cmt-5",
    name: "UCC §9-207, Official Comment 5",
    citation: "U.C.C. §9-207 cmt. 5 (Fla. Stat. §679.2071) [VERIFY: quote the second paragraph of the Comment verbatim from the official text; it was entered from a summary]",
    text: "\"Subsection (c)(3) eliminates the qualification in former Section 9-207 to the effect that the terms of a 'repledge' may not 'impair' a debtor's 'right to redeem' collateral. … There is no basis on which to draw from subsection (c)(3) any inference concerning the debtor's right to redeem the collateral. The debtor enjoys that right under Section 9-623 … [T]he debtor's unimpaired right to redeem as against the debtor's original secured party nevertheless may not be enforceable against the new secured party.\"",
    summary: "A repledge (SP-1 to SP-2) does not cut off the debtor's §9-623 right to redeem against SP-1 on payment of all obligations secured. If SP-1 cannot recover the collateral from SP-2 and return it when the debtor redeems, SP-1 may be liable to the debtor for conversion. Whether the debtor has rights against SP-2 turns on priority; outside Article 9, SP-2's interest typically would be prior. Comment 5 does not say whether the agreement caps what a repledge may secure; that reading of the §9-207 Comments comes from a secondary source (ArentFox Schiff, \"Avoiding Collateral Damage: Taking the (Re)Pledge,\" Jan. 5, 2024; see Secondary sources) [VERIFY against the Comment text].",
    statutes: ["UCC 9-207(c)(3)", "UCC 9-623", "Fla. Stat. §§679.2071, 679.623"],
    supports: ["REPO-009"],
  },
] as const;

/** Secondary sources (law-firm alerts, articles): persuasive only, never cited as authority. Shown in the Key cases panel. */
export const SECONDARY_SOURCES = [
  {
    id: "afs-repledge-2024",
    name: "Avoiding Collateral Damage: Taking the (Re)Pledge",
    citation: "ArentFox Schiff LLP client alert (Jan. 5, 2024) (Jacobowitz, Dubin, Fodor, Woodward, Kesselman & Bentley), Part III of a four-part series on repledging",
    quote: "\"Under UCC §9-623, Borrower always has the right to redeem its collateral from Original Lender by repaying the secured obligation. But having the right is not equivalent to having the power.\"",
    summary: "Current §9-207(c)(3) lets a secured party with possession or control repledge collateral to secure any obligation; the pre-2000 rule that a repledge may not impair the right to redeem was removed, and the alert reads the §9-207 Comments as leaving any cap on the repledged amount to the parties' agreement (the alert's reading, not the Comment text [VERIFY]). If the repledge secures more than the borrower owes, the borrower's power to redeem depends on the original lender clearing the new lender's lien; a borrower who has paid in full but cannot recover the collateral has a damages claim against the original lender.",
    caveat: "Written about securities and promissory notes, not consumer goods (its n.1); apply to chattel paper under §9-105 control by analogy only.",
    statutes: ["UCC 9-207(c)(3)", "UCC 9-623"],
    supports: ["REPO-009"],
  },
] as const;

/**
 * SEC evidence chain the agent must reconstruct (the securitization blueprint):
 * 424B5 prospectus → 10-K → 8-K (contract year) → UCC-1 → Sales & Servicing
 * Agreement (obtainable via the trust's tender offer / SEC EDGAR) → exact
 * date/time the RC was signed vs. date the receivable was sold to the trust.
 */
export const SEC_EVIDENCE_CHAIN = [
  { doc: "424B5 Prospectus (shelf/term)", source: "SEC EDGAR — trust filing (e.g., TMVT Toyota Auto Receivables)", use: "Proves receivables sold into trust; identifies trust as owner; list of exhibits (sale & servicing agreements)." },
  { doc: "10-K (contract year)", source: "SEC EDGAR — servicer/registrant", use: "Confirms securitization treatment, sale-of-receivables accounting, trust structure." },
  { doc: "8-K (contract year)", source: "SEC EDGAR", use: "Closing/issuance date of the trust's note offering around the RC signing date — fixes WHEN the security interest moved." },
  { doc: "UCC-1 financing statements", source: "State DMV/UCC filing office (FL/CA)", use: "Who is the secured party of record at repossession date vs. who sent the §9-611 notices." },
  { doc: "Sale & Servicing Agreement", source: "SEC EDGAR exhibit to 424B5, or tender offer copies; cost check required", use: "True sale cutoff, representations, servicing transfer — proves whether the named creditor retained ANY security interest." },
  { doc: "Tender offer copies / RC timestamp", source: "Trust's tender-offer materials; dealer DMS e-contract timestamp", use: "Exact date/time the retail contract was signed relative to the receivable sale date." },
] as const;

export const REPO_RULES = [
  { id: "REPO-001", title: "No present right to possession — wrongful repossession", statute: "UCC 9-609; Fla. Stat. §679.609; Cal. Com. Code §9609; 15 U.S.C. §1692f(6); Wright v. Santander (M.D. Fla.)",
    condition: "Entity ordering/taking the vehicle is not the secured party of record (paper sold to trust; DMV lien stale).",
    annotation: "Repossession without a present right to possession violates §1692f(6) and Article 9; the entity presented itself as creditor/secured party but had sold its interest." },
  { id: "REPO-002", title: "Failure to disclose true secured party on the disposition notice (§9-614)", statute: "UCC 9-614(1)(A) (consumer goods; incorporates 9-613(1)(A)); UCC 9-613(1)(A) for non-consumer goods; Fla. Stat. §§679.614, 679.613; Cal. Com. Code §§9614, 9613; Branch v. Credit Union of Texas (M.D. Fla.); UCC 9-318(a) (Fla. Stat. §679.318); Sale & Servicing Agreement title-agent clause (e.g., Toyota Auto Receivables 2022-D SSA §4.06)",
    condition: "Notice omits or misstates the secured party (trust/TMVT not disclosed; original finance company still named).",
    annotation: "In a consumer-goods transaction §9-614(1)(A) requires the §9-613(1) information, including a description of the secured party; the notice must identify the actual secured party (Branch v. Credit Union of Texas). When receivables were sold to a trust, a notice naming only the original creditor or servicer fails that requirement. The trust's own Sale & Servicing Agreement often says so: e.g., Toyota Auto Receivables 2022-D SSA §4.06 (8-K Ex. 4.3) provides that \"the Servicer's listing as the secured party on the certificate of title is in this capacity as agent of the Issuer.\" A servicer named on the title only as the trust's agent is not the secured party in its own right. And under §9-318(a) a seller of chattel paper \"does not retain a legal or equitable interest in the collateral sold,\" so once the original creditor sold the contract it held no interest a notice could name it for (subject to §9-318(b) while the buyer's interest is unperfected). This is an Article 9 notice claim judged when the notice was sent; it does not by itself defeat the right to possession at the time of the taking (see REPO-001)." },
  { id: "REPO-003", title: "No redemption opportunity — time/place/date of sale never given", statute: "UCC 9-611, 9-623; Fla. Stat. §§679.611, 679.623; Cal. Com. Code §§9611, 9623",
    condition: "Debtor never received time, place, and date of the disposition; therefore never had the right to redeem.",
    annotation: "Redemption is extinguished only by a commercially reasonable disposition after compliant notice; without time/place/date the obligor's §9-623 rights were violated." },
  { id: "REPO-004", title: "Disposition not commercially reasonable", statute: "UCC 9-610, 9-615; Fla. Stat. §§679.610, 679.615; Cal. Com. Code §§9610, 9615",
    condition: "Sale not conducted in every aspect commercially reasonable (no notice window, below-market, private sale without method disclosure).",
    annotation: "Non-commercially-reasonable disposition shifts deficiency exposure and supports actual/statutory damages." },
  { id: "REPO-005", title: "Breach of the peace", statute: "UCC 9-609(b)(2); Fla. Stat. §679.609(2) [VERIFY paragraph]; Cal. Com. Code §9609(b)(2); 15 U.S.C. §1692f(6); Wright v. Santander (M.D. Fla.)",
    condition: "Repossession accomplished over objection, in a closed garage, or with confrontation.",
    annotation: "Self-help is available ONLY without breach of the peace; any breach makes the taking wrongful and removes the present right to possession, which also exposes the repossession agency under §1692f(6) (Wright v. Santander)." },
  { id: "REPO-006", title: "FDCPA — repossession agency as debt collector", statute: "15 U.S.C. §1692a(6) (security-interest-enforcer exception), §1692f(6); §1692d/e only if the agency is otherwise a debt collector; Wright v. Santander (M.D. Fla.); Lee v. Toyota Motor Sales (N.D. Cal.)",
    condition: "Repo agency whose principal business is enforcing security interests took or disabled the vehicle with no present right to possession (breach of the peace, no default, or the ordering entity was not the secured party).",
    annotation: "A repo agency is generally not a debt collector, but §1692a(6) makes it one for §1692f(6) purposes. A taking with no present right to possession, including one that breached the peace, is independently actionable against the agency. Claims under §1692d/e against the agency need a separate showing that it is a debt collector under the general definition." },
  { id: "REPO-007", title: "Missing/misleading §9-616 deficiency explanation", statute: "UCC 9-616; Fla. Stat. §679.616; Cal. Com. Code §9616",
    condition: "Deficiency demanded without the required explanation of calculation, or with inflated figures from a non-commercially-reasonable sale.",
    annotation: "Deficiency claims must be supported; failure to provide the §9-616 explanation undermines the deficiency." },
  { id: "REPO-008", title: "Securitization concealment — securitized paper presented as owned", statute: "UCC 9-613/9-614; 15 U.S.C. §1692e (false representation of character/legal status); special-report basis",
    condition: "Prospectus/10-K/8-K show the receivable was sold to the trust, yet the creditor/repo entity claimed ownership/security interest.",
    annotation: "The creditor chose securitization (no retained interest) yet repossessed as if secured — a material misrepresentation of its legal status." },
  { id: "REPO-009", title: "Repledge money not applied to the account (§9-207(c)(2))", statute: "UCC 9-207(c)(2), (c)(3); UCC 9-105; Fla. Stat. §§679.2071, 679.1051 [VERIFY section numbers]; Cal. Com. Code §§9207, 9105; UCC 9-207 Official Comment 5; UCC 9-623 (Fla. Stat. §679.623); contract security-interest, proceeds and assignment clauses",
    condition: "The pool holding the receivable was pledged to secure notes that outside investment banks (the 424(b)(5) underwriters) paid for (8-K Ex. 4.2; 424(b)(5) Underwriting section), the note money flowed back to the original creditor that kept §9-105 control of the electronic chattel paper, and the account shows no credit or remittance of that money. Also fires when the contract was instead transferred to a special-purpose entity and pledged to bank-sponsored asset-backed conduits or other lenders under a private securitization facility (confirmed by the creditor's §9-210 response, a transfer schedule or discovery, not by the 10-K alone).",
    annotation: "Repledge theory: a secured party with control under §9-105 may create a security interest in the collateral (§9-207(c)(3)) but must apply money or funds received from the collateral to reduce the secured obligation unless remitted to the debtor (§9-207(c)(2)). If this receivable's share had been applied, the balance was reduced or satisfied before the taking: no default, no present right to possession (REPO-001; 15 U.S.C. §1692f(6)), and an overstated deficiency. Official Comment 5 to §9-207: a repledge under (c)(3) creates no inference against the debtor's right to redeem, which the debtor keeps under §9-623 against the original secured party (SP-1) on payment of all obligations secured; if SP-1 cannot recover the collateral from the repledgee (SP-2) when the debtor redeems, SP-1 may be liable to the debtor for conversion. Step 7 (redemption survives the repledge): the indenture pledge secures all of the trust's notes, an obligation far larger than this obligor's balance, so the debtor's power to redeem depends on the original creditor clearing the trustee's lien; if it cannot or will not, the debtor has a damages claim against the original creditor (secondary source: ArentFox Schiff, \"Avoiding Collateral Damage: Taking the (Re)Pledge\" (Jan. 5, 2024), discussing §§9-207(c)(3) and 9-623; written about securities and instruments, not consumer goods). Per that source, the Comments leave any cap on the repledged amount to the parties' agreement, so review the contract's assignment clause. Private conduit route: the same duty applies if the contract went to a special-purpose entity that pledged it to conduit lenders (SP-2); on that route the creditor is the seller and will argue it held the security interest only as servicer, so plead in the alternative (duty claim or notice claim). Attorney review: the 424(b)(5) Underwriting and Use of Proceeds sections and the underwriting agreement (or the conduit facility documents), and the expected defense that the note money is a loan to the trust." },
] as const;

/** Demand-package document checklist the agent sends to the creditor/repo servicer. */
export const DEMAND_CHECKLIST = [
  "Copy of the original retail installment contract (RC) and all amendments",
  "All §9-611 notices (default notice, notice of intent to sell / notice of disposition)",
  "All §9-613 and §9-616 notices with proof of mailing",
  "UCC-1 financing statement(s) of record at repossession date",
  "Time, place, and date of sale, and sale proceeds accounting (§9-615)",
  "Authority documentation: current secured party of record / trust assignment",
  "Sales & Servicing Agreement and receivable sale cutoff schedule",
  "Repo agent's work order, dispatch, and chain-of-authorization",
] as const;
