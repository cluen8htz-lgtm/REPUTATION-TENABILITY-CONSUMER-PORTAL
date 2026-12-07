import { FileSearch, Landmark, ShieldCheck } from "lucide-react";

/** The three federal statutes behind the site: purpose summaries for Home and the sign-in page. */
export const FOUNDATION = [
  {
    icon: Landmark,
    title: "Informed Use of Credit",
    cite: "15 U.S.C. § 1601",
    text: "Promotes meaningful disclosure of credit terms so consumers can compare available credit, make informed decisions, and avoid the uninformed use of credit. It also addresses inaccurate and unfair credit-billing and credit-card practices.",
    message: "Understand the terms. Compare the costs. Make informed credit decisions.",
  },
  {
    icon: FileSearch,
    title: "Accuracy and Fairness in Credit Reporting",
    cite: "15 U.S.C. § 1681",
    text: "Recognizes that the banking system depends upon fair and accurate credit reporting. It calls for reasonable procedures concerning the confidentiality, accuracy, relevancy, and proper use of consumer information, with fairness, impartiality, and respect for consumer privacy.",
    message: "Review the record. Address inaccuracies. Expect fair treatment.",
  },
  {
    icon: ShieldCheck,
    title: "Protection From Abusive Debt Collection",
    cite: "15 U.S.C. § 1692",
    text: "Declares the purpose of eliminating abusive debt-collection practices and protecting consumers from conduct identified in the statute as abusive, deceptive, or unfair.",
    message: "Document the conduct. Understand your rights. Prepare your response.",
  },
] as const;
