/**
 * 15 U.S.C. § 1681s-2(a)(7) — notice of furnishing negative information.
 *
 * One source for the proof demand used by the Metro 2 audit's furnisher letters and the Dispute Center's furnisher
 * letters: each statutory element of the notice, and what follows under § 1681s-2(b)(1)(E) when the furnisher cannot
 * prove it. The duty is on the financial institution that extended the credit, so collectors and debt buyers do not
 * get this demand.
 */

/** Each element of the notice the furnisher must prove, with its authority. */
export const A7_PROOF_DEMANDS: string[] = [
  "Whether you are a financial institution (15 U.S.C. § 6809) that extended this credit and regularly furnishes information to consumer reporting agencies (§ 1681s-2(a)(7)(A)(i)). If another institution extended it, identify that institution.",
  "A complete copy of the written notice of negative information you provided to me (§ 1681s-2(a)(7)(A)(i)), and the document it was on or with: a notice of default, a billing statement, or other material (§ 1681s-2(a)(7)(C)(i)).",
  "The date you first furnished negative information on this account to each consumer reporting agency, listed by agency, and the negative information you furnished.",
  "The date you provided the notice, showing it was provided before, or no later than 30 days after, the date you first furnished negative information (§ 1681s-2(a)(7)(B)(i)).",
  "If the notice was provided before you furnished negative information: proof it was not part of the account-opening disclosures under 15 U.S.C. § 1637(a) (§ 1681s-2(a)(7)(B)(ii)).",
  "Proof the notice was clear and conspicuous (§ 1681s-2(a)(7)(C)(ii)), and whether you used the model notice in 12 C.F.R. Part 1022, Appendix B.",
  "How it was delivered: the method, the mailing address or email address used, and proof of mailing or delivery. If it was delivered electronically, the record of my consent to electronic delivery.",
  "Your written policies and procedures for providing this notice.",
];

/** Staff must confirm the authority before mailing; the bracket keeps the letter from going out as final. */
export const A7_UNVERIFIABLE_CITE_CHECK = "[CITE-CHECK: confirm authority that a furnisher that cannot produce the § 1681s-2(a)(7) notice cannot verify the negative item under § 1681s-2(b)(1)(E). Delete this line before mailing.]";

/** What follows when the furnisher cannot prove the notice. */
export const A7_UNVERIFIABLE: string[] = [
  "If you cannot produce this proof, the negative information you report on this account cannot be verified. When a consumer reporting agency forwards my dispute, 15 U.S.C. § 1681s-2(b)(1)(E) requires that an item of information found to be inaccurate or incomplete, or that cannot be verified, be promptly (i) modified, (ii) deleted, or (iii) permanently blocked from reporting. I demand that you delete it and notify every consumer reporting agency you furnished it to.",
  A7_UNVERIFIABLE_CITE_CHECK,
];

/** The numbered demand, ready to drop into a letter. */
export const a7DemandBlock = (indent = ""): string[] => [
  `${indent}Produce proof of every element of the notice of negative information required by 15 U.S.C. § 1681s-2(a)(7):`,
  ...A7_PROOF_DEMANDS.map((x, i) => `${indent}  ${String.fromCharCode(97 + i)}. ${x}`),
  "",
  ...A7_UNVERIFIABLE.map((x) => `${indent}${x}`),
];

/** The elements in the third person ("it" = the creditor), for letters to a bureau and for regulator complaints. */
export const A7_ELEMENTS: string[] = [
  "that it is a financial institution (15 U.S.C. § 6809) that extended this credit (§ 1681s-2(a)(7)(A)(i));",
  "a complete copy of the written notice, and the document it was on or with: a notice of default, a billing statement, or other material (§ 1681s-2(a)(7)(A)(i), (C)(i));",
  "the date it first furnished negative information on this account to each consumer reporting agency;",
  "the date it provided the notice, before or no later than 30 days after that date (§ 1681s-2(a)(7)(B)(i));",
  "if provided in advance, proof it was not part of the account-opening disclosures under 15 U.S.C. § 1637(a) (§ 1681s-2(a)(7)(B)(ii));",
  "proof it was clear and conspicuous (§ 1681s-2(a)(7)(C)(ii)), and whether it used the model notice in 12 C.F.R. Part 1022, Appendix B;",
  "how it was delivered: the method, the address used, and proof of mailing or delivery.",
];

/** Staff must confirm the authority before mailing; the bracket keeps the letter from going out as final. */
export const A7_BUREAU_CITE_CHECK = "[CITE-CHECK: confirm authority that a furnisher's failure to produce the § 1681s-2(a)(7) notice means the item cannot be verified under § 1681i(a)(5)(A). Delete this line before mailing.]";

/**
 * The same demand, for a letter to a consumer reporting agency: the agency asks each creditor that furnished a negative
 * item for proof of the notice as part of its reinvestigation. [furnishers] are the creditors named in the letter.
 */
export const a7BureauBlock = (furnishers: string[], indent = ""): string[] => [
  `${indent}NOTICE OF NEGATIVE INFORMATION (15 U.S.C. § 1681s-2(a)(7)) — ${furnishers.join("; ")}`,
  `${indent}I never received the written notice that each of these creditors had to give me before, or no later than 30 days after, it first furnished negative information to you. In your reinvestigation under § 1681i(a)(1)(A), obtain from each creditor and send me proof of every element of that notice:`,
  ...A7_ELEMENTS.map((x, i) => `${indent}  ${String.fromCharCode(97 + i)}. ${x}`),
  "",
  `${indent}If a creditor cannot produce this proof, the negative information it reports cannot be verified, and 15 U.S.C. § 1681i(a)(5)(A) requires you to promptly delete that item or modify it, as appropriate, and notify the creditor. A "verified" result without this proof is not a reasonable reinvestigation.`,
  `${indent}${A7_BUREAU_CITE_CHECK}`,
];
