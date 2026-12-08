/**
 * disputes.ts — Dispute Center (workspace Stage 03, FCRA & Metro 2 specialist). Pure; shared by server and browser;
 * unit-tested.
 *
 *   Doctrine 1  bureau-first: a dated report pull, then a written dispute to EACH of Experian, Equifax and TransUnion,
 *               then a result. Furnisher letters unlock only after that cycle is complete.
 *   Doctrine 2  be specific: every disputed item names the field, what is reported, what is correct and why.
 *   Doctrine 3  every violation is its own row (suggested here, accepted into the violation log by the client).
 *   Playbooks   1 late payments · 2 charge-off · 3 foreclosure · 4 collection — § 1681s-2(a)(7) notice demands
 *   Rules       30-day clock on every letter; furnisher silence at day 30 → violation row + escalation letter;
 *               every 1099-C cross-checked against DOFD, balance and the § 1681c(c) purge date.
 *   Gate        a human approves each packet before it is mailed (it is then logged in Proof of service).
 *
 * Never invent facts: letters quote what the client entered; unknowns stay [BRACKETED].
 */
import { A7_BUREAU_CITE_CHECK, A7_ELEMENTS, A7_UNVERIFIABLE_CITE_CHECK, a7BureauBlock, a7DemandBlock } from "./a7";
import { addDays } from "./service";
import { noPrivateClaim } from "./evidence";
import { BUREAUS, BUREAU_ADDRESS, BUREAU_LABEL, type Bureau } from "./metro2";

export const PLAYBOOKS = ["late_payments", "charge_off", "foreclosure", "collection", "other"] as const;
export type Playbook = (typeof PLAYBOOKS)[number];
export const PLAYBOOK_LABEL: Record<Playbook, string> = {
  late_payments: "Playbook 1 · Late payments / payment history",
  charge_off: "Playbook 2 · Charge-off (status 97) + past due",
  foreclosure: "Playbook 3 · Foreclosure (status 94/95/89) + past due",
  collection: "Playbook 4 · Collection account (status 93) + past due",
  other: "Other inaccuracy",
};

export const DISPUTE_FIELDS = [
  "Account Status (17A)", "Payment Rating (17B)", "Payment History Profile (18)", "Special Comment (19)", "Compliance Condition Code (20)",
  "Current Balance (21)", "Amount Past Due (22)", "Date of Account Information (24)", "DOFD (25)", "Date Opened (10)", "Original creditor (K1)",
  "ECOA (37)", "Identity / mixed file", "Other",
] as const;

export const ROUND_KINDS = ["bureau", "furnisher_direct", "escalation"] as const;
export type RoundKind = (typeof ROUND_KINDS)[number];
export const ROUND_LABEL: Record<RoundKind, string> = { bureau: "Bureau dispute", furnisher_direct: "Furnisher direct dispute", escalation: "Furnisher escalation" };

export const RESULTS = ["pending", "deleted", "corrected", "verified", "no_response", "frivolous"] as const;
export type Result = (typeof RESULTS)[number];
export const RESULT_LABEL: Record<Result, string> = {
  pending: "Waiting for the result", deleted: "Deleted", corrected: "Corrected", verified: "Verified as accurate (no change)",
  no_response: "No response", frivolous: "Rejected as frivolous / irrelevant",
};

export type Item = { field: string; reported: string; correct: string; why: string };
export type Round = {
  id: number; kind: RoundKind; bureau: Bureau | null; approved: boolean; mailedDate: string | null; deliveredDate: string | null;
  extended: boolean; result: Result; resultDate: string | null; noticesProduced: boolean; docsProduced: boolean; trackingNumber?: string | null;
};
export type Dispute = {
  id: number; furnisher: string; accountLast4: string; playbook: Playbook; items: Item[]; reportPulledDate: string | null;
  form1099: "none" | "1099-C" | "1099-A" | null; form1099Date: string | null; form1099Amount: number | null;
  reportedBalance: number | null; dofd: string | null; furnisherAddress: string | null; acceptedKeys: string[];
};
export type Consumer = { name?: string | null; address?: string | null; ssnLast4?: string | null };

