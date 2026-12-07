/**
 * lawsuit.ts — debt-collection lawsuit breakdown: the answer-deadline rule of thumb per state and the script of the
 * client's personal breakdown video. Pure; shared by server and browser; unit-tested.
 *
 * Reputation Tenability is not a law firm. Nothing here is legal advice: every deadline is an ESTIMATE that staff
 * must verify against the summons and the court's rules, and every statute named carries [VERIFY] / [CITE-CHECK]
 * for staff. The video tells the client what the papers say, what their options are, and when to talk to a lawyer.
 * It never says the client has a defense or a claim, and it never offers to file anything for them.
 */
import { BRAND } from "./portal";

export type LawsuitFacts = {
  plaintiff: string;
  defendant: string;
  court?: string | null;
  state: string;
  county?: string | null;
  caseNumber?: string | null;
  filedOn?: string | null;
  servedOn?: string | null;
  originalCreditor?: string | null;
  accountType?: string | null;
  chargeOffDate?: string | null;
  lastPaymentDate?: string | null;
  allegedBalance?: number | null;
  /** "small_claims" | "county" | "district" | "justice" | "superior" … as printed or chosen by staff. */
  courtLevel?: string | null;
};

/** Plaintiffs known as debt buyers (they bought the account from the original creditor). */
const DEBT_BUYERS = /\b(LVNV|MIDLAND (FUNDING|CREDIT)|PORTFOLIO RECOVERY|CAVALRY|JEFFERSON CAPITAL|CROWN ASSET|VELOCITY INVESTMENTS|UNIFUND|ENCORE CAPITAL|ASSET ACCEPTANCE|SHERMAN ORIGINATOR|RESURGENT|ABSOLUTE RESOLUTIONS|PALISADES|NCB MANAGEMENT|ATLANTIC CREDIT)\b/i;
export const isDebtBuyer = (plaintiff: string) => DEBT_BUYERS.test(plaintiff);

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d; };
const rollWeekend = (d: Date) => { while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1); return d; };
const VERIFY = "Estimate only. Staff must verify it against the summons and the court's rules (holidays and the way the papers were served can change it).";

export type AnswerEstimate = { date: string | null; rule: string; cite: string; note: string };

/**
 * The general answer-deadline rule for a debt-collection suit, and an estimated date from the service date.
 * Weekends roll to Monday; court holidays are not counted here (hence "verify").
 */
export function answerEstimate(f: Pick<LawsuitFacts, "state" | "servedOn" | "courtLevel">): AnswerEstimate {
  const served = f.servedOn && /^\d{4}-\d{2}-\d{2}$/.test(f.servedOn) ? f.servedOn : null;
  const level = (f.courtLevel ?? "").toLowerCase();
  switch (f.state) {
    case "FL":
      if (level === "small_claims") return { date: null, rule: "Florida small claims: the summons / notice to appear sets a pretrial conference date. Go on that date; a written answer may not be required.", cite: "Fla. Sm. Cl. R. 7.090, 7.135 [VERIFY]", note: VERIFY };
      return { date: served ? iso(rollWeekend(addDays(served, 20))) : null, rule: "Florida: a written answer is generally due 20 days after service.", cite: "Fla. R. Civ. P. 1.140(a)(1); Fla. R. Gen. Prac. & Jud. Admin. 2.514 [VERIFY]", note: VERIFY };
    case "CA":
      return { date: served ? iso(rollWeekend(addDays(served, 30))) : null, rule: "California: a response is generally due 30 days after personal service (substituted or mailed service adds time).", cite: "Cal. Code Civ. Proc. §§ 412.20(a)(3), 415.20, 12a [VERIFY]", note: VERIFY };
    case "TX": {
      if (level === "justice") return { date: served ? iso(rollWeekend(addDays(served, 14))) : null, rule: "Texas justice court: an answer is generally due by the end of the 14th day after service.", cite: "Tex. R. Civ. P. 502.5 [VERIFY]", note: VERIFY };
      if (!served) return { date: null, rule: "Texas county or district court: an answer is generally due by 10:00 a.m. on the Monday next after 20 days from service.", cite: "Tex. R. Civ. P. 99(b) [VERIFY]", note: VERIFY };
      const d = addDays(served, 20);
      do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() !== 1);
      return { date: iso(d), rule: "Texas county or district court: an answer is generally due by 10:00 a.m. on the Monday next after 20 days from service.", cite: "Tex. R. Civ. P. 99(b) [VERIFY]", note: VERIFY };
    }
    default:
      return { date: null, rule: "Check the summons: it states how many days the defendant has to respond.", cite: "[VERIFY]", note: VERIFY };
  }
}

