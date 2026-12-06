/**
 * template.ts — Template revision engine (workspace Stage 08, master v1.5 Section 11, Agent 8). Pure; shared by the
 * website, the API and the app.
 *
 * The client pastes a template (letter, answer, complaint, motion, arbitration demand). The engine never merely
 * reformats; it runs the six locks and lists every change so a human can accept or reject each one:
 *   1 Fact-lock         placeholders → case facts; a missing fact becomes a [BRACKET] in the NEED FROM YOU block
 *   2 Doctrine-lock     the prior-stage evidence reference (Doctrine 9 sequencing)
 *   3 Statute-lock      generic citations → exact subsections (from the violation rows or the document type),
 *                       plus the State Conversion Note
 *   4 Specificity-lock  every "inaccurate" claim rewritten field-by-field from the Dispute Center items
 *   5 Exhibit-lock      exhibit references → the real exhibit letters; List of Exhibits; certified-mail receipt slot
 *   6 Clock-lock        filing/service deadline, response clock, next escalation trigger
 *   7 Output contract   the revised template goes to the Output contract before release
 * Review gate: nothing re-enters service until the client approves; every accept/reject is logged, never silent.
 * Never invent facts: values come only from what the client entered.
 */
import { addDays } from "./service";
import { stateNote, type ExhibitRef, type ViolationRef } from "./output";

export const TEMPLATE_KINDS = ["bureau_dispute", "furnisher_dispute", "billing_error", "validation", "answer", "complaint", "motion", "arbitration"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];
export const TEMPLATE_KIND_LABEL: Record<TemplateKind, string> = {
  bureau_dispute: "Credit bureau dispute letter", furnisher_dispute: "Furnisher direct dispute letter", billing_error: "FCBA billing-error notice",
  validation: "Debt validation / § 1692g dispute", answer: "Answer to a collection suit", complaint: "Complaint", motion: "Motion",
  arbitration: "Arbitration demand",
};
export const isFiling = (k: TemplateKind) => k === "answer" || k === "complaint" || k === "motion" || k === "arbitration";

export const LOCKS = ["fact", "doctrine", "statute", "specificity", "exhibit", "clock"] as const;
export type Lock = (typeof LOCKS)[number];
export const LOCK_LABEL: Record<Lock, string> = {
  fact: "1 Fact-lock", doctrine: "2 Doctrine-lock", statute: "3 Statute-lock", specificity: "4 Specificity-lock", exhibit: "5 Exhibit-lock", clock: "6 Clock-lock",
};

export const TEMPLATE_FOOTER =
  "Template revision applies fixed rules to the facts you entered; it doesn't write new facts or read documents with AI. Review every change before approving. " +
  "Educational litigation-support system. Not legal advice. Reputation Tenability is not a law firm.";

export type Facts = Partial<Record<FactKey, string | null>>;
export const FACT_KEYS = ["yourName", "yourAddress", "opponentName", "opponentAddress", "accountLast4", "today", "caseNumber", "court", "county", "state", "balance", "dofd", "reportDate"] as const;
export type FactKey = (typeof FACT_KEYS)[number];
export const FACT_LABEL: Record<FactKey, string> = {
  yourName: "YOUR NAME", yourAddress: "YOUR ADDRESS", opponentName: "OPPONENT NAME", opponentAddress: "OPPONENT ADDRESS", accountLast4: "ACCOUNT NUMBER (LAST 4)",
  today: "DATE", caseNumber: "CASE NUMBER", court: "COURT", county: "COUNTY", state: "STATE", balance: "AMOUNT", dofd: "DATE OF FIRST DELINQUENCY", reportDate: "CREDIT REPORT DATE",
};

export type DisputeRef = { id: number; furnisher: string; accountLast4: string; items: { field: string; reported: string; correct: string; why: string }[] };

export type Input = {
  original: string; kind: TemplateKind; facts: Facts; posture: "plaintiff" | "defendant" | "pre_suit" | null; state: string | null;
  exhibits: ExhibitRef[]; selectedExhibitIds: number[]; priorExhibitIds: number[]; filedAsId: number | null;
  dispute: DisputeRef | null; violations: ViolationRef[]; startDate: string | null; rejected: string[];
};
export type Change = { id: string; lock: Lock; before: string; after: string; note: string; accepted: boolean };
export type Clock = { label: string; date: string; basis: string };
export type Revision = { text: string; changes: Change[]; need: string[]; warnings: string[]; clocks: Clock[] };

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ── 1 Fact-lock ───────────────────────────────────────────────────────────────