// ── Clocks ────────────────────────────────────────────────────────────────────

/** Days to respond, from delivery: bureaus 30 (+15 when the consumer sent new information during the period). */
export function roundClock(r: Round): { start: string | null; deadline: string | null; basis: string } {
  if (!r.deliveredDate) return { start: null, deadline: null, basis: "Log the delivery date (Proof of service) to start the clock." };
  if (r.kind === "bureau") {
    const days = r.extended ? 45 : 30;
    return { start: r.deliveredDate, deadline: addDays(r.deliveredDate, days), basis: `${days} days from receipt (15 U.S.C. § 1681i(a)(1)(A)${r.extended ? ", extended 15 days under § 1681i(a)(1)(B)" : ""})` };
  }
  if (r.kind === "furnisher_direct")
    return { start: r.deliveredDate, deadline: addDays(r.deliveredDate, 30), basis: "30 days from receipt (15 U.S.C. § 1681s-2(a)(8)(E); 12 C.F.R. § 1022.43(e))" };
  return { start: r.deliveredDate, deadline: addDays(r.deliveredDate, 30), basis: "30-day response window set in the escalation letter" };
}

export const isOverdue = (r: Round, today: string) => {
  const c = roundClock(r);
  return r.result === "pending" && !!c.deadline && c.deadline < today;
};

/** A bureau round is done when its result is logged or its clock ran out (silence is itself a result). */
const bureauDone = (r: Round, today: string) => r.result !== "pending" || isOverdue(r, today);

// ── Doctrine 1 gate ───────────────────────────────────────────────────────────

export function bureauGate(d: Dispute, rounds: Round[], today: string): { open: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!d.reportPulledDate) missing.push("Log the date of the credit report pull the dispute is based on.");
  for (const b of BUREAUS) {
    const r = rounds.find((x) => x.kind === "bureau" && x.bureau === b);
    if (!r || !r.mailedDate) missing.push(`Mail the ${BUREAU_LABEL[b]} dispute.`);
    else if (!bureauDone(r, today)) missing.push(`Wait for ${BUREAU_LABEL[b]}'s result${roundClock(r).deadline ? ` (due ${roundClock(r).deadline})` : " (log delivery to start its clock)"}.`);
  }
  return { open: missing.length === 0, missing };
}

/** Doctrine 2: an item is specific only when every part is filled in. */
export function vagueItems(d: Dispute): string[] {
  if (!d.items.length) return ["Add at least one disputed item."];
  return d.items.flatMap((it, i) => {
    const gaps = (["field", "reported", "correct", "why"] as const).filter((k) => !it[k]?.trim());
    return gaps.length ? [`Item ${i + 1}: fill in ${gaps.join(", ")}. Never write only "this is inaccurate".`] : [];
  });
}

// ── 1099-C cross-check ────────────────────────────────────────────────────────

function addYears(iso: string, years: number) {
  const [y, m, dd] = iso.split("-").map(Number);
  return new Date(Date.UTC(y + years, m - 1, dd)).toISOString().slice(0, 10);
}

export type Suggestion = { key: string; date: string; defendant: string; statute: string; basis: string };