const money = (n?: number | null) => (n == null ? null : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const longDate = (d?: string | null) => {
  if (!d) return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(d);
  if (!m) return d;
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return m[3] ? `${months[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : `${months[Number(m[2]) - 1]} ${m[1]}`;
};

/** Counterclaim statutes to raise with a consumer attorney, by state (staff tags; never stated as a claim the client has). */
const STATE_ACT: Record<string, { name: string; cite: string }> = {
  FL: { name: "the Florida Consumer Collection Practices Act", cite: "Fla. Stat. §§ 559.72, 559.77 [CITE-CHECK]" },
  CA: { name: "California's Rosenthal Fair Debt Collection Practices Act", cite: "Cal. Civ. Code §§ 1788.17, 1788.30 [CITE-CHECK]" },
  TX: { name: "the Texas Debt Collection Act", cite: "Tex. Fin. Code §§ 392.301–392.304, 392.403 [CITE-CHECK]" },
};

export type Scene = { key: string; heading: string; lines: string[]; narration: string; staffCites?: string[] };

export const VIDEO_DISCLAIMER = "Reputation Tenability is not a law firm and does not give legal advice. This video explains your papers in general terms. For advice about your case, talk to a licensed attorney.";

/**
 * The client's personal breakdown video: 8 short scenes, each with on-screen lines and the narration read aloud.
 * Unknown facts are said plainly ("not stated on the papers we have") and never guessed.
 */
export function breakdownScript(f: LawsuitFacts, firstName?: string | null): Scene[] {
  const hi = firstName?.trim() ? `${firstName.trim()}, ` : "";
  const buyer = isDebtBuyer(f.plaintiff);
  const est = answerEstimate(f);
  const act = STATE_ACT[f.state];
  const balance = money(f.allegedBalance);
  const creditor = f.originalCreditor?.trim() || null;
  const unknown = "not stated on the papers we have";
  return [
    {
      key: "welcome", heading: `Sued by ${f.plaintiff}? Here is what it means.`,
      lines: [balance ? `${balance} claimed` : "", est.date ? `Respond by about ${longDate(est.date)} (estimate)` : "Your response deadline is on the summons", `${f.plaintiff} v. ${f.defendant}`, "A plain-language breakdown from Reputation Tenability"].filter(Boolean),
      narration: `${hi}this short video walks through the debt-collection lawsuit filed against you by ${f.plaintiff}: what the papers say, the deadline to watch, your options, and how Reputation Tenability can help you stay organized. ${VIDEO_DISCLAIMER}`,
    },
    {
      key: "case", heading: "The case",
      lines: [`Plaintiff: ${f.plaintiff}`, `Defendant: ${f.defendant}`, `Court: ${f.court ?? unknown}`, `Case number: ${f.caseNumber ?? unknown}`, `Filed: ${longDate(f.filedOn) ?? unknown}`, `Served on you: ${longDate(f.servedOn) ?? unknown}`],
      narration: `${f.plaintiff} filed this case${f.court ? ` in ${f.court}` : ""}${f.filedOn ? ` on ${longDate(f.filedOn)}` : ""}.${f.caseNumber ? ` The case number is ${f.caseNumber}.` : ""} ${f.servedOn ? `Our records show you were served on ${longDate(f.servedOn)}. The service date matters because your response deadline counts from it.` : "We do not have the date you were served yet. That date matters because your response deadline counts from it, so send us the summons or the proof of service."}`,
    },
    {
      key: "claim", heading: "What they say you owe",
      lines: [`Amount claimed: ${balance ?? unknown}`, `Original creditor: ${creditor ?? unknown}`, `Account type: ${f.accountType ?? unknown}`, `Charge-off date: ${longDate(f.chargeOffDate) ?? unknown}`, `Last payment: ${longDate(f.lastPaymentDate) ?? unknown}`],
      narration: `The complaint claims ${balance ? `a balance of ${balance}` : "a balance we could not find on the papers"}${creditor ? ` on an account that started with ${creditor}` : ""}${f.accountType ? `, described as a ${f.accountType}` : ""}. ${buyer ? `${f.plaintiff} is a debt buyer: it says it bought this account. A debt buyer generally has to prove that it owns the account and that the amount is right.` : "The plaintiff has to prove the debt and the amount."} ${f.chargeOffDate || f.lastPaymentDate ? "The charge-off and last payment dates help show how old the debt is." : "The charge-off date and your last payment date help show how old the debt is, so look for them on your statements."}`,
    },
    {
      key: "deadline", heading: "Your deadline",
      lines: [est.date ? `Estimated response date: ${longDate(est.date)}` : "Response date: check your summons", est.rule, "Missing it can lead to a default judgment"],
      narration: `${est.rule} ${est.date ? `Based on the service date we have, our estimate is ${longDate(est.date)}. That is an estimate: confirm the exact date on your summons or with the court clerk.` : "Look at your summons for the exact deadline, or ask the court clerk."} If no response is filed in time, the court can enter a default judgment, which can lead to wage garnishment or a bank levy. Please do not ignore these papers.`,
      staffCites: [est.cite, est.note],
    },
    {
      key: "options", heading: "Your options",
      lines: ["File a written response (answer) by the deadline", "Questions to ask: is the debt yours, is the amount right, can the plaintiff prove it owns the account, is it too old to sue on?", "Talk to the plaintiff about settlement — in writing", "Talk to a licensed attorney or legal aid"],
      narration: `You have choices. Most people in your position file a written response, called an answer, by the deadline. When reviewing the complaint, people commonly ask: is this my debt, is the amount correct, ${buyer ? "can the debt buyer prove it owns the account, " : ""}and is the debt too old to be sued on in your state. Some people settle, and settlement offers are best made in writing. A licensed attorney or a legal aid office can tell you which of these fits your case.`,
      staffCites: ["Statute of limitations periods vary by state and account type [VERIFY]"],
    },
    {
      key: "counterclaim", heading: "Possible counterclaims",
      lines: ["Fair Debt Collection Practices Act (federal)", act ? act.name : "Your state's consumer collection law", "Deadlines to bring these claims can be short", "Many consumer attorneys take these cases: the law can make the collector pay attorney fees"],
      narration: `If a debt collector broke the rules while collecting, for example by misstating the amount owed or using false or misleading statements, you may have claims of your own under the federal Fair Debt Collection Practices Act${act ? ` and ${act.name}` : ""}. A claim like that can sometimes be raised in the same case as a counterclaim. The time limit to bring these claims can be as short as one year, so ask about it early. Whether you have a claim is a legal question for an attorney. Many consumer attorneys handle these cases because the law can make the collector pay the attorney's fees if you win.`,
      staffCites: ["15 U.S.C. §§ 1692e, 1692f, 1692k (one-year limit, § 1692k(d)) [CITE-CHECK]", ...(act ? [act.cite] : [])],
    },
    {
      key: "help", heading: "Why clients work with Reputation Tenability",
      lines: ["Your summons, complaint and proof of service in one secure file", "Deadline and court-filing tracking, so nothing slips", "Your statements and payment records gathered for you", "A credit report audit for this account", "Drafts for you to review and sign", "A list of consumer attorneys and legal aid offices"],
      narration: `This is where Reputation Tenability comes in. Getting sued is stressful, and you do not have to sort through it alone. We put your summons, complaint and proof of service in one secure file, track your deadlines and every new court filing so nothing slips, gather your statements and payment records, and audit your credit reports for how this account is being reported. We prepare drafts for you to review and decide on yourself, and we share a list of consumer attorneys and legal aid offices. We are not a law firm: we do not represent you in court and we do not file papers for you. We keep you organized and on time.`,
    },
    {
      key: "next", heading: "Let's get started",
      lines: ["Tap \u201cYes, help me with my lawsuit\u201d below", `Or call or text ${BRAND.phone}`, "Upload any papers you have not sent us", est.date ? `Your estimated deadline: ${longDate(est.date)}` : "Confirm your deadline on the summons"],
      narration: `${hi}the clock is already running on this case, so let's get started today. Tap the button below that says yes, help me with my lawsuit, or call or text us at ${BRAND.phone.split("").join(" ").replace(/ - /g, ", ")}. Upload any court papers you have not sent us yet, and if you want legal advice, contact a consumer attorney or legal aid office before your deadline. ${VIDEO_DISCLAIMER}`,
    },
  ];
}

