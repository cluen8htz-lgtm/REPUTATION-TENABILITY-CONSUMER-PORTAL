import { Car, FileSearch, Gavel, Landmark, Receipt, type LucideIcon } from "lucide-react";

export type ServiceSlug = "credit-report-audit" | "debt-collection-lawsuits" | "billing-errors" | "disputes" | "repossession";

export type Service = {
  slug: ServiceSlug;
  name: string;
  icon: LucideIcon;
  /** One line for cards and the menu. */
  short: string;
  eyebrow: string;
  heading: string;
  /** The part of the heading shown in gold. */
  accent: string;
  lede: string;
  /** Three quick facts under the hero. */
  glance: Array<{ label: string; value: string }>;
  forWho: string[];
  included: Array<{ title: string; text: string }>;
  steps: Array<{ title: string; text: string }>;
  laws: Array<{ cite: string; title: string; text: string }>;
  /** What we do not do: shown plainly on every page. */
  limits: string[];
  faqs: Array<{ q: string; a: string }>;
};

/**
 * The public service pages (/services/:slug). Plain-language education only:
 * no promised results, no legal advice, and the not-a-law-firm line on every page.
 */
export const SERVICES: Service[] = [
  {
    slug: "credit-report-audit",
    name: "Credit report audit",
    icon: FileSearch,
    short: "Every account on all three reports, checked field by field against the reporting rules.",
    eyebrow: "Credit Report Audit",
    heading: "Know exactly what your credit report says,",
    accent: "and what it should say.",
    lede: "We review your Experian, Equifax and TransUnion reports account by account, compare the fields the creditors reported against the industry reporting format, and show you every finding with the rule it comes from. Then we prepare dispute letters for you to review and sign.",
    glance: [
      { label: "Reports reviewed", value: "All 3 bureaus" },
      { label: "Every finding", value: "Tied to a rule" },
      { label: "You stay in control", value: "You sign every letter" },
    ],
    forWho: [
      "Accounts you do not recognize, or accounts reported twice",
      "Late payments, balances or dates that do not match your records",
      "Collections that keep reappearing or show the wrong creditor",
      "Anyone preparing to apply for a mortgage, car loan or lease who wants a clean, accurate file",
    ],
    included: [
      { title: "Three-bureau review", text: "Each tradeline on each report, side by side, so differences between the bureaus stand out." },
      { title: "Reporting-format check", text: "Account status, payment history, dates and balances checked against the Metro 2® reporting format creditors use." },
      { title: "Findings you can read", text: "A plain-language list of what looks wrong, why, and the statute or reporting rule behind it." },
      { title: "Dispute letters drafted", text: "Bureau and furnisher letters prepared from your findings, for you to review, sign and send." },
      { title: "Mail and response tracking", text: "Certified-mail numbers, delivery dates and every reply logged in your client portal." },
      { title: "Follow-up plan", text: "When a reply comes back, we review it with you and organize the next step." },
    ],
    steps: [
      { title: "Upload your reports", text: "Sign up, then upload your three reports (or photos of them) in the secure client portal." },
      { title: "We audit every account", text: "Our team reviews each account and records findings with the rule each one comes from." },
      { title: "You review the findings", text: "We walk you through what we found and which items are worth disputing." },
      { title: "Letters go out, replies come in", text: "You sign the letters; we track delivery, the response window and every reply." },
    ],
    laws: [
      { cite: "15 U.S.C. § 1681e(b)", title: "Maximum possible accuracy", text: "Credit bureaus must follow reasonable procedures to assure maximum possible accuracy of the information in your report." },
      { cite: "15 U.S.C. § 1681i", title: "Your right to dispute", text: "When you dispute information, the bureau must generally conduct a reasonable reinvestigation, usually within 30 days." },
      { cite: "15 U.S.C. § 1681s-2", title: "Duties of furnishers", text: "Banks, lenders and collectors that report to the bureaus must investigate disputes the bureaus pass on to them." },
    ],
    limits: [
      "We never promise deletions or a higher credit score. Accurate negative information can legally stay on a report.",
      "We do not create new credit identities or advise anyone to dispute information they know is accurate.",
    ],
    faqs: [
      { q: "Will this raise my credit score?", a: "No one can honestly promise that. An audit finds information that may be inaccurate or incomplete. What the bureaus and creditors do with a dispute is up to them, and accurate information can stay." },
      { q: "Do I need all three reports?", a: "It helps. Creditors do not always report to all three bureaus, and they often report differently to each one. You can get free reports from all three bureaus through AnnualCreditReport.com." },
      { q: "Who sends the letters?", a: "You do. We prepare them for your review and signature, and we track delivery and responses in your portal." },
      { q: "How long does a dispute take?", a: "Bureaus generally have 30 days to reinvestigate after they receive a dispute, and sometimes longer. We track each response window for you." },
    ],
  },
  {
    slug: "debt-collection-lawsuits",
    name: "Debt-collection lawsuits",
    icon: Landmark,
    short: "Sued by a debt collector? Get your papers organized and your deadline in front of you.",
    eyebrow: "Debt-Collection Lawsuits",
    heading: "Sued by a debt collector?",
    accent: "Don't face the papers alone.",
    lede: "A summons comes with a deadline. We help you organize the complaint, summons and proof of service, see your estimated response date, and understand in plain language what the papers say, with a personal breakdown video in your client portal. When you need a lawyer, we help you find one.",
    glance: [
      { label: "Deadline", value: "Front and center" },
      { label: "Your case", value: "In plain language" },
      { label: "Attorney referrals", value: "When you need one" },
    ],
    forWho: [
      "You were served with a summons and complaint by a debt buyer or collection law firm",
      "You found out about a case online or by mail and are not sure if you were served",
      "You have court papers and do not know what they mean or what comes next",
      "You want your papers, dates and letters in one place before you talk to an attorney",
    ],
    included: [
      { title: "Papers organized", text: "Complaint, summons, proof of service and every later filing, labeled and filed as exhibits in your portal." },
      { title: "Estimated response date", text: "An estimate from the service date and your court's general rules, always to be checked against the summons." },
      { title: "Your breakdown video", text: "A short narrated video in your portal that walks through who sued you, what they claim and the dates that matter." },
      { title: "Facts in one place", text: "Plaintiff, original creditor, alleged balance, charge-off and last-payment dates pulled from the complaint." },
      { title: "Debt-collector conduct log", text: "Calls, letters and texts documented with dates, so nothing gets lost." },
      { title: "Attorney and legal-aid referrals", text: "Consumer attorneys and legal-aid organizations in your area, when your case calls for one." },
    ],
    steps: [
      { title: "Upload the papers", text: "Photograph or upload the summons, complaint and anything else you received." },
      { title: "We read and organize them", text: "Our team enters the case facts and builds your timeline and deadline estimate." },
      { title: "Watch your breakdown", text: "Your plain-language video appears in the client portal, under My lawsuit." },
      { title: "Choose your next step", text: "Tap Yes, help me, and we call you to talk through options and referrals." },
    ],
    laws: [
      { cite: "15 U.S.C. § 1692e", title: "No false or misleading statements", text: "Debt collectors may not misrepresent the amount, character or legal status of a debt." },
      { cite: "15 U.S.C. § 1692g", title: "Validation of debts", text: "Collectors must send a validation notice, and you have the right to dispute the debt in writing." },
      { cite: "15 U.S.C. § 1692i", title: "Where you can be sued", text: "A collector suing on a consumer debt generally must file where you signed the contract or where you live." },
    ],
    limits: [
      "We are not a law firm. We do not represent you in court, file papers for you or tell you how to answer the complaint.",
      "Every deadline we show is an estimate. The summons and the court's rules control. Talk to a licensed attorney about your case.",
    ],
    faqs: [
      { q: "Should I ignore the lawsuit?", a: "No. If no response is filed by the deadline, the court can enter a default judgment, which may lead to wage garnishment or a bank levy. Talk to a licensed attorney or legal-aid office right away." },
      { q: "How long do I have to respond?", a: "It depends on the state and the court. In many Florida county courts it is 20 days after service, in California it is generally 30 days. The summons usually states it. We show an estimate; the summons and the court's rules control." },
      { q: "The plaintiff is a company I never did business with.", a: "Debt buyers often purchase old accounts from the original bank. The complaint should name the original creditor. We pull that out so you can see the chain clearly." },
      { q: "Can you go to court for me?", a: "No. We are not a law firm. We organize your papers and facts and refer you to licensed attorneys and legal-aid organizations." },
    ],
  },
  {
    slug: "billing-errors",
    name: "Billing errors",
    icon: Receipt,
    short: "Credit-card statements screened line by line for billing errors, with the notice drafted.",
    eyebrow: "Billing Error Review",
    heading: "Charges that don't add up?",
    accent: "We read every line.",
    lede: "Upload your credit-card statements and each one becomes a labeled exhibit, screened against the Fair Credit Billing Act's billing-error rules. You get a marked-up copy that shows exactly where the problem is, and a billing-error notice drafted for you to send.",
    glance: [
      { label: "Statements", value: "Every line read" },
      { label: "Fair Credit Billing Act", value: "13 rule screen" },
      { label: "Notice", value: "Drafted for you" },
    ],
    forWho: [
      "Charges you did not make or did not authorize",
      "Payments or credits that were never applied",
      "Goods or services you paid for and never received",
      "Math errors, duplicate charges or fees that do not match your agreement",
    ],
    included: [
      { title: "Statement scanner", text: "Snap photos with your phone; each page is straightened and saved as a clean exhibit." },
      { title: "13-rule screen", text: "Each statement is checked against the Fair Credit Billing Act's billing-error categories." },
      { title: "Marked-up exhibits", text: "Red triangles at the summary fields and brackets under line items show exactly what is in question." },
      { title: "Billing-error notice", text: "A written notice drafted to the creditor's billing-inquiry address, for you to sign." },
      { title: "Deadline tracking", text: "The 60-day notice window and the creditor's response deadlines tracked in your portal." },
      { title: "Evidence log", text: "Receipts, emails and call notes filed alongside each disputed charge." },
    ],
    steps: [
      { title: "Scan your statements", text: "Use the scanner in the portal or upload PDF statements." },
      { title: "We screen every line", text: "Our team runs the 13-rule screen and marks up what we find." },
      { title: "Review the marked copy", text: "You see each finding on the statement itself, with the rule behind it." },
      { title: "Send the notice", text: "Sign the drafted notice; we track the creditor's response windows." },
    ],
    laws: [
      { cite: "15 U.S.C. § 1666", title: "Correction of billing errors", text: "Send written notice within 60 days after the first statement showing the error. The creditor must acknowledge within 30 days and resolve it within two billing cycles (no more than 90 days)." },
      { cite: "15 U.S.C. § 1666a", title: "Protection while it's resolved", text: "While a billing error is being resolved, the creditor may not report the disputed amount as delinquent." },
      { cite: "12 C.F.R. § 1026.13", title: "Regulation Z", text: "The federal rule that spells out what counts as a billing error and the creditor's investigation duties." },
    ],
    limits: [
      "We do not guarantee that a creditor will remove a charge. The creditor investigates and decides.",
      "Notices must be sent on time. The 60-day window starts when the statement was sent, not when you noticed the charge.",
    ],
    faqs: [
      { q: "Can't I just call the card company?", a: "You can, but a phone call alone may not trigger the Fair Credit Billing Act's protections. Those generally require a written notice sent to the billing-inquiry address within 60 days." },
      { q: "What counts as a billing error?", a: "Unauthorized charges, wrong amounts, charges for goods or services you did not accept or receive, payments not credited, math errors and statements sent to the wrong address, among others." },
      { q: "Do I have to pay the disputed amount meanwhile?", a: "Generally you do not have to pay the disputed amount while it is being investigated, but you must pay the parts of the bill that are not in dispute." },
    ],
  },
  {
    slug: "disputes",
    name: "Disputes",
    icon: Gavel,
    short: "Bureau, furnisher and debt-validation disputes drafted, sent and tracked to the last reply.",
    eyebrow: "Dispute Center",
    heading: "Every dispute drafted, sent",
    accent: "and tracked to the last reply.",
    lede: "Disputes are won or lost on paperwork: the right letter, to the right address, on time, with proof it arrived. Our Dispute Center keeps every bureau dispute, furnisher dispute and debt-validation request in one timeline, so nothing slips.",
    glance: [
      { label: "Bureaus and furnishers", value: "One timeline" },
      { label: "Proof of mailing", value: "Logged" },
      { label: "Response windows", value: "Tracked" },
    ],
    forWho: [
      "You disputed before and never heard back, or got a form reply",
      "A collector contacted you and you want the debt validated in writing",
      "You need a clean paper trail before talking to an attorney",
      "You are juggling several disputes with different companies",
    ],
    included: [
      { title: "Bureau disputes", text: "Letters to Experian, Equifax and TransUnion, built from your audit findings." },
      { title: "Direct furnisher disputes", text: "Letters to the bank, lender or collector that reported the information." },
      { title: "Debt-validation requests", text: "Written requests under the Fair Debt Collection Practices Act, timed to the validation window." },
      { title: "Proof-of-service log", text: "Certified-mail numbers, receipts and delivery dates saved with each letter." },
      { title: "Reply review", text: "Each response is read, summarized and matched to the dispute it answers." },
      { title: "Complaint preparation", text: "If a company ignores you, we help you organize a complaint to the CFPB or your state regulator." },
    ],
    steps: [
      { title: "Pick what to dispute", text: "Start from your audit findings or a collection letter you received." },
      { title: "Review your letters", text: "We draft each letter; you read, approve and sign." },
      { title: "Mail with proof", text: "Send by certified mail; the receipt and tracking go into your file." },
      { title: "Track every reply", text: "Response windows count down in your portal and each reply is reviewed." },
    ],
    laws: [
      { cite: "15 U.S.C. § 1681i", title: "Bureau reinvestigation", text: "The bureau must generally reinvestigate a dispute within 30 days and send you the results." },
      { cite: "15 U.S.C. § 1681s-2(a)(8)", title: "Direct disputes", text: "In many cases you can dispute directly with the company that furnished the information." },
      { cite: "15 U.S.C. § 1692g(b)", title: "Debt validation", text: "If you dispute in writing within the validation period, the collector must pause collection until it mails verification." },
    ],
    limits: [
      "We only dispute information you believe is inaccurate or incomplete. We never file frivolous disputes.",
      "Companies decide the outcome of a dispute. We cannot promise any result.",
    ],
    faqs: [
      { q: "Why certified mail instead of an online dispute?", a: "Online forms often limit what you can say and attach. Certified mail gives you proof of what you sent and when it arrived, which matters if you ever need to escalate." },
      { q: "What is debt validation?", a: "A written request asking a collector to verify the debt. If you send it within the validation period, the collector must stop collecting until it mails verification." },
      { q: "What happens if they don't respond?", a: "We note the missed window and help you organize a complaint to the CFPB or your state regulator, and refer you to a consumer attorney when appropriate." },
    ],
  },
  {
    slug: "repossession",
    name: "Repossession",
    icon: Car,
    short: "Vehicle repossession files reviewed: contract, notices, title and the sale that followed.",
    eyebrow: "Repossession Review",
    heading: "Your car was repossessed.",
    accent: "Let's look at every notice.",
    lede: "After a repossession, the lender has to follow rules about notices, your right to get the car back, and how it sells the car. We organize your contract, every notice, the title and the lien filings, and screen them for notice, redemption, breach-of-peace and deficiency issues under Florida and California law.",
    glance: [
      { label: "States", value: "Florida and California" },
      { label: "Every notice", value: "Dated and checked" },
      { label: "Deficiency claims", value: "Reviewed" },
    ],
    forWho: [
      "Your vehicle was taken and you received notices you do not understand",
      "You received a bill for a deficiency after the car was sold",
      "The repossession happened at night, on a locked property, or over your objection",
      "You want to know whether you can still redeem or reinstate",
    ],
    included: [
      { title: "Contract review", text: "Your retail installment contract organized and its key terms pulled out." },
      { title: "Notice timeline", text: "Each notice dated and checked against the notice rules for your state." },
      { title: "Title and lien filings", text: "Title history and UCC-1 filings gathered so the chain of ownership is clear." },
      { title: "Sale and deficiency screen", text: "How and when the car was sold, and how any deficiency was calculated." },
      { title: "Breach-of-peace notes", text: "Your account of how the repossession happened, documented while it is fresh." },
      { title: "Securitization records", text: "Where a loan sits in a trust, the public SEC filings are gathered for your file." },
    ],
    steps: [
      { title: "Upload what you have", text: "Contract, notices, letters, photos and anything about the sale." },
      { title: "We build the timeline", text: "Each document is dated and placed in order, from default to sale." },
      { title: "We screen the notices", text: "Notice, redemption, breach-of-peace and deficiency issues are flagged." },
      { title: "Review with our team", text: "We walk through the findings and refer you to an attorney when it calls for one." },
    ],
    laws: [
      { cite: "UCC § 9-609", title: "No breach of the peace", text: "A lender may repossess without going to court only if it can do so without breaching the peace." },
      { cite: "UCC §§ 9-611 – 9-614", title: "Notice before sale", text: "Before selling the car, the lender must send a notice of disposition with required information." },
      { cite: "UCC § 9-623", title: "Right to redeem", text: "You may redeem the vehicle before it is sold by paying what the law requires. California adds rules under the Rees-Levering Act." },
    ],
    limits: [
      "We are not a law firm and do not give legal advice about recovering your vehicle or defending a deficiency claim.",
      "Redemption and reinstatement windows are short. Contact a licensed attorney right away if you want the car back.",
    ],
    faqs: [
      { q: "Can I get my car back?", a: "Possibly. Both states give you a right to redeem before the car is sold, and California also has reinstatement rules. The windows are short, so act quickly and talk to an attorney." },
      { q: "Why do I owe money after they sold the car?", a: "If the sale price did not cover the balance and costs, the lender may claim a deficiency. The sale must be commercially reasonable and the notices proper, which is why we review them." },
      { q: "What is breach of the peace?", a: "Generally, a repossession over your objection, by breaking into a locked garage or with police help without a court order can cross the line. Write down exactly what happened as soon as you can." },
    ],
  },
];

export const serviceBySlug = (slug: string | undefined) => SERVICES.find((s) => s.slug === slug);