export function crossCheck1099(d: Dispute): { notes: string[]; suggestions: Suggestion[] } {
  const notes: string[] = [];
  const suggestions: Suggestion[] = [];
  const who = d.furnisher;
  if (d.dofd) notes.push(`Purge date: bureaus usually remove the item 7 years after the DOFD (${addYears(d.dofd, 7)}); the statutory outer limit is DOFD + 180 days + 7 years (${addYears(addDays(d.dofd, 180), 7)}) (15 U.S.C. § 1681c(a)(4), (c)).`);
  if (d.playbook !== "charge_off" && d.playbook !== "foreclosure") return { notes, suggestions };
  if (!d.form1099 || d.form1099 === "none") {
    notes.push("No 1099-C or 1099-A received yet: ask for it. If one was issued, its date and amount are evidence to check against the reporting; not receiving one does not by itself make the charge-off or foreclosure reporting wrong.");
    return { notes, suggestions };
  }
  if (d.form1099Date && d.dofd && d.form1099Date < d.dofd) {
    notes.push(`The ${d.form1099} date ${d.form1099Date} is before the reported DOFD ${d.dofd}. A 1099-C or 1099-A is normally issued after the account goes delinquent, so one of the two dates is likely wrong.`);
    suggestions.push({ key: "1099-dofd", date: d.reportPulledDate ?? d.form1099Date, defendant: who, statute: "15 U.S.C. § 1681s-2(a)(1)(A)", basis: `${who} …${d.accountLast4}: reported DOFD ${d.dofd} is after its own ${d.form1099} date ${d.form1099Date}; the reported DOFD appears inaccurate [VERIFY].` });
  }
  if (d.form1099 === "1099-C" && d.form1099Date && d.reportedBalance && d.reportedBalance > 0) {
    notes.push(`A balance of $${d.reportedBalance.toLocaleString("en-US")} is still reported after the furnisher issued a 1099-C dated ${d.form1099Date}. A 1099-C is a tax filing; whether it means the debt was discharged is disputed [VERIFY], so ask the furnisher to explain the balance rather than calling the debt cancelled.`);
    suggestions.push({ key: "1099-balance", date: d.reportPulledDate ?? d.form1099Date, defendant: who, statute: "15 U.S.C. § 1681s-2(a)(1)(A)", basis: `${who} …${d.accountLast4}: reports a $${d.reportedBalance.toLocaleString("en-US")} balance after issuing a 1099-C dated ${d.form1099Date}; ask whether the debt was discharged [VERIFY].` });
  }
  if (d.form1099Amount !== null && d.reportedBalance !== null && d.form1099Amount !== d.reportedBalance && d.form1099 === "1099-C")
    notes.push(`The 1099-C amount ($${d.form1099Amount.toLocaleString("en-US")}) differs from the reported balance ($${d.reportedBalance.toLocaleString("en-US")}); ask the furnisher to reconcile them.`);
  return { notes, suggestions };
}

// ── Violation suggestions (Doctrine 3) ────────────────────────────────────────