/**
 * The portal's general promotional video, for a signed-in client with no lawsuit entered yet. Same rules: no promised
 * results, no legal advice, no offer to file or represent.
 */
export function promoScript(firstName?: string | null): Scene[] {
  const hi = firstName?.trim() ? `${firstName.trim()}, ` : "";
  return [
    { key: "hook", heading: "Sued by a debt collector? Don't ignore it.", lines: ["LVNV, Midland, Portfolio Recovery and other debt buyers sue thousands of people a year", "Missing the deadline can mean a default judgment", "Here is how we help"],
      narration: `${hi}if a debt collector or debt buyer like LVNV Funding, Midland or Portfolio Recovery has sued you, do not ignore the papers. If no response is filed in time, the court can enter a default judgment, which can lead to wage garnishment or a bank levy. ${VIDEO_DISCLAIMER}` },
    { key: "papers", heading: "Send us your papers", lines: ["The summons", "The complaint", "The proof of service", "Any letters from the collector"],
      narration: "Start by uploading your summons, the complaint, and the proof of service if you have it, plus any letters from the collector. Upload them in Client intake, or snap photos with the scanner." },
    { key: "breakdown", heading: "Get your personal breakdown", lines: ["Who is suing you and for how much", "Your estimated response deadline", "Your options, in plain language", "Questions to raise with a consumer attorney"],
      narration: "Once we have your papers, our team builds your personal lawsuit breakdown: who is suing you and for how much, your estimated response deadline, your options in plain language, and the questions to raise with a consumer attorney, including whether the collector broke the rules." },
    { key: "help", heading: "Stay organized and on time", lines: ["Deadline and court-filing tracking", "Statements and payment records gathered", "Credit report audit for the account", "Drafts for you to review and sign"],
      narration: "We track your deadlines and court filings, gather your records, audit your credit reports for the account, and prepare drafts for you to review and decide on yourself. We are not a law firm: we do not represent you in court and we do not file papers for you." },
    { key: "next", heading: "Let's get started", lines: ["Upload your papers in Client intake", `Or call or text ${BRAND.phone}`],
      narration: `Get started today. Upload your court papers in Client intake, or call or text us at ${BRAND.phone.split("").join(" ").replace(/ - /g, ", ")}. ${VIDEO_DISCLAIMER}` },
  ];
}

/** Seconds a scene stays on screen in the saved video (about 2.6 spoken words a second, never under 6 s). */
export const sceneSeconds = (s: Scene) => Math.max(6, Math.round(s.narration.split(/\s+/).length / 2.6));