/** Placeholders in the common template syntaxes. Doctrine tags ([CITE-CHECK], [VERIFY], [NEED: …]) are left alone. */
export function placeholders(text: string): string[] {
  const re = /\{\{\s*[^{}\n]{1,60}\s*\}\}|<<\s*[^<>\n]{1,60}\s*>>|\[[^\][\n]{1,60}\]|\{[A-Za-z][^{}\n]{0,58}\}|_{4,}|\b(?:XX\/XX\/(?:XX)?XX|X{4,})\b/g;
  return [...new Set([...text.matchAll(re)].map((m) => m[0]).filter((p) => !/^\[(CITE-CHECK|VERIFY|NEED\b)/i.test(p)))];
}

const inner = (p: string) => p.replace(/^[[{<]+|[\]}>]+$/g, "").trim().toLowerCase().replace(/[_\s]+/g, " ");

/** Which fact a placeholder asks for. "Plaintiff"/"defendant" names depend on the client's side of the case. */
export function factFor(p: string, posture: Input["posture"]): FactKey | null {
  if (/^_+$/.test(p)) return null;
  if (/^XX\/XX/.test(p)) return "today";
  if (/^X+$/.test(p)) return "accountLast4";
  const t = inner(p);
  // The file holds no credit-bureau name or address; leave it for the client (never guess which bureau).
  if (/\bbureau|\bcra\b|experian|equifax|transunion/.test(t)) return null;
  const party = /\b(plaintiff|claimant)\b/.test(t) ? (posture === "defendant" ? "them" : "me") : /\b(defendant|respondent)\b/.test(t) ? (posture === "defendant" ? "me" : "them") : null;
  if (/address/.test(t)) {
    if (/creditor|collector|furnisher|company|bank|lender|opponent|their|recipient|bureau/.test(t) || party === "them") return "opponentAddress";
    return "yourAddress";
  }
  if (/case (number|no)|case #|docket/.test(t)) return "caseNumber";
  if (/account|acct/.test(t)) return "accountLast4";
  if (/county/.test(t)) return "county";
  if (/court/.test(t)) return "court";
  if (/^state$/.test(t)) return "state";
  if (/dofd|first delinquency/.test(t)) return "dofd";
  if (/report date|date of (the )?report/.test(t)) return "reportDate";
  if (/amount|balance|\$/.test(t)) return "balance";
  if (/^(today'?s )?date$|current date|date of letter/.test(t)) return "today";
  if (/name|^consumer$|^me$|signature/.test(t) || party) {
    if (/creditor|collector|furnisher|company|bank|lender|opponent|their|recipient/.test(t) || party === "them") return "opponentName";
    return "yourName";
  }
  if (/creditor|collector|furnisher|company|bank|lender|opponent/.test(t)) return "opponentName";
  return null;
}

// ── 3 Statute-lock tables ─────────────────────────────────────────────────────

const DEFAULT_CITE: Record<TemplateKind, { fcra?: string; fdcpa?: string; fcba?: string }> = {
  bureau_dispute: { fcra: "15 U.S.C. § 1681i(a)(1)(A)" },
  furnisher_dispute: { fcra: "15 U.S.C. § 1681s-2(a)(8); 12 C.F.R. § 1022.43" },
  billing_error: { fcba: "15 U.S.C. § 1666(a); 12 C.F.R. § 1026.13" },
  validation: { fdcpa: "15 U.S.C. § 1692g(b)" },
  answer: { fdcpa: "15 U.S.C. § 1692e" },
  complaint: { fcra: "15 U.S.C. §§ 1681e(b), 1681i(a), 1681s-2(b)", fdcpa: "15 U.S.C. §§ 1692e, 1692g(b)", fcba: "15 U.S.C. § 1666(a)" },
  motion: {},
  arbitration: { fcra: "15 U.S.C. §§ 1681i(a), 1681s-2(b)", fdcpa: "15 U.S.C. § 1692e", fcba: "15 U.S.C. § 1666(a)" },
};

function citesFromViolations(vs: ViolationRef[], family: "fcra" | "fdcpa" | "fcba") {
  const re = family === "fcra" ? /1681/ : family === "fdcpa" ? /1692/ : /1666|1026\.13/;
  return [...new Set(vs.map((v) => v.statute).filter((s) => re.test(s)))].join("; ");
}

const GENERIC: { family: "fcra" | "fdcpa" | "fcba"; re: RegExp }[] = [
  { family: "fcra", re: /\b(?:the )?(?:Fair Credit Reporting Act|FCRA)\b(?![^.\n]{0,40}(?:§|1681|U\.S\.C))/ },
  { family: "fdcpa", re: /\b(?:the )?(?:Fair Debt Collection Practices Act|FDCPA)\b(?![^.\n]{0,40}(?:§|1692|U\.S\.C))/ },
  { family: "fcba", re: /\b(?:the )?(?:Fair Credit Billing Act|FCBA)\b(?![^.\n]{0,40}(?:§|1666|1026|U\.S\.C))/ },
];
const VAGUE_LAW = /\b(?:all )?applicable (?:state and federal |federal and state |federal |state )?laws?\b|\bunder (?:federal|state) law\b|\b15 U\.?S\.?C\.? §?\s?16(?:81|92|66)\b(?![\w-]*\()/gi;

// ── 4 Specificity-lock ────────────────────────────────────────────────────────

const VAGUE_CLAIM = /\b(inaccurate|incorrect|not accurate|erroneous|is wrong|are wrong|not mine|obsolete|unverified|unverifiable|false information|misreported|reporting errors?)\b/i;

/**
 * Doctrine 2 (stricter): a claim of inaccuracy is specific only when it — in the same sentence or the next one —
 * names the tradeline field, says what is reported, says what is correct, and says why.
 */
export const SPECIFICITY_PARTS = [
  { key: "field", label: "the tradeline field", re: /\b(field|account status|status code|payment (rating|history)|balance|amount past due|past due|dofd|date (opened|closed|of first delinquency|of account information|of last payment)|special comment|compliance condition|ecoa|original creditor|high credit|credit limit|terms|account type|metro 2|17a|17b|k1 segment|l1 segment)\b/i },
  { key: "reported", label: "what is reported", re: /\b(reported as|reports|reporting|is reported|are reported|shows|showing|show(s)? as|lists|listed as|states|displays|currently (reads|says|shows))\b/i },
  { key: "correct", label: "what is correct", re: /\b(should (read|be|show|report|reflect)|correct (value|status|amount|date|balance)?\s*(is|:)|the correct|actually|in fact|the true|must (read|show|report|reflect))\b/i },
  { key: "why", label: "why it is wrong", re: /\b(because|since|as shown|as proven|per (the|my)|according to|evidenced by|see exhibit|exhibit [a-z]{1,2}\b|the (statement|receipt|letter|record|agreement) (shows|proves|confirms))\b/i },
] as const;

const sentencesOf = (text: string) => (text.match(/[^.!?\n]+[.!?]?/g) ?? []).map((x) => x.trim()).filter(Boolean);

/** Vague claims with the parts each one is missing. */
export function vagueClaims(text: string): { sentence: string; missing: string[] }[] {
  const out: { sentence: string; missing: string[] }[] = [];
  for (const para of text.split(/\n\s*\n|\n/)) {
    const ss = sentencesOf(para);
    ss.forEach((sentence, i) => {
      if (!VAGUE_CLAIM.test(sentence)) return;
      const window = `${sentence} ${ss[i + 1] ?? ""}`;
      const missing = SPECIFICITY_PARTS.filter((p) => !p.re.test(window)).map((p) => p.label);
      if (missing.length) out.push({ sentence, missing });
    });
  }
  return out;
}

export const vagueSentences = (text: string) => vagueClaims(text).map((c) => c.sentence);

export function fieldBlock(d: DisputeRef) {
  return [
    `The following items on account ending ${d.accountLast4} (${d.furnisher}) are reported inaccurately, field by field:`,
    ...d.items.map((i, n) => `${n + 1}. ${i.field} — reported: ${clean(i.reported) || "[WHAT IS REPORTED]"}; correct: ${clean(i.correct) || "[WHAT IS CORRECT]"}; why: ${clean(i.why) || "[WHY IT IS WRONG]"}. Correction demanded: report ${clean(i.correct) || "[THE CORRECT VALUE]"}, or delete the item if it cannot be verified.`),
  ].join("\n");
}

// ── 6 Clock-lock ──────────────────────────────────────────────────────────────

export function clocksFor(kind: TemplateKind, start: string | null, state: string | null, violations: ViolationRef[]): Clock[] {
  const at = (n: number) => (start ? addDays(start, n) : `[START DATE + ${n} days]`);
  const st = clean(state).toUpperCase();
  const out: Clock[] = [];
  switch (kind) {
    case "bureau_dispute":
      out.push({ label: "Response clock: reinvestigation result due", date: at(30), basis: "30 days from the bureau's receipt (15 U.S.C. § 1681i(a)(1)(A)); 45 if you send new information during the period (§ 1681i(a)(1)(B))" });
      out.push({ label: "Next escalation trigger", date: at(31), basis: "Verified or no answer → furnisher direct dispute and a violation row (Dispute Center)" });
      break;
    case "furnisher_dispute":
      out.push({ label: "Response clock: furnisher investigation due", date: at(30), basis: "30 days from receipt (12 C.F.R. § 1022.43(e); 15 U.S.C. § 1681s-2(a)(8)(E))" });
      out.push({ label: "Next escalation trigger", date: at(31), basis: "No answer or verified without investigation → escalation letter and a violation row" });
      break;
    case "billing_error":
      out.push({ label: "Filing deadline: notice must reach the creditor", date: "[STATEMENT DATE + 60 days]", basis: "60 days after the first statement showing the error was sent (12 C.F.R. § 1026.13(b)(1))" });
      out.push({ label: "Response clock: written acknowledgment due", date: at(30), basis: "30 days from receipt (12 C.F.R. § 1026.13(c)(1))" });
      out.push({ label: "Response clock: resolution due", date: at(90), basis: "Two complete billing cycles, never more than 90 days (12 C.F.R. § 1026.13(c)(2))" });
      out.push({ label: "Next escalation trigger", date: at(91), basis: "No compliant resolution → violation row under 15 U.S.C. § 1666(e) / § 1640" });
      break;
    case "validation":
      out.push({ label: "Filing deadline: dispute within the validation window", date: at(30), basis: "30 days after you received the validation notice (15 U.S.C. § 1692g(a)(3)–(4))" });
      out.push({ label: "Next escalation trigger", date: "on any collection before validation", basis: "Collection activity before verification is mailed → violation row under 15 U.S.C. § 1692g(b)" });
      break;
    case "answer":
      out.push(st === "FL" || st === "CA"
        ? { label: "Filing deadline: answer due", date: at(st === "FL" ? 20 : 30), basis: st === "FL" ? "20 days after service (Fla. R. Civ. P. 1.140(a)(1))" : "30 days after service (Cal. Code Civ. Proc. § 412.20(a)(3))" }
        : { label: "Filing deadline: answer due", date: "[NEED: local rule]", basis: "State outside the FL/CA table — confirm the answer deadline" });
      out.push({ label: "Service", date: "same day as filing", basis: "Serve every party and attorney of record; file the certificate of service" });
      break;
    case "complaint": {
      const sol = violations.map((v) => v.solDeadline).filter((d): d is string => !!d).sort()[0];
      out.push({ label: "Filing deadline: earliest limitation date in the violation rows", date: sol ?? "[NEED: link violation rows with deadlines]", basis: "Each violation carries its own SOL (Doctrine 3)" });
      out.push(st === "FL" ? { label: "Service deadline", date: start ? addDays(start, 120) : "[FILING DATE + 120 days]", basis: "Serve the defendant within 120 days of filing (Fla. R. Civ. P. 1.070(j))" }
        : st === "CA" ? { label: "Proof of service deadline", date: start ? addDays(start, 60) : "[FILING DATE + 60 days]", basis: "Proof of service filed within 60 days of filing (Cal. Rules of Court, rule 3.110(b))" }
        : { label: "Service deadline", date: "[NEED: local rule]", basis: "Confirm the service deadline for this forum" });
      break;
    }
    case "motion":
      out.push({ label: "Response clock", date: "[NEED: local rule]", basis: "Confirm the response and hearing deadlines in the local rules" });
      break;
    case "arbitration":
      out.push({ label: "Response clock: answering statement", date: at(14), basis: "AAA Consumer Rules — answer within 14 days after notice of filing [VERIFY current rule]" });
      break;
  }
  return out;
}

// ── The engine ────────────────────────────────────────────────────────────────

/** Runs the six locks. Rejected change ids are skipped (the text keeps the original wording) and recorded. */
export function revise(x: Input): Revision {
  const rejected = new Set(x.rejected);
  const changes: Change[] = [];
  const need: string[] = [];
  const warnings: string[] = [];
  let text = x.original.replace(/\r\n/g, "\n");
  const change = (lock: Lock, before: string, after: string, note: string, apply: () => void) => {
    const id = `${lock}-${hash(before + "→" + after)}`;
    const accepted = !rejected.has(id);
    changes.push({ id, lock, before, after, note, accepted });
    if (accepted) apply();
    return accepted;
  };

  // 1 Fact-lock
  for (const p of placeholders(text)) {
    const key = factFor(p, x.posture);
    const value = key ? clean(x.facts[key]) : "";
    if (key && value) {
      change("fact", p, value, `Filled from your case file (${FACT_LABEL[key].toLowerCase()}).`, () => { text = text.split(p).join(value); });
    } else {
      const label = key ? FACT_LABEL[key] : /^_+$/.test(p) ? "FILL IN THIS BLANK" : inner(p).toUpperCase().slice(0, 50) || "FACT";
      const bracket = `[${label}]`;
      if (bracket !== p) change("fact", p, bracket, key ? "This fact isn't in your file yet — listed in NEED FROM YOU." : "Not a fact the file holds — listed in NEED FROM YOU.", () => { text = text.split(p).join(bracket); });
      if (!need.includes(bracket)) need.push(bracket);
    }
  }

  // 2 Doctrine-lock (Doctrine 9: the prior stage must exist in the record)
  const prior = x.exhibits.filter((e) => x.priorExhibitIds.includes(e.id));
  const priorLine = prior.length
    ? `Prior-stage evidence: ${prior.map((e) => `${e.exhibitLabel} (${e.fileName})`).join("; ")}.`
    : x.kind === "bureau_dispute" ? "" : `Prior-stage evidence: [NEED: the ${PRIOR_STAGE[x.kind]} exhibit].`;
  if (priorLine && !text.includes(priorLine)) {
    const re = /^[ \t]*(?:re|subject)\s*:.*$/im;
    change("doctrine", "(no prior-stage reference)", priorLine, `Doctrine 9: this ${TEMPLATE_KIND_LABEL[x.kind].toLowerCase()} follows the ${PRIOR_STAGE[x.kind]}.`, () => {
      const m = re.exec(text);
      text = m ? text.slice(0, m.index + m[0].length) + "\n" + priorLine + text.slice(m.index + m[0].length) : `${priorLine}\n\n${text}`;
    });
    if (!prior.length) { need.push(`[NEED: the ${PRIOR_STAGE[x.kind]} exhibit]`); warnings.push(`Doctrine 9: no ${PRIOR_STAGE[x.kind]} selected. Do that stage first, or pick its exhibit.`); }
  }

  // 4 Specificity-lock (Doctrine 2)
  const vague = vagueClaims(text);
  vague.forEach(({ sentence: s, missing }, i) => {
    if (i === 0 && x.dispute?.items.length) {
      const block = `${s}\n${fieldBlock(x.dispute)}`;
      change("specificity", s, block, `Doctrine 2: rewritten field by field from your Dispute Center items (${x.dispute.furnisher} ···${x.dispute.accountLast4}).`, () => { text = text.replace(s, block); });
    } else {
      const after = `${s} [NEED: ${missing.join(", ")}]`;
      change("specificity", s, after, `Doctrine 2: a claim of inaccuracy must name the field, what is reported, what is correct and why. Missing: ${missing.join(", ")}.`, () => { text = text.replace(s, after); });
      if (!need.includes("[NEED: field-level explanation]")) need.push("[NEED: field-level explanation]");
    }
  });

  // 3 Statute-lock
  for (const g of GENERIC) {
    const m = g.re.exec(text);
    if (!m) continue;
    const cite = citesFromViolations(x.violations, g.family) || DEFAULT_CITE[x.kind][g.family];
    if (!cite) { warnings.push(`"${m[0]}" is cited without a subsection. Name the exact subsection.`); continue; }
    const after = `${m[0]} (${cite})`;
    change("statute", m[0], after, x.violations.length && citesFromViolations(x.violations, g.family) ? "Exact subsection from your violation rows." : `Exact subsection for a ${TEMPLATE_KIND_LABEL[x.kind].toLowerCase()}.`, () => {
      text = text.slice(0, m.index) + after + text.slice(m.index + m[0].length);
    });
  }
  for (const v of new Set([...text.matchAll(VAGUE_LAW)].map((m) => m[0]))) warnings.push(`"${v}" — name the exact statute and subsection instead.`);
  const sn = stateNote(text, isFiling(x.kind) ? "filing" : "letter", x.state);
  if (!/STATE CONVERSION NOTE/.test(text)) change("statute", "(no state conversion note)", sn.text, "Stage 07 table (FL/CA).", () => { text = `${text.trimEnd()}\n\n${sn.text}`; });
  if (!sn.applied) need.push(x.state ? `[NEED: state provisions for ${clean(x.state).toUpperCase()}]` : "[NEED: forum state — set it in Intake]");

  // 5 Exhibit-lock
  const selected = x.selectedExhibitIds.map((id) => x.exhibits.find((e) => e.id === id)).filter((e): e is ExhibitRef => !!e);
  const realLabels = new Set(x.exhibits.map((e) => e.exhibitLabel));
  const refs = [...new Set([...text.matchAll(/\bExhibit\s+(?:[A-Z]{1,2}(?:-\d+)?|\d+)\b/g)].map((m) => m[0]))].filter((r) => !realLabels.has(r));
  refs.forEach((r, i) => {
    const target = selected[i];
    const after = target ? target.exhibitLabel : `[NEED: exhibit for "${r}"]`;
    change("exhibit", r, after, target ? `Matched in order to ${target.exhibitLabel} (${target.fileName}).` : "More exhibit references than exhibits picked.", () => {
      text = text.replace(new RegExp(`\\b${escapeRe(r)}\\b(?!-)`, "g"), after);
    });
    if (!target) need.push(after);
  });
  if (selected.length) {
    const kids = (e: ExhibitRef) => x.exhibits.filter((k) => k.parentId === e.id);
    const list = ["LIST OF EXHIBITS", ...selected.flatMap((e) => [`${e.exhibitLabel} — ${e.fileName}${e.docDate ? ` (${e.docDate})` : ""}`, ...kids(e).map((k) => `   ${k.exhibitLabel} — ${k.fileName}`)])].join("\n");
    if (!text.includes("LIST OF EXHIBITS")) change("exhibit", "(no list of exhibits)", list, "Generated from the exhibits you picked.", () => { text = `${text.trimEnd()}\n\n${list}`; });
  }
  if (!isFiling(x.kind) && !/certified mail/i.test(text)) {
    const own = x.filedAsId ? x.exhibits.find((e) => e.id === x.filedAsId) : null;
    const nextSub = own ? `${own.exhibitLabel}-${x.exhibits.filter((k) => k.parentId === own.id).length + 1}` : "[THIS LETTER'S EXHIBIT]-1";
    const slot = `Sent by USPS Certified Mail No. [CERTIFIED MAIL NUMBER], return receipt requested. Return receipt slot reserved: ${nextSub}.`;
    change("exhibit", "(no certified-mail line)", slot, "Check 4a: every letter mails certified with a reserved return-receipt slot (Proof of service).", () => { text = `${text.trimEnd()}\n\n${slot}`; });
    need.push("[CERTIFIED MAIL NUMBER]");
  }

  // 6 Clock-lock
  const clocks = clocksFor(x.kind, x.startDate, x.state, x.violations);
  const clockBlock = ["CLOCKS", ...clocks.map((c) => `• ${c.label}: ${c.date} — ${c.basis}`)].join("\n");
  if (!text.includes("\nCLOCKS\n")) change("clock", "(no clocks)", clockBlock, x.startDate ? `Counted from ${x.startDate}.` : "Enter the mailing/service date to turn these into dates.", () => { text = `${text.trimEnd()}\n\n${clockBlock}`; });
  if (!x.startDate && clocks.some((c) => c.date.startsWith("[START"))) need.push("[START DATE]");

  const derived = (p: string) => / \+ \d+ days\]$/.test(p) || p === "[THIS LETTER'S EXHIBIT]";
  const needList = [...new Set([...need, ...placeholders(text).filter((p) => /^\[/.test(p) && !derived(p))])];
  changes.sort((a, b) => LOCKS.indexOf(a.lock) - LOCKS.indexOf(b.lock));
  const block = `NEED FROM YOU:\n${needList.length ? needList.map((n) => `• ${n}`).join("\n") : "• nothing — every fact is locked"}`;
  return { text: `${text.trimEnd()}\n\n${block}\n`, changes, need: needList, warnings, clocks };
}

export const PRIOR_STAGE: Record<TemplateKind, string> = {
  bureau_dispute: "dated credit report", furnisher_dispute: "bureau dispute and its result", billing_error: "periodic statement showing the error",
  validation: "collector's first communication", answer: "summons and complaint served on you", complaint: "dispute letters, results and certified-mail receipts",
  motion: "pleading or order this motion addresses", arbitration: "dispute letters and the arbitration clause",
};