export function suggestions(d: Dispute, rounds: Round[], today: string): Suggestion[] {
  const out: Suggestion[] = [];
  const acct = `${d.furnisher} …${d.accountLast4}`;
  for (const r of rounds) {
    const clock = roundClock(r);
    const date = r.resultDate ?? clock.deadline ?? today;
    const k = `${r.id}`;
    if (r.kind === "bureau" && r.bureau) {
      const b = BUREAU_LABEL[r.bureau];
      if (r.result === "verified")
        out.push({ key: `${k}-1681i`, date, defendant: b, statute: "15 U.S.C. § 1681i(a)(1)(A)", basis: `${b} verified ${acct} without a reasonable reinvestigation of the specific field defects disputed.` });
      if (r.result === "verified")
        out.push({ key: `${k}-1681e`, date, defendant: b, statute: "15 U.S.C. § 1681e(b)", basis: `${b} continued reporting ${acct} after the dispute without reasonable procedures to assure maximum possible accuracy.` });
      if (r.result === "no_response" || isOverdue(r, today))
        out.push({ key: `${k}-late`, date: clock.deadline ?? date, defendant: b, statute: "15 U.S.C. § 1681i(a)(1)(A)", basis: `${b} did not complete its reinvestigation of ${acct} within ${r.extended ? 45 : 30} days of receiving the dispute.` });
    } else {
      const silent = r.result === "no_response" || isOverdue(r, today);
      if (r.result === "verified" && !r.noticesProduced && d.playbook !== "collection")
        out.push({ key: `${k}-a7`, date, defendant: d.furnisher, statute: "15 U.S.C. § 1681s-2(a)(7)", basis: `${acct}: verified the negative information without producing the notice required before or within 30 days of furnishing it.` });
      if (r.result === "verified" && !r.noticesProduced && d.playbook !== "collection")
        out.push({ key: `${k}-s2b-a7`, date, defendant: d.furnisher, statute: "15 U.S.C. § 1681s-2(b)", basis: `${acct}: verified as accurate without producing the § 1681s-2(a)(7) notice it had to give within 30 days of first furnishing the negative information, so it did not conduct a reasonable investigation ${A7_CITE_CHECK}.` });
      if (r.result === "verified" && !r.docsProduced)
        out.push({ key: `${k}-s2b`, date, defendant: d.furnisher, statute: "15 U.S.C. § 1681s-2(b)", basis: `${acct}: "verified" without documenting any investigation or producing the records demanded.` });
      if (silent)
        out.push({ key: `${k}-silent`, date: clock.deadline ?? date, defendant: d.furnisher, statute: r.kind === "furnisher_direct" ? "15 U.S.C. § 1681s-2(a)(8)(E); 12 C.F.R. § 1022.43(e)" : "15 U.S.C. § 1681s-2(b)", basis: `${acct}: no response within 30 days of receiving the ${ROUND_LABEL[r.kind].toLowerCase()}.` });
      if ((d.playbook === "charge_off" || d.playbook === "foreclosure") && r.result !== "pending" && (!d.form1099 || d.form1099 === "none") && r.result !== "deleted")
        out.push({ key: `${k}-1099`, date, defendant: d.furnisher, statute: "15 U.S.C. § 1681s-2(a)(1)(A)", basis: `${acct}: ${d.playbook === "charge_off" ? "charge-off" : "foreclosure"} reported without the 1099-C/1099-A or other proof demanded (CRRG 2-3 integrity).` });
    }
  }
  out.push(...crossCheck1099(d).suggestions);
  // § 1681s-2(a) duties: consumers cannot sue on them (§ 1681s-2(c)–(d)). Keep them as complaint evidence, labelled.
  return out.map((s) => noPrivateClaim(s.statute) ? { ...s, basis: `Evidence only — no private claim (regulator/CFPB complaint): ${s.basis}` } : s);
}

// ── Letters ───────────────────────────────────────────────────────────────────

const header = (c: Consumer, date: string) => [
  c.name || "[YOUR FULL LEGAL NAME]", c.address || "[YOUR MAILING ADDRESS]", "", date, "",
];
const serviceLine = (r: Round) => `Sent by USPS Certified Mail No. ${r.trackingNumber || "[CERTIFIED NUMBER]"}, Return Receipt Requested${r.mailedDate ? `, on ${r.mailedDate}` : ""}.`;
const itemLines = (d: Dispute) => d.items.map((it, i) => `${i + 1}. ${it.field || "[FIELD]"}: reported as "${it.reported || "[AS REPORTED]"}"; correct value: "${it.correct || "[CORRECT VALUE]"}". Why it is inaccurate: ${it.why || "[REASON]"}`);
/** The itemized § 1681s-2(a)(7) proof demand; the duty is the creditor's, so collection disputes leave it out. */
const a7Block = (d: Dispute) => (d.playbook === "collection" ? [] : [...a7DemandBlock("  "), ""]);
const enclosures = (labels: string[]) => labels.length ? ["Enclosures:", ...labels.map((l) => `  ${l}`)] : ["Enclosures: [LIST EACH EXHIBIT ENCLOSED, e.g. Exhibit A — credit report dated …]"];
const sign = (c: Consumer) => ["", "Sincerely,", "", "", c.name || "[YOUR NAME]"];
export const DISPUTE_FOOTER = "Draft for your review, not legal advice. Fill every [BRACKET], confirm each address, and approve the packet before mailing. Reputation Tenability is not a law firm.";

const PLAYBOOK_DEMANDS: Record<Playbook, string[]> = {
  late_payments: [
    "Proof of every element of the notice required by 15 U.S.C. § 1681s-2(a)(7), itemized below. One notice covers later negative reports on the same account (§ 1681s-2(a)(7)(A)(ii)), so the first one is the one to produce.",
    "The Metro 2 records underlying each late mark: the Field 18 Payment History Profile bytes, the Field 24 Date of Account Information, and the internal ledger entry proving the delinquency that month.",
  ],
  charge_off: [
    "Proof of every element of the notice required by 15 U.S.C. § 1681s-2(a)(7), itemized below.",
    "The Metro 2 records underlying the payment history and the charge-off status (Fields 17A, 18, 21, 22, 24 and 25).",
    "The IRS Form 1099-C (or 1099-A) for the charge-off, showing its date and amount.",
  ],
  foreclosure: [
    "Proof of every element of the notice required by 15 U.S.C. § 1681s-2(a)(7), itemized below.",
    "The Metro 2 records underlying the payment history and the foreclosure status (Fields 17A, 18, 21, 22, 24, 25 and 38).",
    "The IRS Form 1099-C (or 1099-A) and the foreclosure deed or trustee documents proving the status reported.",
  ],
  collection: [
    "The date of first delinquency you report for this account, and the original-creditor record you took it from.",
    "The Metro 2 records you furnish for this account, including the K1 original-creditor segment.",
    "The original-creditor documentation proving your authority to collect and the amount: the placement or assignment agreement and the account-level records transferred to you.",
  ],
  other: ["The records you relied on for each disputed field, and the date and method of any investigation."],
};

export function bureauLetter(d: Dispute, r: Round, c: Consumer, exhibits: string[], date: string): string {
  const b = r.bureau!;
  return [
    ...header(c, date),
    BUREAU_ADDRESS[b], "[Confirm the current dispute address on the bureau's website before mailing.]", "",
    `Re: Dispute under 15 U.S.C. § 1681i(a) — ${d.furnisher}, account ending ${d.accountLast4}${d.reportPulledDate ? ` (report pulled ${d.reportPulledDate})` : ""}`, "",
    `I dispute the ${d.furnisher} account ending ${d.accountLast4} on my ${BUREAU_LABEL[b]} report. Each item below names the exact field, what you report, what is correct, and why:`, "",
    ...itemLines(d), "",
    "Please conduct a reasonable reinvestigation under § 1681i(a)(1)(A) and correct or delete each inaccurate field. Under § 1681e(b), reinvestigate against the documents, not by forwarding an automated code: e-OSCAR may not transmit my enclosures, so I ask that you forward them to the furnisher and confirm that you did.", "",
    "Please ask the furnisher for the documents it relied on: the periodic statements, the payment ledger, and how it derived the Date of First Delinquency. I also request, under § 1681i(a)(7), a description of the procedure you used to determine accuracy, including the furnisher's business name, address and telephone number.", "",
    ...(d.playbook === "collection" ? [] : [...a7BureauBlock([`${d.furnisher} …${d.accountLast4}`]), ""]),
    "Send me the results in writing within 30 days of receiving this letter, with a free copy of my updated report.", "",
    ...enclosures(exhibits), "", serviceLine(r), ...sign(c), "", DISPUTE_FOOTER,
  ].join("\n");
}

export function furnisherLetter(d: Dispute, r: Round, rounds: Round[], c: Consumer, exhibits: string[], date: string): string {
  const bureauRounds = rounds.filter((x) => x.kind === "bureau" && x.mailedDate);
  const history = bureauRounds.map((x) => `  ${BUREAU_LABEL[x.bureau!]}: disputed ${x.mailedDate}; result: ${RESULT_LABEL[x.result]}${x.resultDate ? ` (${x.resultDate})` : ""}`);
  return [
    ...header(c, date),
    d.furnisher, d.furnisherAddress || "[FURNISHER'S DISPUTE ADDRESS — from the report or the account statements]", "",
    `Re: Direct dispute under 15 U.S.C. § 1681s-2(a)(8) and 12 C.F.R. § 1022.43 — account ending ${d.accountLast4}`, "",
    "I first disputed this account with each consumer reporting agency:", ...(history.length ? history : ["  [BUREAU DISPUTES AND RESULTS]"]), "",
    "I now dispute it directly with you. The information you furnish is inaccurate in these specific fields:", "",
    ...itemLines(d), "",
    "I demand that you:",
    "  a. Investigate and correct each field above (Account Status, DOFD, balance, past due, payment history and the K1 original creditor, as applicable).",
    "  b. Report the account as disputed with the correct Compliance Condition Code (XB) while this dispute is open (§ 1681s-2(a)(3)).",
    "  c. Send the correction to every consumer reporting agency you furnish to (§ 1681s-2(a)(2), (b)(1)(D)–(E)).", "",
    "Produce the following within 30 days:",
    ...PLAYBOOK_DEMANDS[d.playbook].map((x, i) => `  ${i + 1}. ${x}`), "",
    ...a7Block(d),
    "A reasonable investigation should account for the records demanded above. If you cannot produce them, tell me so in writing; I will include that answer in any complaint to the CFPB.", "",
    ...enclosures(exhibits), "", serviceLine(r), ...sign(c), "", DISPUTE_FOOTER,
  ].join("\n");
}

/** Staff must confirm the authority before mailing; the bracket keeps the letter from going out as final. */
export const A7_CITE_CHECK = "[CITE-CHECK: confirm authority that a missing § 1681s-2(a)(7) notice shows a § 1681s-2(b) investigation was not reasonable]";

/** A furnisher "verified as accurate" but never produced the (a)(7) notice: the verification was not a reasonable investigation. */
export const missingNoticeParagraph = (d: Dispute, rounds: Round[]) =>
  d.playbook !== "collection" && rounds.some((x) => x.mailedDate && x.result === "verified" && !x.noticesProduced)
    ? [`You reported this account as verified as accurate, but you did not produce the notice of negative information that 15 U.S.C. § 1681s-2(a)(7) required you to give before, or no later than 30 days after, you first furnished negative information on it. A verification that cannot show that notice was given is not a reasonable investigation under § 1681s-2(b). ${A7_CITE_CHECK}`, ""]
    : [];

export function escalationLetter(d: Dispute, r: Round, rounds: Round[], c: Consumer, exhibits: string[], date: string): string {
  const prior = rounds.filter((x) => x.kind !== "bureau" && x.id !== r.id && x.mailedDate);
  const lines = prior.map((x) => `  ${ROUND_LABEL[x.kind]} mailed ${x.mailedDate}${x.deliveredDate ? `, delivered ${x.deliveredDate}` : ""}: ${RESULT_LABEL[x.result]}${x.result === "verified" && !x.noticesProduced ? " without the § 1681s-2(a)(7) notices" : ""}${x.result === "verified" && !x.docsProduced ? " and without the records demanded" : ""}.`);
  return [
    ...header(c, date),
    d.furnisher, d.furnisherAddress || "[FURNISHER'S DISPUTE ADDRESS]", "",
    `Re: Failure to investigate — 15 U.S.C. § 1681s-2(b); 12 C.F.R. § 1022.43 — account ending ${d.accountLast4}`, "",
    "Your responses to my disputes:", ...(lines.length ? lines : ["  [PRIOR DISPUTES AND RESULTS]"]), "",
    "A \"verified\" result, or silence, unsupported by any documented investigation, does not show the reasonable investigation § 1681s-2(b) requires after a dispute sent through a consumer reporting agency.", "",
    ...missingNoticeParagraph(d, prior),
    "The inaccurate fields remain:", ...itemLines(d), "",
    "Within 30 days, correct or delete the account at every consumer reporting agency, or produce the notices and records already demanded:",
    ...PLAYBOOK_DEMANDS[d.playbook].map((x, i) => `  ${i + 1}. ${x}`), "",
    ...a7Block(d),
    "I am keeping a record of each response. I reserve all rights and remedies, including under 15 U.S.C. §§ 1681n and 1681o for any failure to investigate under § 1681s-2(b), and I may submit this matter to the CFPB.", "",
    ...enclosures(exhibits), "", serviceLine(r), ...sign(c), "", DISPUTE_FOOTER,
  ].join("\n");
}

export function letterFor(d: Dispute, r: Round, rounds: Round[], c: Consumer, exhibits: string[], date: string) {
  if (r.kind === "bureau") return bureauLetter(d, r, c, exhibits, date);
  if (r.kind === "furnisher_direct") return furnisherLetter(d, r, rounds, c, exhibits, date);
  return escalationLetter(d, r, rounds, c, exhibits, date);
}

/** The next step, in Doctrine 1 order. */
export function nextStep(d: Dispute, rounds: Round[], today: string): string {
  const vague = vagueItems(d);
  if (vague.length) return vague[0];
  const unapproved = rounds.find((r) => !r.approved && !r.mailedDate);
  const gate = bureauGate(d, rounds, today);
  if (!gate.open) {
    const b = rounds.find((r) => r.kind === "bureau" && !r.mailedDate);
    if (b && !b.approved) return `Review and approve the ${BUREAU_LABEL[b.bureau!]} packet, then mail it certified.`;
    return gate.missing[0];
  }
  const direct = rounds.find((r) => r.kind === "furnisher_direct");
  const allFixed = rounds.filter((r) => r.kind === "bureau").every((r) => r.result === "deleted" || r.result === "corrected");
  if (allFixed) return "Every bureau corrected or deleted the item. Pull a fresh report to confirm, and keep the result letters as exhibits.";
  if (!direct) return "Bureau cycle complete. Start the furnisher direct dispute.";
  if (unapproved) return `Review and approve the ${ROUND_LABEL[unapproved.kind].toLowerCase()} packet, then mail it certified.`;
  const open = rounds.find((r) => r.kind !== "bureau" && r.result === "pending" && !isOverdue(r, today));
  if (open) return roundClock(open).deadline ? `Waiting for the furnisher until ${roundClock(open).deadline}.` : "Log the delivery date to start the furnisher's 30-day clock.";
  const failed = rounds.some((r) => r.kind !== "bureau" && (r.result === "verified" || r.result === "no_response" || isOverdue(r, today)));
  const escalated = rounds.some((r) => r.kind === "escalation");
  if (failed && !escalated) return "The furnisher verified without proof or went silent: accept the violation rows and send the escalation letter.";
  return "Accept any suggested violation rows, then review the file with counsel.";
}

// ── CFPB complaint drafts ─────────────────────────────────────────────────────

/** Staff must confirm the issue wording on the live form; the CFPB changes its menus. */
export const CFPB_FORM_CHECK = "[VERIFY: pick the closest product and issue on the CFPB form; its menu wording changes. Delete this line before filing.]";
export type CfpbComplaint = { company: string; text: string };

const dated = (x: Round) => `${x.mailedDate}${x.deliveredDate ? ` (delivered ${x.deliveredDate})` : ""}`;
const answered = (x: Round, today: string) => (isOverdue(x, today) && x.result === "pending" ? "no response by the deadline" : RESULT_LABEL[x.result].toLowerCase());
const historyLines = (rounds: Round[], today: string) => rounds.filter((x) => x.mailedDate).map((x) =>
  `- ${x.kind === "bureau" ? `Dispute to ${BUREAU_LABEL[x.bureau!]}` : ROUND_LABEL[x.kind]} mailed ${dated(x)} by certified mail: ${answered(x, today)}${x.resultDate ? ` (${x.resultDate})` : ""}.`);
const failed = (x: Round, today: string) => !!x.mailedDate && (x.result === "verified" || x.result === "no_response" || x.result === "frivolous" || isOverdue(x, today));

/**
 * Drafts to paste into the CFPB's online complaint form: one for the furnisher once a letter to it has failed, and one
 * per bureau that verified, rejected or ignored the dispute. § 1681s-2(a) (including the (a)(7) notice) is enforced by
 * regulators, not by private suit (§ 1681s-2(c)–(d)), so the complaint is where a missing notice is pressed.
 */
export function cfpbComplaints(d: Dispute, rounds: Round[], c: Consumer, exhibits: string[], today: string): CfpbComplaint[] {
  const acct = `${d.furnisher} account ending ${d.accountLast4}`;
  const a7 = d.playbook !== "collection";
  const history = historyLines(rounds, today);
  const what = itemLines(d);
  const attach = ["Attach: each dispute letter, its certified-mail receipt and delivery record, each response, and the report pages.", ...exhibits.map((x) => `  ${x}`)];
  const out: CfpbComplaint[] = [];
  const toFurnisher = rounds.filter((x) => x.kind !== "bureau");
  if (toFurnisher.some((x) => failed(x, today))) {
    const noNotice = toFurnisher.some((x) => x.mailedDate && !x.noticesProduced);
    out.push({ company: d.furnisher, text: [
      `CFPB COMPLAINT — ${d.furnisher}`, "Product: Credit reporting. Issue: problem with a company's investigation into an existing problem (incorrect information on my report).", CFPB_FORM_CHECK, "",
      "WHAT HAPPENED",
      `${d.furnisher} furnishes inaccurate information to the credit bureaus on my account ending ${d.accountLast4}:`, ...what, "",
      "My disputes:", ...(history.length ? history : ["- [DISPUTES, DATES AND RESULTS]"]), "",
      ...(a7 ? [
        `Notice of negative information (15 U.S.C. § 1681s-2(a)(7)). I never received the written notice ${d.furnisher} had to give me before, or no later than 30 days after, it first reported negative information on this account. In my letters I demanded proof of every element of that notice:`,
        ...A7_ELEMENTS.map((x, i) => `  ${String.fromCharCode(97 + i)}. ${x}`),
        noNotice ? `${d.furnisher} did not produce it, yet it reported the account as verified or did not answer.` : `[STATE WHAT ${d.furnisher.toUpperCase()} PRODUCED]`,
        `Without that proof the negative information cannot be verified, and after a dispute 15 U.S.C. § 1681s-2(b)(1)(E) requires an item that cannot be verified to be modified, deleted, or permanently blocked. ${A7_UNVERIFIABLE_CITE_CHECK}`,
        "Section 1681s-2(a) is enforced by federal and state regulators (§ 1681s-2(c)–(d)), so I am bringing this to the CFPB.", "",
      ] : []),
      "WHAT I WANT",
      `Delete this account from my Experian, Equifax and TransUnion reports, or correct every field above, and confirm in writing.${a7 ? ` If ${d.furnisher} says it gave the § 1681s-2(a)(7) notice, produce proof of each element listed above.` : ""} Produce the records I demanded.`, "",
      ...attach, "", c.name || "[YOUR NAME]",
    ].join("\n") });
  }
  for (const r of rounds.filter((x) => x.kind === "bureau" && x.bureau && failed(x, today))) {
    const b = BUREAU_LABEL[r.bureau!];
    out.push({ company: b, text: [
      `CFPB COMPLAINT — ${b}`, "Product: Credit reporting. Issue: problem with a credit reporting company's investigation into an existing problem.", CFPB_FORM_CHECK, "",
      "WHAT HAPPENED",
      `I disputed the ${acct} with ${b} by certified mail on ${dated(r)}. Result: ${answered(r, today)}${r.resultDate ? ` (${r.resultDate})` : ""}. These fields are inaccurate:`, ...what, "",
      ...(a7 ? [
        `In my dispute I asked ${b} to obtain from ${d.furnisher} proof of the notice of negative information required by 15 U.S.C. § 1681s-2(a)(7), which I never received. ${b} did not send me that proof. An item the furnisher cannot support cannot be verified, and 15 U.S.C. § 1681i(a)(5)(A) requires ${b} to promptly delete or modify it. ${A7_BUREAU_CITE_CHECK}`, "",
      ] : []),
      `A "verified" result that does not address the specific fields I disputed is not a reasonable reinvestigation under 15 U.S.C. § 1681i(a)(1)(A).`, "",
      "WHAT I WANT",
      `Delete or correct this account, send me the results and a free copy of my updated report, and describe the procedure used to verify it, with the furnisher's name, address and telephone number (§ 1681i(a)(6)(B)(iii), (a)(7)).`, "",
      ...attach, "", c.name || "[YOUR NAME]",
    ].join("\n") });
  }
  return out;
}
