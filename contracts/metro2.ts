/**
 * metro2.ts — Metro 2 credit-report audit: workspace SOP-FCRA-001 v2.3 (replaces v1.0), which incorporates Master
 * Prompt v2.0 (§ 1681s-2(a)(5) DOFD / anti-re-aging audit) as its Section 5A and the collection-account DOFD rule
 * and Special Note to Collection Companies as its Section 5B. Section 5C: bureau identifiers (Experian Report ID #,
 * Equifax Confirmation #, TransUnion File #) on every letter; finalized letters carry no SSN, no disclosure footer
 * and no bracketed instructions; the furnisher address is the one printed on the report, and every name/address block is three lines
 * (NAME / NUMBER STREET NAME / CITY STATE ZIP, § 5C.5). Pure; shared by server and browser;
 * unit-tested. The SOP text is in the workspace library (content/workspace/workspace.json, section 16).
 *
 * Not carried over from the SOP (the statute's text does not support them): the "recurring-furnishing" theory
 * (§ 1681s-2(a)(7)(A)(ii) allows further negative information on the same account without another notice) and the
 * § 1681s-2(a)(7) notice demand to debt buyers and collectors (the duty is on the institution that extended credit).
 *
 *   Pass 0   DOFD schedule: first late month from the F18 grid vs. the reported DOFD, re-aging indicators, purge date
 *   Phase 1  tradelines transcribed per bureau (F8–F46, K1/K2) and the identifier block per bureau
 *   Phase 2  payment-history tests: rebuilt F18 grid, implied DOFD, chronological impossibility, aging, reconciliation, cadence
 *   Phase 3  12-flag cross-bureau matrix → executive defect table
 *   Phase 4  field-by-field verdicts: COMPLIANT / DEFECT / IMPOSSIBLE / MISSING
 *   Phase 5–7 letters: § 1681s-2(a)(7) notice demand per furnisher per negative tradeline; one dispute letter per bureau
 *   Phase 8  escalation dates from the mail date; QC checklist
 *
 * Golden Rule: never invent facts. Findings quote the values the client transcribed; anything without a quoted
 * report excerpt is marked [REQUIRES PROOF]. Unknowns in letters are [BRACKETED].
 */

import { a7BureauBlock, a7DemandBlock } from "./a7";

export const BUREAUS = ["experian", "equifax", "transunion"] as const;
export type Bureau = (typeof BUREAUS)[number];
export const BUREAU_LABEL: Record<Bureau, string> = { experian: "Experian", equifax: "Equifax", transunion: "TransUnion" };
export const BUREAU_ADDRESS: Record<Bureau, string> = {
  experian: "Experian\nP.O. Box 4500\nAllen, TX 75013",
  equifax: "Equifax Information Services LLC\nP.O. Box 740256\nAtlanta, GA 30374",
  transunion: "TransUnion Consumer Solutions\nP.O. Box 2000\nChester, PA 19016",
};

export const ROLES = ["original_creditor", "debt_buyer", "collector"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { original_creditor: "Original creditor", debt_buyer: "Debt buyer", collector: "Collection agency" };

export type Tradeline = {
  id: number;
  bureau: Bureau;
  furnisher: string;
  /** Last digits of the masked account number, used to match the account across bureaus. */
  accountRoot: string;
  role: Role;
  /** K1 original creditor name, as printed. */
  originalCreditor?: string | null;
  /** F17A account status, as printed or as a Metro 2 code. */
  accountStatus?: string | null;
  /** F18 grid, one entry per month: "2024-01:150, 2024-03:30" or "01/2024 150". */
  paymentHistory?: string | null;
  specialComment?: string | null;
  /** F20 Compliance Condition Code (XA–XJ, XR). */
  ccc?: string | null;
  creditLimit?: number | null;
  highCredit?: number | null;
  currentBalance?: number | null;
  pastDue?: number | null;
  dateOpened?: string | null;
  dofd?: string | null;
  dateClosed?: string | null;
  lastPayment?: string | null;
  /** F24 date of account information / date reported. */
  dateReported?: string | null;
  /** Date the balance last changed (frozen-balance test). */
  balanceSince?: string | null;
  /** First month this tradeline appeared on the report (cadence test). */
  firstReported?: string | null;
  /** The bureau's "on record until" date. */
  onRecordUntil?: string | null;
  /** Date the client disputed this tradeline (stale-dispute-code test). */
  disputeDate?: string | null;
  /** F37 ECOA code: 1 individual, 2 joint, 3 authorized user, T terminated, Z delete. */
  ecoa?: string | null;
  /** Quoted report language for this tradeline (Golden Rule). */
  excerpt?: string | null;
  reportDate?: string | null;
  /** SOP § 5C.1 bureau identifier: Experian Report ID #, Equifax Confirmation #, TransUnion File #. */
  reportNumber?: string | null;
  /** SOP § 5C.4.4 the furnisher's address exactly as printed in the tradeline's Contact Info block. */
  furnisherAddress?: string | null;
  /** Staff left this account out of every letter (furnisher and bureau). It stays in the audit and the defect table. */
  leftOut?: boolean | null;
};

/** Identifier block: the client's true identifiers (bureau "consumer") or what a bureau reports. */
export type Identity = { bureau: Bureau | "consumer"; names?: string | null; ssnLast4?: string | null; dob?: string | null; addresses?: string | null };

export type Verdict = "COMPLIANT" | "DEFECT" | "IMPOSSIBLE" | "MISSING";

export type Finding = {
  flag: number;
  title: string;
  item: string;
  bureaus: Bureau[];
  fields: string;
  defect: string;
  cite: string;
  verdict: Exclude<Verdict, "COMPLIANT">;
  tradelineIds: number[];
};

export type FieldVerdict = { field: string; verdict: Verdict; note: string; cite?: string };

export const FLAG_TITLES: Record<number, string> = {
  0: "Date of first delinquency re-aged or impossible (§ 1681s-2(a)(5))",
  1: "Same account, different payment history (F18) between bureaus",
  2: "Different date of first delinquency (F25) between bureaus or original creditor vs. buyer",
  3: "Tradeline reported at one bureau only (retired: not a defect; furnishing to every bureau is not required)",
  4: "Balance frozen more than 90 days while monthly updates continue",
  5: "Payment rating chronologically impossible",
  6: "Original creditor's tradeline contradicts the debt buyer's",
  7: "Individual liability (ECOA 1) on an authorized-user debt",
  8: "Missing or merged original creditor name (K1)",
  9: "Payment after closing, or payments that don't reconcile to the balance",
  10: "Conflicting or late purge dates",
  11: "Stale dispute code still reported",
  12: "Corrupted personal identifiers",
};

// ── dates ───────────────────────────────────────────────────────────────

/** Month index (year*12 + month-1) for "YYYY-MM-DD", "YYYY-MM", "MM/YYYY", "MM/DD/YYYY" or "MM/YY". */
export function monthIndex(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(s);
  if (m) return Number(m[1]) * 12 + Number(m[2]) - 1;
  m = /^(\d{1,2})\/(?:\d{1,2}\/)?(\d{4})$/.exec(s);
  if (m) return Number(m[2]) * 12 + Number(m[1]) - 1;
  m = /^(\d{1,2})\/(\d{2})$/.exec(s);
  if (m) return (2000 + Number(m[2])) * 12 + Number(m[1]) - 1;
  return null;
}

export const monthLabel = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;

/** Day number for "YYYY-MM-DD" (or the 1st of the month for month-only dates). */
function dayIndex(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (d) return Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])) / 86_400_000;
  const mi = monthIndex(raw);
  return mi === null ? null : Date.UTC(Math.floor(mi / 12), mi % 12, 1) / 86_400_000;
}

/** "YYYY-MM-DD" for a full date, or the 1st of the month for month-only dates ("YYYY-MM", "MM/YYYY"). */
function isoDay(raw: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
  const m = monthIndex(raw);
  return m === null ? null : `${monthLabel(m)}-01`;
}

function addDaysIso(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// ── payment history (F18) ──────────────────────────────────────────────

/** F18 levels: 0 current … 6 = 180 days; 7 = derogatory end state (charge-off, collection, repossession…). */
const RATING: Record<string, { code: string; level: number }> = {
  OK: { code: "0", level: 0 }, C: { code: "0", level: 0 }, "0": { code: "0", level: 0 }, CURRENT: { code: "0", level: 0 },
  "30": { code: "1", level: 1 }, "60": { code: "2", level: 2 }, "90": { code: "3", level: 3 }, "120": { code: "4", level: 4 },
  "150": { code: "5", level: 5 }, "180": { code: "6", level: 6 },
  "1": { code: "1", level: 1 }, "2": { code: "2", level: 2 }, "3": { code: "3", level: 3 }, "4": { code: "4", level: 4 }, "5": { code: "5", level: 5 }, "6": { code: "6", level: 6 },
  CO: { code: "L", level: 7 }, L: { code: "L", level: 7 }, G: { code: "G", level: 7 }, CLS: { code: "G", level: 7 }, COLL: { code: "G", level: 7 },
  R: { code: "K", level: 7 }, K: { code: "K", level: 7 }, VS: { code: "J", level: 7 }, J: { code: "J", level: 7 }, FC: { code: "H", level: 7 }, H: { code: "H", level: 7 },
  B: { code: "B", level: -1 }, D: { code: "D", level: -1 }, E: { code: "E", level: 0 }, ND: { code: "D", level: -1 },
};

export type GridEntry = { month: number; raw: string; code: string | null; level: number | null };

/** Parse "2024-01:150, 2024-03:30" / "01/2024 150" into month-sorted entries; unknown ratings keep code null. */
export function parsePaymentHistory(text: string | null | undefined): GridEntry[] {
  if (!text) return [];
  const out: GridEntry[] = [];
  for (const part of text.split(/[,;\n]+/)) {
    const m = /^\s*([\d/-]+)\s*[:= ]\s*([A-Za-z0-9]+)\s*$/.exec(part);
    if (!m) continue;
    const month = monthIndex(m[1]);
    if (month === null) continue;
    const r = RATING[m[2].toUpperCase()];
    out.push({ month, raw: m[2].toUpperCase(), code: r?.code ?? null, level: r?.level ?? null });
  }
  return out.sort((a, b) => a.month - b.month);
}

const isLate = (e: GridEntry) => e.level !== null && e.level >= 1;

// ── status (F17A) ──────────────────────────────────────────────────────

/** Metro 2 account status code from a code or the consumer-facing wording. */
export function statusCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().toUpperCase();
  if (/^(05|11|13|61|62|63|64|65|71|78|80|82|83|84|88|89|93|94|95|96|97|DA|DF)$/.test(s)) return s;
  if (/PAID.*CHARGE|CHARGE.*PAID/.test(s)) return "64";
  if (/PAID.*COLLECT|COLLECT.*PAID/.test(s)) return "62";
  if (/CHARGE[- ]?OFF|CHARGED OFF|\bCO\b/.test(s)) return "97";
  if (/COLLECT/.test(s)) return "93";
  if (/REPOSS/.test(s)) return "96";
  if (/180/.test(s)) return "84";
  if (/150/.test(s)) return "83";
  if (/120/.test(s)) return "82";
  if (/\b90\b/.test(s)) return "80";
  if (/\b60\b/.test(s)) return "78";
  if (/\b30\b/.test(s)) return "71";
  if (/PAID|ZERO BALANCE|CLOSED/.test(s) && !/PAST DUE/.test(s)) return "13";
  if (/CURRENT|AS AGREED|OPEN|NEVER LATE/.test(s)) return "11";
  return null;
}

const DEROGATORY = new Set(["61", "62", "63", "64", "65", "71", "78", "80", "82", "83", "84", "93", "94", "95", "96", "97"]);
const COLLECTION_CODES = new Set(["62", "93", "DA", "DF"]);

/** Negative: derogatory status, any late mark, or a past-due amount. */
export function isNegative(t: Tradeline): boolean {
  const code = statusCode(t.accountStatus);
  return (code !== null && DEROGATORY.has(code)) || parsePaymentHistory(t.paymentHistory).some(isLate) || (t.pastDue ?? 0) > 0 || t.role !== "original_creditor";
}

// ── grouping ───────────────────────────────────────────────────────────

const norm = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const rootOf = (t: Tradeline) => t.accountRoot.replace(/\D/g, "").slice(-4);
export const accountKey = (t: Tradeline) => `${norm(t.furnisher)}|${rootOf(t)}`;
const itemName = (t: Tradeline) => `${t.furnisher} …${rootOf(t) || "[account]"}`;
const money = (n: number | null | undefined) => (n === null || n === undefined ? "[amount]" : `$${n.toLocaleString("en-US")}`);
const q = (t: Tradeline, field: string, value: string | number | null | undefined) => `${BUREAU_LABEL[t.bureau]} ${field} "${value ?? "[blank]"}"`;

function groups(lines: Tradeline[]): Tradeline[][] {
  const map = new Map<string, Tradeline[]>();
  for (const t of lines) map.set(accountKey(t), [...(map.get(accountKey(t)) ?? []), t]);
  return [...map.values()];
}

/** Buyer/collector tradelines that came from an original-creditor tradeline (same account root, K1 matches the OC). */
function ocBuyerPairs(lines: Tradeline[]): [Tradeline, Tradeline][] {
  const pairs: [Tradeline, Tradeline][] = [];
  for (const buyer of lines.filter((t) => t.role !== "original_creditor" && t.originalCreditor)) {
    for (const oc of lines.filter((t) => t.role === "original_creditor" && rootOf(t) && rootOf(t) === rootOf(buyer))) {
      const a = norm(oc.furnisher), b = norm(buyer.originalCreditor);
      if (a && b && (a.includes(b) || b.includes(a) || a.slice(0, 6) === b.slice(0, 6))) pairs.push([oc, buyer]);
    }
  }
  return pairs;
}

/** Issuer brands; a K1 name that strings two of them together is a merged/fabricated name (CRRG § 4-38). */
const BRANDS = ["CREDITONE", "AMERICANEXPRESS", "CAPITALONE", "CHASE", "CITI", "DISCOVER", "SYNCHRONY", "BARCLAYS", "WELLSFARGO", "BANKOFAMERICA", "MERRICK", "COMENITY", "TOYOTA", "NAVIENT", "USBANK"];

// ── Phase 2/4: field verdicts per tradeline ────────────────────────────

export function fieldVerdicts(t: Tradeline): FieldVerdict[] {
  const out: FieldVerdict[] = [];
  const negative = isNegative(t);
  const code = statusCode(t.accountStatus);
  const grid = parsePaymentHistory(t.paymentHistory);
  const dofd = monthIndex(t.dofd);

  // F17A
  if (!t.accountStatus) out.push({ field: "F17A Account Status", verdict: "MISSING", note: "No status transcribed." });
  else if (!code) out.push({ field: "F17A Account Status", verdict: "MISSING", note: `"${t.accountStatus}" is not a recognizable Metro 2 status; quote it in the dispute.`, cite: "CRRG Exhibit 4" });
  else if (t.role !== "original_creditor" && !COLLECTION_CODES.has(code)) out.push({ field: "F17A Account Status", verdict: "DEFECT", note: `A ${ROLE_LABEL[t.role].toLowerCase()} must report 93 (or 62 when paid, DA/DF to delete); reported "${t.accountStatus}" (${code}).`, cite: "CRRG Exhibit 4" });
  else out.push({ field: "F17A Account Status", verdict: "COMPLIANT", note: `${t.accountStatus} (${code}).` });

  // F18
  const bad = grid.filter((e) => e.code === null);
  const impossible: string[] = [];
  for (let i = 1; i < grid.length; i++) {
    const a = grid[i - 1], b = grid[i];
    if (a.level === null || b.level === null || a.level < 0 || b.level < 0 || b.level === 7) continue;
    const gap = b.month - a.month;
    if (b.level - a.level > gap) impossible.push(`${monthLabel(a.month)} ${a.raw} → ${monthLabel(b.month)} ${b.raw}`);
  }
  if (!grid.length) out.push({ field: "F18 Payment History", verdict: negative ? "MISSING" : "COMPLIANT", note: negative ? "Transcribe the month-by-month grid; don't rely on the summary line." : "No grid transcribed." });
  else if (bad.length) out.push({ field: "F18 Payment History", verdict: "DEFECT", note: `Ratings outside the Metro 2 value set: ${bad.map((e) => `${monthLabel(e.month)} "${e.raw}"`).join(", ")}.`, cite: "CRRG § 4-11" });
  else if (impossible.length) out.push({ field: "F18 Payment History", verdict: "IMPOSSIBLE", note: `Delinquency can advance only one 30-day step per month: ${impossible.join("; ")}.`, cite: "CRRG § 4-11" });
  else out.push({ field: "F18 Payment History", verdict: "COMPLIANT", note: `${grid.length} month(s) transcribed.` });

  // F17A vs F18: "pays as agreed" with late marks
  if (code === "11" && grid.some(isLate)) out.push({ field: "F17A vs F18", verdict: "DEFECT", note: `Status "${t.accountStatus}" but the grid shows ${grid.filter(isLate).map((e) => `${monthLabel(e.month)} ${e.raw}`).join(", ")}.`, cite: "CRRG § 2-3" });

  // F21
  const frozenDays = dayIndex(t.dateReported) !== null && dayIndex(t.balanceSince) !== null ? dayIndex(t.dateReported)! - dayIndex(t.balanceSince)! : null;
  if (negative && (t.currentBalance === null || t.currentBalance === undefined)) out.push({ field: "F21 Current Balance", verdict: "MISSING", note: "No balance transcribed." });
  else if (frozenDays !== null && frozenDays > 90 && (t.currentBalance ?? 0) > 0) out.push({ field: "F21 Current Balance", verdict: "DEFECT", note: `${money(t.currentBalance)} unchanged since ${t.balanceSince} while reported ${t.dateReported} (${frozenDays} days).`, cite: "CRRG § 2-3" });
  else out.push({ field: "F21 Current Balance", verdict: "COMPLIANT", note: money(t.currentBalance) });

  // F22
  if (code === "11" && (t.pastDue ?? 0) > 0) out.push({ field: "F22 Amount Past Due", verdict: "DEFECT", note: `Past due ${money(t.pastDue)} on a current (11) account; must be zero.`, cite: "CRRG § 4-14" });
  else out.push({ field: "F22 Amount Past Due", verdict: "COMPLIANT", note: money(t.pastDue ?? 0) });

  // F25
  const firstLate = grid.find(isLate);
  if (negative && dofd === null && code !== "11" && code !== "13") out.push({ field: "F25 DOFD", verdict: "MISSING", note: "A derogatory tradeline must report the date of first delinquency.", cite: "CRRG Exhibit 9; 15 U.S.C. § 1681s-2(a)(5)" });
  else if (dofd !== null && grid.some((e) => isLate(e) && e.month < dofd)) {
    const early = grid.filter((e) => isLate(e) && e.month < dofd);
    out.push({ field: "F25 DOFD", verdict: "IMPOSSIBLE", note: `Re-aged: rating ${early.map((e) => `${monthLabel(e.month)} ${e.raw}`).join(", ")} is dated before the reported DOFD ${t.dofd}; the DOFD must be the month the customer was first late.`, cite: "CRRG Exhibit 9 / FAQ 22" });
  } else if (dofd !== null && firstLate && firstLate.level! <= 6) {
    const implied = firstLate.month - firstLate.level!;
    if (Math.abs(implied - dofd) > 1) out.push({ field: "F25 DOFD", verdict: "DEFECT", note: `The grid implies delinquency began about ${monthLabel(implied)} (first mark ${monthLabel(firstLate.month)} ${firstLate.raw}); reported DOFD ${t.dofd}.`, cite: "CRRG Exhibit 9" });
    else out.push({ field: "F25 DOFD", verdict: "COMPLIANT", note: `${t.dofd}` });
  } else out.push({ field: "F25 DOFD", verdict: "COMPLIANT", note: t.dofd ?? "Not required (no delinquency)." });

  // F26/F27
  const closed = dayIndex(t.dateClosed), paid = dayIndex(t.lastPayment);
  if (closed !== null && paid !== null && paid > closed) out.push({ field: "F26/F27 Closed / Last Payment", verdict: "DEFECT", note: `Last payment ${t.lastPayment} is after the closing date ${t.dateClosed}.`, cite: "CRRG § 2-3" });

  // K1
  if (t.role !== "original_creditor") {
    if (!t.originalCreditor) out.push({ field: "K1 Original Creditor", verdict: "MISSING", note: "A debt buyer or collector must report the original creditor's name and classification.", cite: "CRRG § 2-8, § 4-37" });
    else if (BRANDS.filter((b) => norm(t.originalCreditor).includes(b)).length >= 2) out.push({ field: "K1 Original Creditor", verdict: "DEFECT", note: `"${t.originalCreditor}" merges two creditor names [REQUIRES PROOF of the true creditor].`, cite: "CRRG § 4-38" });
    else out.push({ field: "K1 Original Creditor", verdict: "COMPLIANT", note: t.originalCreditor });
  }

  // Cadence § 2-2
  const opened = monthIndex(t.dateOpened), first = monthIndex(t.firstReported);
  if (opened !== null && first !== null && first - opened >= 6) out.push({ field: "Cadence", verdict: "DEFECT", note: `Opened ${t.dateOpened} but first reported ${t.firstReported} (${first - opened} months).`, cite: "CRRG § 2-2" });

  // Obsolescence
  if (t.dofd && t.onRecordUntil && purgeMonth(t.dofd) !== null) {
    // § 1681c(c)(1): the 7 years start after a 180-day period from the commencement of the delinquency.
    const purge = purgeMonth(t.dofd);
    const until = monthIndex(t.onRecordUntil);
    if (until !== null && until > purge!) out.push({ field: "Purge date", verdict: "DEFECT", note: `On record until ${t.onRecordUntil}, but DOFD ${t.dofd} + 180 days + 7 years = ${monthLabel(purge!)}.`, cite: "15 U.S.C. § 1681c(a)(4), (c)(1)" });
  }

  // Golden Rule
  if (negative && !t.excerpt) out.push({ field: "Quoted excerpt", verdict: "MISSING", note: "[REQUIRES PROOF] Paste the report's exact wording for this tradeline before mailing." });
  return out;
}

// ── Pass 0: § 1681s-2(a)(5) DOFD / anti-re-aging audit (SOP-FCRA-001 v2.1, Sections 5A–5B) ──

/** Lawful purge month: DOFD + 180 days + 7 years (15 U.S.C. § 1681c(a)(4), (c)(1)). */
function purgeMonth(raw: string): number | null {
  const day = isoDay(raw);
  return day ? monthIndex(addDaysIso(day, 180))! + 84 : null;
}

/** Placed for collection, charged off, or a similar action (the accounts § 1681s-2(a)(5) covers). */
const ACTION_CODES = new Set(["62", "64", "93", "94", "95", "96", "97", "DA", "DF"]);
export const isCollectionOrChargeOff = (t: Tradeline) =>
  t.role !== "original_creditor" || ACTION_CODES.has(statusCode(t.accountStatus) ?? "") || parsePaymentHistory(t.paymentHistory).some((e) => e.level === 7);

export type DofdVerdict = "RE-AGED" | "CONTINUITY BREAK" | "IMPOSSIBLE" | "COMPLIANT" | "REQUIRES PROOF";
type ReasonCode = "no_grid" | "no_dofd" | "reaged" | "placement" | "proxy" | "never_late" | "continuity" | "purge" | "note";
export type DofdRow = {
  tradelineId: number; item: string; bureau: Bureau;
  /** First month the F18 grid shows any late rating (the DOFD candidate). */
  firstLate: string | null;
  reportedDofd: string | null;
  /** Reported DOFD minus first late month; positive = reported later = re-aged. */
  varianceMonths: number | null;
  /** First late month (or the reported DOFD, if earlier) + 180 days + 7 years. */
  lawfulPurge: string | null;
  retention: string | null;
  verdict: DofdVerdict;
  collection: boolean;
  reasons: { code: ReasonCode; text: string }[];
};

const VERDICT_RANK: DofdVerdict[] = ["IMPOSSIBLE", "RE-AGED", "CONTINUITY BREAK", "REQUIRES PROOF", "COMPLIANT"];

/** Pass 0.1–0.4: one schedule row per negative tradeline. */
export function dofdSchedule(lines: Tradeline[]): DofdRow[] {
  const pairs = ocBuyerPairs(lines);
  return lines.filter(isNegative).map((t) => {
    const grid = parsePaymentHistory(t.paymentHistory);
    const first = grid.find(isLate) ?? null;
    const reported = monthIndex(t.dofd);
    const reasons: DofdRow["reasons"] = [];
    const verdicts = new Set<DofdVerdict>();
    const add = (code: ReasonCode, text: string, v?: DofdVerdict) => { reasons.push({ code, text }); if (v) verdicts.add(v); };
    const variance = first && reported !== null ? reported - first.month : null;

    if (!grid.length) add("no_grid", "No month-by-month payment grid transcribed, so the first late month cannot be derived [REQUIRES PROOF].", "REQUIRES PROOF");
    if (reported === null) add("no_dofd", "No date of first delinquency reported [REQUIRES PROOF].", "REQUIRES PROOF");
    if (first && first === grid[0] && first.level !== null && first.level > 1 && first.level <= 6) add("note", `The grid begins already ${first.raw} days late in ${monthLabel(first.month)}, so the delinquency began on or before that month.`);
    // 0.2(a)/(b): reported DOFD later than the first late month.
    if (variance !== null && variance > 0) add("reaged", `Reported DOFD ${t.dofd} is ${variance} month${variance === 1 ? "" : "s"} after the first late month ${monthLabel(first!.month)} (rated ${first!.raw}).`, "RE-AGED");
    // 0.2(d), 0.3 and SOP § 5B predate test: a collection's DOFD must be earlier than the collection account's Date Opened.
    const placed = t.role !== "original_creditor" ? monthIndex(t.dateOpened) : null;
    if (reported !== null && placed !== null && reported > placed) add("placement", `Reported DOFD ${t.dofd} does not predate the collection account, which was opened ${t.dateOpened}; the DOFD must precede the collection placement or charge-off.`, "IMPOSSIBLE");
    else if (reported !== null && placed !== null && reported === placed) add("proxy", `Reported DOFD ${t.dofd} does not predate the collection account: it is the month the collection account was opened (${t.dateOpened}), so the open date appears to be used as the delinquency date.`, "IMPOSSIBLE");
    // 0.2(e): a DOFD on an account whose own grid was never late.
    if (t.role === "original_creditor" && reported !== null && grid.length && !first) add("never_late", `A DOFD (${t.dofd}) is reported, but the transcribed grid shows no late month: no delinquency commenced on this record.`, "IMPOSSIBLE");
    // 0.2(c): continuity across bureaus and from the original creditor to the buyer.
    for (const o of lines) {
      if (o.id === t.id || accountKey(o) !== accountKey(t) || !o.dofd || reported === null || monthIndex(o.dofd) === reported) continue;
      add("continuity", `${BUREAU_LABEL[o.bureau]} reports DOFD ${o.dofd} for the same account; ${BUREAU_LABEL[t.bureau]} reports ${t.dofd}.`, "CONTINUITY BREAK");
    }
    for (const [oc, buyer] of pairs) {
      if ((oc.id !== t.id && buyer.id !== t.id) || !oc.dofd || !buyer.dofd || monthIndex(oc.dofd) === monthIndex(buyer.dofd)) continue;
      add("continuity", `Original creditor ${oc.furnisher} reports DOFD ${oc.dofd}; ${buyer.furnisher} reports ${buyer.dofd}. Under § 1681s-2(a)(5)(B)(i) they must be the same.`, "CONTINUITY BREAK");
    }
    // 0.3: retention date vs. the lawful purge date measured from the first late month.
    const basis = [first?.month, reported].filter((x): x is number => x !== null && x !== undefined);
    const lawful = basis.length ? purgeMonth(`${monthLabel(Math.min(...basis))}-01`) : null;
    const until = monthIndex(t.onRecordUntil);
    if (lawful !== null && until !== null && until > lawful) add("purge", `On record until ${t.onRecordUntil}, but the ${first && first.month <= (reported ?? Infinity) ? "first late month" : "reported DOFD"} + 180 days + 7 years = ${monthLabel(lawful)}.`, "RE-AGED");

    const verdict = VERDICT_RANK.find((v) => verdicts.has(v)) ?? "COMPLIANT";
    return {
      tradelineId: t.id, item: itemName(t), bureau: t.bureau,
      firstLate: first ? monthLabel(first.month) : null, reportedDofd: t.dofd ?? null, varianceMonths: variance,
      lawfulPurge: lawful !== null ? monthLabel(lawful) : null, retention: t.onRecordUntil ?? null,
      verdict, collection: isCollectionOrChargeOff(t), reasons,
    };
  });
}

export const DOFD_HEADER = "Item | Bureau | First late month (from the payment grid) | Reported DOFD | Variance | Purge date (first late + 180 days + 7 years) vs. on record until | Verdict";

export function dofdRowText(r: DofdRow) {
  const v = r.varianceMonths === null ? "—" : `${r.varianceMonths > 0 ? "+" : ""}${r.varianceMonths} mo`;
  return `${r.item} | ${BUREAU_LABEL[r.bureau]} | ${r.firstLate ?? "[REQUIRES PROOF]"} | ${r.reportedDofd ?? "[not reported]"} | ${v} | ${r.lawfulPurge ?? "—"} vs. ${r.retention ?? "[not shown]"} | ${r.verdict}`;
}

/** Pass 0.4 DOFD schedule as plain text (the re-aging exhibit). */
export function dofdScheduleText(rows: DofdRow[]): string {
  const body = rows.flatMap((r, i) => [`${i + 1}. ${dofdRowText(r)}`, ...r.reasons.map((x) => `   - ${x.text}`)]);
  return ["DOFD SCHEDULE — 15 U.S.C. § 1681s-2(a)(5) date of first delinquency / anti-re-aging (Pass 0)", "The DOFD is the month the customer was first late, the commencement of the delinquency that immediately preceded the collection placement or charge-off.", "", DOFD_HEADER, "", ...(body.length ? body : ["(no negative items)"])].join("\n");
}

// ── Phase 3: 12-flag matrix ────────────────────────────────────────────

export function runFlags(lines: Tradeline[], identities: Identity[] = []): Finding[] {
  const out: Finding[] = [];
  const add = (f: Omit<Finding, "title">) => out.push({ ...f, title: FLAG_TITLES[f.flag] });

  for (const g of groups(lines)) {
    const name = itemName(g[0]);
    // Flag 1 — F18 differs between bureaus for the same month
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const a = parsePaymentHistory(g[i].paymentHistory), b = parsePaymentHistory(g[j].paymentHistory);
      const diffs = a.filter((x) => b.some((y) => y.month === x.month && y.code !== x.code)).map((x) => `${monthLabel(x.month)}: ${BUREAU_LABEL[g[i].bureau]} ${x.raw} vs ${BUREAU_LABEL[g[j].bureau]} ${b.find((y) => y.month === x.month)!.raw}`);
      const lateA = a.filter(isLate).map((e) => e.month), lateB = b.filter(isLate).map((e) => e.month);
      // A late mark in a month the other bureau's grid covers but leaves blank also conflicts.
      const covers = (g: GridEntry[], m: number) => g.length > 0 && g[0].month <= m && m <= g[g.length - 1].month && !g.some((e) => e.month === m);
      const onlyOne = lateA.some((m) => covers(b, m)) || lateB.some((m) => covers(a, m));
      if (diffs.length || onlyOne) add({
        flag: 1, item: name, bureaus: [g[i].bureau, g[j].bureau], fields: "F18",
        defect: diffs.length ? diffs.join("; ") : `${BUREAU_LABEL[g[i].bureau]} late marks ${lateA.map(monthLabel).join(", ") || "none"} vs ${BUREAU_LABEL[g[j].bureau]} ${lateB.map(monthLabel).join(", ") || "none"}`,
        cite: "CRRG § 2-3; 15 U.S.C. § 1681e(b), § 1681s-2(a)(1)", verdict: "DEFECT", tradelineIds: [g[i].id, g[j].id],
      });
      // Flag 2 — DOFD differs between bureaus
      if (g[i].dofd && g[j].dofd && monthIndex(g[i].dofd) !== monthIndex(g[j].dofd)) add({
        flag: 2, item: name, bureaus: [g[i].bureau, g[j].bureau], fields: "F25",
        defect: `${q(g[i], "DOFD", g[i].dofd)} vs ${q(g[j], "DOFD", g[j].dofd)}`, cite: "CRRG Exhibit 9; 15 U.S.C. § 1681s-2(a)(5)", verdict: "DEFECT", tradelineIds: [g[i].id, g[j].id],
      });
      // Flag 10 — purge dates differ between bureaus
      if (g[i].onRecordUntil && g[j].onRecordUntil && monthIndex(g[i].onRecordUntil) !== monthIndex(g[j].onRecordUntil)) add({
        flag: 10, item: name, bureaus: [g[i].bureau, g[j].bureau], fields: "Purge date",
        defect: `${q(g[i], "on record until", g[i].onRecordUntil)} vs ${q(g[j], "on record until", g[j].onRecordUntil)}`, cite: "15 U.S.C. § 1681c(c)", verdict: "DEFECT", tradelineIds: [g[i].id, g[j].id],
      });
    }
    // Flag 3 (one bureau only) is not run: furnishing is voluntary and no law requires reporting to every bureau.
  }

  for (const t of lines) {
    const name = itemName(t);
    const v = fieldVerdicts(t);
    const hit = (field: string) => v.find((x) => x.field === field && x.verdict !== "COMPLIANT");
    // Flag 4 — frozen balance
    const f21 = hit("F21 Current Balance");
    if (f21?.verdict === "DEFECT") add({ flag: 4, item: name, bureaus: [t.bureau], fields: "F21, F24", defect: `${BUREAU_LABEL[t.bureau]}: ${f21.note}`, cite: "CRRG § 2-3", verdict: "DEFECT", tradelineIds: [t.id] });
    // Flag 5 — chronological impossibility
    const f25 = hit("F25 DOFD");
    if (f25?.verdict === "IMPOSSIBLE") add({ flag: 5, item: name, bureaus: [t.bureau], fields: "F18, F25", defect: `${BUREAU_LABEL[t.bureau]}: ${f25.note}`, cite: "CRRG Exhibit 9 / FAQ 22", verdict: "IMPOSSIBLE", tradelineIds: [t.id] });
    const f18 = hit("F18 Payment History");
    if (f18?.verdict === "IMPOSSIBLE") add({ flag: 5, item: name, bureaus: [t.bureau], fields: "F18", defect: `${BUREAU_LABEL[t.bureau]}: ${f18.note}`, cite: "CRRG § 4-11", verdict: "IMPOSSIBLE", tradelineIds: [t.id] });
    const asAgreed = hit("F17A vs F18");
    if (asAgreed) add({ flag: 5, item: name, bureaus: [t.bureau], fields: "F17A, F18", defect: `${BUREAU_LABEL[t.bureau]}: ${asAgreed.note}`, cite: "CRRG § 2-3", verdict: "DEFECT", tradelineIds: [t.id] });
    // Flag 8 — K1
    const k1 = hit("K1 Original Creditor");
    if (k1) add({ flag: 8, item: name, bureaus: [t.bureau], fields: "K1", defect: `${BUREAU_LABEL[t.bureau]}: ${k1.note}`, cite: k1.cite ?? "CRRG § 4-38", verdict: k1.verdict as Finding["verdict"], tradelineIds: [t.id] });
    // Flag 9 — F27 after F26
    const f26 = hit("F26/F27 Closed / Last Payment");
    if (f26) add({ flag: 9, item: name, bureaus: [t.bureau], fields: "F26, F27", defect: `${BUREAU_LABEL[t.bureau]}: ${f26.note}`, cite: "CRRG § 2-3", verdict: "DEFECT", tradelineIds: [t.id] });
    // Flag 9 — payment after the balance froze
    const since = dayIndex(t.balanceSince), paid = dayIndex(t.lastPayment);
    if (since !== null && paid !== null && paid > since && (t.currentBalance ?? 0) > 0) add({ flag: 9, item: name, bureaus: [t.bureau], fields: "F21, F27", defect: `${BUREAU_LABEL[t.bureau]}: payment on ${t.lastPayment} but balance ${money(t.currentBalance)} unchanged since ${t.balanceSince}`, cite: "CRRG § 2-3", verdict: "DEFECT", tradelineIds: [t.id] });
    // Flag 10 — late purge
    const purge = hit("Purge date");
    if (purge) add({ flag: 10, item: name, bureaus: [t.bureau], fields: "F25, purge date", defect: `${BUREAU_LABEL[t.bureau]}: ${purge.note}`, cite: "15 U.S.C. § 1681c(a)(4), (c)(1)", verdict: "DEFECT", tradelineIds: [t.id] });
    // Flag 11 — stale dispute code
    const disputed = dayIndex(t.disputeDate), reported = dayIndex(t.dateReported);
    const inProgress = /^X[BCDEFHJ]$/i.test(t.ccc ?? "") && !/^XH$/i.test(t.ccc ?? "");
    const narrative = /\b(022|166)\b|DISPUT/i.test(t.specialComment ?? "");
    if (disputed !== null && reported !== null && reported - disputed > 45 && (inProgress || narrative)) add({
      flag: 11, item: name, bureaus: [t.bureau], fields: "F19, F20",
      defect: `${BUREAU_LABEL[t.bureau]}: still reports ${[t.ccc && `CCC "${t.ccc}"`, narrative && `comment "${t.specialComment}"`].filter(Boolean).join(" and ")} on ${t.dateReported}, ${reported - disputed} days after the ${t.disputeDate} dispute`,
      cite: "CRRG Exhibit 8 (clear to XH/XR after investigation)", verdict: "DEFECT", tradelineIds: [t.id],
    });
  }

  for (const [oc, buyer] of ocBuyerPairs(lines)) {
    const name = `${buyer.furnisher} (from ${oc.furnisher}) …${rootOf(buyer)}`;
    // Flag 2 — DOFD continuity OC → buyer
    if (oc.dofd && buyer.dofd && monthIndex(oc.dofd) !== monthIndex(buyer.dofd)) add({ flag: 2, item: name, bureaus: [...new Set([oc.bureau, buyer.bureau])], fields: "F25", defect: `${q(oc, `${oc.furnisher} DOFD`, oc.dofd)} vs ${q(buyer, `${buyer.furnisher} DOFD`, buyer.dofd)}`, cite: "15 U.S.C. § 1681s-2(a)(5); CRRG Exhibit 9", verdict: "DEFECT", tradelineIds: [oc.id, buyer.id] });
    if (!oc.dofd && buyer.dofd && isNegative(oc)) add({ flag: 2, item: name, bureaus: [oc.bureau], fields: "F25", defect: `${oc.furnisher} reports no DOFD while ${buyer.furnisher} reports ${buyer.dofd}`, cite: "15 U.S.C. § 1681s-2(a)(5)", verdict: "MISSING", tradelineIds: [oc.id, buyer.id] });
    // Flag 6 — OC says current/$0, buyer says a balance is owed
    const ocCode = statusCode(oc.accountStatus);
    if ((ocCode === "11" || ocCode === "13" || oc.currentBalance === 0) && (buyer.currentBalance ?? 0) > 0) add({ flag: 6, item: name, bureaus: [...new Set([oc.bureau, buyer.bureau])], fields: "F17A, F21", defect: `${q(oc, `${oc.furnisher} status`, oc.accountStatus)}, balance ${money(oc.currentBalance)} vs ${buyer.furnisher} balance ${money(buyer.currentBalance)}`, cite: "CRRG § 2-3; 15 U.S.C. § 1681s-2(a)(1)", verdict: "DEFECT", tradelineIds: [oc.id, buyer.id] });
    // Flag 7 — buyer ECOA 1 on an authorized-user account
    if (/^(3|A|AU|AUTH)/i.test(oc.ecoa ?? "") && /^(1|I|IND)/i.test(buyer.ecoa ?? "")) add({ flag: 7, item: name, bureaus: [buyer.bureau], fields: "F37", defect: `${q(oc, `${oc.furnisher} ECOA`, oc.ecoa)} (authorized user, no contractual liability) vs ${q(buyer, `${buyer.furnisher} ECOA`, buyer.ecoa)}`, cite: "CRRG Exhibit 10", verdict: "DEFECT", tradelineIds: [oc.id, buyer.id] });
    // Flag 5 — buyer DOFD on a never-late OC account
    const ocGrid = parsePaymentHistory(oc.paymentHistory);
    if (buyer.dofd && ocGrid.length && !ocGrid.some(isLate) && (ocCode === "11" || ocCode === "13")) add({ flag: 5, item: name, bureaus: [buyer.bureau], fields: "F25", defect: `${buyer.furnisher} DOFD ${buyer.dofd}, but ${oc.furnisher}'s own grid shows the account never late`, cite: "CRRG Exhibit 9", verdict: "IMPOSSIBLE", tradelineIds: [oc.id, buyer.id] });
  }

  // Flag 0 — Pass 0 re-aging defects not already reported by flags 2, 5 and 10.
  const dofdRows = dofdSchedule(lines);
  for (const r of dofdRows) {
    const t = lines.find((x) => x.id === r.tradelineId)!;
    const lateByDofdPurge = fieldVerdicts(t).some((v) => v.field === "Purge date" && v.verdict !== "COMPLIANT");
    const own = r.reasons.filter((x) => x.code === "placement" || x.code === "proxy" || x.code === "never_late" || (x.code === "purge" && !lateByDofdPurge));
    if (!own.length) continue;
    add({ flag: 0, item: r.item, bureaus: [r.bureau], fields: "F25, F18", defect: `${BUREAU_LABEL[r.bureau]}: ${own.map((x) => x.text).join(" ")}`, cite: "15 U.S.C. § 1681s-2(a)(5); § 1681c(c); CRRG Exhibit 9", verdict: own.some((x) => x.code === "placement" || x.code === "proxy" || x.code === "never_late") ? "IMPOSSIBLE" : "DEFECT", tradelineIds: [r.tradelineId] });
  }

  // Flag 12 — identifiers
  const me = identities.find((i) => i.bureau === "consumer");
  for (const id of identities.filter((i) => i.bureau !== "consumer") as (Identity & { bureau: Bureau })[]) {
    const problems: string[] = [];
    if (me?.ssnLast4 && id.ssnLast4 && me.ssnLast4.trim() !== id.ssnLast4.trim()) problems.push(`SSN last 4 "${id.ssnLast4}" (yours: ${me.ssnLast4})`);
    const myNames = (me?.names ?? "").split(/[\n;]+/).map(norm).filter(Boolean);
    const odd = (id.names ?? "").split(/[\n;]+/).map((n) => n.trim()).filter((n) => n && myNames.length && !myNames.includes(norm(n)));
    if (odd.length) problems.push(`name variants ${odd.map((n) => `"${n}"`).join(", ")}`);
    const badAddr = (id.addresses ?? "").split(/[\n;]+/).map((a) => a.trim()).filter((a) => /\b([A-Z]{3,})\1\b/i.test(a.replace(/\s+/g, " ")) || /\b(\w{3,})(\1)\b/i.test(a));
    if (badAddr.length) problems.push(`malformed address ${badAddr.map((a) => `"${a}"`).join(", ")}`);
    if (problems.length) add({ flag: 12, item: `${BUREAU_LABEL[id.bureau]} identifiers`, bureaus: [id.bureau], fields: "F30–F46", defect: problems.join("; "), cite: "15 U.S.C. § 1681e(b); CRRG § 2-3", verdict: "DEFECT", tradelineIds: [] });
  }
  const ssns = new Set(identities.filter((i) => i.bureau !== "consumer" && i.ssnLast4).map((i) => i.ssnLast4!.trim()));
  if (ssns.size > 1 && !out.some((f) => f.flag === 12 && /SSN/.test(f.defect))) add({ flag: 12, item: "SSN across bureaus", bureaus: identities.filter((i) => i.bureau !== "consumer" && i.ssnLast4).map((i) => i.bureau as Bureau), fields: "F31", defect: `Bureaus report different SSN last 4: ${[...ssns].join(" vs ")}`, cite: "15 U.S.C. § 1681e(b)", verdict: "DEFECT", tradelineIds: [] });

  return out.sort((a, b) => a.flag - b.flag || a.item.localeCompare(b.item));
}

// ── letters (Phases 5–7) ───────────────────────────────────────────────

const A7_QUOTE = "“The notice required under subparagraph (A) shall be provided to the customer prior to, or no later than 30 days after, furnishing the negative information to a consumer reporting agency described in section 1681a(p) of this title.”";

export const OUTPUT_FOOTER = "Educational litigation-support system. Not legal advice. Confirm all local rules and current statutes before filing. Reputation Tenability is not a law firm.";

/** SOP § 5C.4.3: letters identify the consumer by name, mailing address, date of birth and bureau identifiers, never the SSN. */
export type Consumer = { name?: string | null; address?: string | null; dob?: string | null };

/** SOP § 5C.1: what each bureau calls its report identifier. */
export const BUREAU_ID_LABEL: Record<Bureau, string> = { experian: "Experian Report ID #", equifax: "Equifax Confirmation #", transunion: "TransUnion File #" };
export const ID_REQUIRES_PROOF = "[REQUIRES PROOF — pull the report header page]";
const FURNISHER_ADDRESS_PROOF = "[REQUIRES PROOF — copy the furnisher address from the report's Contact Info block]";

/** The bureau identifier for each bureau, taken from the first tradeline that carries it. */
export function bureauIds(lines: Tradeline[]): Record<Bureau, string | null> {
  const out = { experian: null, equifax: null, transunion: null } as Record<Bureau, string | null>;
  for (const t of lines) if (!out[t.bureau] && t.reportNumber?.trim()) out[t.bureau] = t.reportNumber.trim();
  return out;
}
const idText = (ids: Record<Bureau, string | null>, b: Bureau) => ids[b] ?? ID_REQUIRES_PROOF;

const STREET_END = new Set(["ST", "STREET", "AVE", "AVENUE", "AV", "RD", "ROAD", "DR", "DRIVE", "BLVD", "LN", "LANE", "CT", "COURT", "WAY", "PL", "PLACE", "TER", "TERRACE", "CIR", "CIRCLE", "HWY", "PKWY", "PIKE", "TRL", "TRAIL", "LOOP", "SQ", "PLZ", "PLAZA", "ROW", "RUN", "XING", "CV", "PT", "N", "S", "E", "W", "NE", "NW", "SE", "SW"]);
const UNIT = new Set(["APT", "STE", "SUITE", "UNIT", "#", "BLDG", "RM", "DEPT", "LOT", "SPC"]);
const DIRECTION = new Set(["N", "S", "E", "W", "NE", "NW", "SE", "SW"]);
const clean = (x: string) => x.toUpperCase().replace(/\./g, "").replace(/,/g, " ").replace(/\s+/g, " ").trim();

/**
 * SOP § 5C.5: an address as two lines — NUMBER STREET NAME / CITY STATE ZIP — upper case, no commas or periods.
 * Accepts the report's own line breaks, a comma before the city, or one run-on line ("20 NW 1ST AVE MIAMI FL 33101").
 * Returns one cleaned line when the street/city split cannot be found.
 */
export function addressLines(raw: string | null | undefined): string[] {
  const text = (raw ?? "").trim();
  if (!text) return [];
  const lines = text.split(/\n+/).map(clean).filter(Boolean);
  if (lines.length > 1) return [lines.slice(0, -1).join(" "), lines[lines.length - 1]];
  // A comma may sit before the city or only before the state ("20 NW 1ST AVE MIAMI, FL 33101"), so the street is
  // found by its suffix first and the comma is used only when no suffix is found.
  const comma = text.indexOf(",");
  const byComma = comma > 0 && /[A-Za-z].*,.*[A-Za-z]{3}.*\b[A-Za-z]{2}[\s,]+\d{5}(-\d{4})?\s*$/.test(text) ? [clean(text.slice(0, comma)), clean(text.slice(comma + 1))] : null;
  const tail = /^(.*\S)\s+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/.exec(clean(text));
  if (!tail) return byComma ?? [clean(text)];
  const words = tail[1].split(" ");
  // The street ends at its first suffix (AVE, ST…) or a PO BOX number, then runs on over a trailing direction or unit.
  let cut = -1;
  for (let i = 1; i < words.length - 1 && cut < 0; i++) {
    if (STREET_END.has(words[i]) && !DIRECTION.has(words[i])) cut = i;
    else if (words[i] === "BOX" && i + 1 < words.length - 1) cut = i + 1;
  }
  if (cut < 0) return byComma ?? [clean(text)];
  for (;;) {
    if (DIRECTION.has(words[cut + 1]) && cut + 2 < words.length) cut += 1;
    else if (UNIT.has(words[cut + 1]) && cut + 3 < words.length) cut += 2;
    else break;
  }
  return [words.slice(0, cut + 1).join(" "), `${words.slice(cut + 1).join(" ")} ${tail[2]} ${tail[3]}`];
}
/** SOP § 5C.5: NAME / NUMBER STREET NAME / CITY STATE ZIP. */
export const nameAddressBlock = (name: string, address: string | null | undefined) => [clean(name), ...addressLines(address)];

const header = (c: Consumer, date: string) => [
  ...(c.name ? nameAddressBlock(c.name, c.address) : ["[REQUIRES PROOF — client's full name]", ...(c.address ? addressLines(c.address) : [])]),
  ...(c.address ? [] : ["[REQUIRES PROOF — client's mailing address]"]),
  ...(c.dob ? [`Date of birth: ${c.dob}`] : []), "", date, "",
];

/** SOP § 5C.5: a letter is ready to mail only when no bracketed placeholder is left in it. */
export const readyToMail = (text: string) => !/\[[^\]]*\]/.test(text);

/** The certified-mail line above the signature: the number once staff log it, else the plain line (never a placeholder). */
export const serviceLine = (certified?: string | null) => certified
  ? `Sent by USPS Certified Mail No. ${certified.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ")}, Return Receipt Requested.`
  : "Sent by USPS Certified Mail, Return Receipt Requested.";
/** Certified-mail numbers logged for the audit letters, by the letter's mail label. */
export type CertifiedNumbers = Record<string, string>;

/** mailLabel: a stable name for the letter (does not change as items are added), used to log its certified number. */
export type Letter = { kind: "notice_demand" | "bureau_dispute"; to: string; title: string; text: string; tradelineIds: number[]; mailLabel: string; certified: string | null };

/** SOP-FCRA-001 v2.1 § 5B: reproduced verbatim in every collection-company letter. */
export const SPECIAL_NOTE = [
  "SPECIAL NOTE TO COLLECTION COMPANIES — NOTICE OF RE-AGING OF ACCOUNT",
  "To every debt buyer and collection agency furnishing a collection tradeline: the Date of First Delinquency you report must be — and can only be — the date the underlying account FIRST went delinquent with the original creditor (the first-late month/year that immediately preceded the placement for collection or charge-off), as required by 15 U.S.C. § 1681s-2(a)(5)(A) and the continuity rule of § 1681s-2(a)(5)(B)(i)-(iii). This letter serves as your formal NOTICE OF RE-AGING OF ACCOUNT: if the DOFD you report does not predate your collection account’s Date Opened, or is later than the original creditor’s DOFD, or has moved forward across reporting periods, you are re-aging the account in violation of § 1681s-2(a)(5) and unlawfully extending the FCRA § 605(c) reporting period. You are hereby directed to (1) correct the Date of First Delinquency to the date the account first went delinquent, or (2) delete the tradeline under Metro 2 Account Status DA, and to notify all consumer reporting agencies under § 1681s-2(b)(1)(E)-(F). Verification of a re-aged DOFD is a per se failure of your reasonable investigation duty under § 1681s-2(b) and a false certification under § 1681i(a)(7).",
  "END OF SPECIAL NOTE",
];
/** Staff review note shown on the audit page, never in a mailed letter (SOP § 5C.4.2). */
export const SPECIAL_NOTE_CITE_CHECK = "[CITE-CHECK before mailing: § 1681i(a)(7) sets the consumer reporting agency's duty to describe its reinvestigation procedure; confirm it supports the “false certification” sentence against a furnisher. Delete this line before mailing.]";

const A5_QUOTE = "“A person who furnishes information to a consumer reporting agency regarding a delinquent account being placed for collection, charged to profit or loss, or subjected to any similar action shall, not later than 90 days after furnishing the information, notify the agency of the date of delinquency on the account, which shall be the month and year of the commencement of the delinquency on the account that immediately preceded the action.”";
const BAD_DOFD: DofdVerdict[] = ["RE-AGED", "IMPOSSIBLE", "CONTINUITY BREAK"];

/** Pass 0.5: the DOFD schedule rows and demands added to every furnisher letter. */
function dofdBlock(rows: DofdRow[]): string[] {
  if (!rows.length) return [];
  const collection = rows.some((r) => r.collection);
  const bad = rows.some((r) => BAD_DOFD.includes(r.verdict));
  return [
    "BLOCK 5 — DATE OF FIRST DELINQUENCY (15 U.S.C. § 1681s-2(a)(5)) — DOFD SCHEDULE",
    DOFD_HEADER, ...rows.flatMap((r) => [dofdRowText(r), ...r.reasons.map((x) => `   - ${x.text}`)]),
    ...(collection ? [
      `§ 1681s-2(a)(5)(A): ${A5_QUOTE}`,
      "1. Produce the notice of the date of delinquency you furnished to each consumer reporting agency within 90 days of first furnishing this account, with the date it was furnished.",
      "2. Identify the source of the date of first delinquency you report: § 1681s-2(a)(5)(B)(i) (the date the original creditor reported), (ii) (the date obtained from the creditor or another reliable source), or (iii) (a date set by your procedures that precedes the collection placement or charge-off).",
      "3. Correct the date of first delinquency to the first late month shown in the payment history, or delete this item.",
      ...(bad ? ["4. A furnisher that verifies a re-aged date of first delinquency has not conducted a reasonable investigation of this item under § 1681s-2(b)."] : []),
    ] : ["This account is not reported as placed for collection or charged off. The schedule is included so that any date of first delinquency reported matches the first late month in the payment history."]),
  ];
}

/** § 1681s-2(a)(7) notice demand + direct dispute: one per furnisher per negative tradeline (Blocks 1–4). */
export function noticeDemandLetters(lines: Tradeline[], findings: Finding[], consumer: Consumer, date: string, certifiedNos: CertifiedNumbers = {}): Letter[] {
  const letters: Letter[] = [];
  const schedule = dofdSchedule(lines);
  const ids5c = bureauIds(lines);
  for (const g of groups(lines).filter((g) => g.some(isNegative))) {
    const t = g[0];
    const ids = g.map((x) => x.id);
    const collection = g.some((x) => x.role !== "original_creditor");
    const mine = findings.filter((f) => f.tradelineIds.some((id) => ids.includes(id)));
    const defects = mine.length
      ? mine.map((f, i) => `${i + 1}. ${f.title} (${f.fields}): ${f.defect}. Authority: ${f.cite}.`)
      : ["I dispute the accuracy and completeness of every field of this tradeline as reported above."];
    const where = g.map((x) => `${BUREAU_LABEL[x.bureau]} (${BUREAU_ID_LABEL[x.bureau].replace(/^\S+ /, "")} ${idText(ids5c, x.bureau)})`).join("; ");
    const balances = g.map((x) => `${BUREAU_LABEL[x.bureau]} ${money(x.currentBalance)}`).join("; ");
    const address = g.find((x) => x.furnisherAddress?.trim())?.furnisherAddress?.trim();
    const mailLabel = `Credit audit: ${t.furnisher} …${rootOf(t) || "XXXX"} furnisher dispute`;
    const certified = certifiedNos[mailLabel] ?? null;
    const quoted = g.map((x) => x.excerpt ? `${BUREAU_LABEL[x.bureau]}: "${x.excerpt}"` : `${BUREAU_LABEL[x.bureau]}: [REQUIRES PROOF — paste the report's exact wording]`);
    const text = [
      ...header(consumer, date),
      ...(address ? nameAddressBlock(t.furnisher, address) : [clean(t.furnisher), FURNISHER_ADDRESS_PROOF]), "",
      `Re: Account ending ${rootOf(t) || "[XXXX]"} — Direct dispute (15 U.S.C. § 1681s-2(a)(8); 12 C.F.R. § 1022.43) and records demand${collection ? "" : ", including the § 1681s-2(a)(7) notice"}`,
      `Account: ending ${rootOf(t) || "[XXXX]"}; reported balance: ${balances}`,
      `Reported to: ${where}.`, "",
      collection ? "BLOCK 1 — ORIGINAL CREDITOR AND DOFD" : "BLOCK 1 — NOTICE OF NEGATIVE INFORMATION (§ 1681s-2(a)(7))",
      ...(collection ? [] : [`15 U.S.C. § 1681s-2(a)(7)(B)(i): ${A7_QUOTE}`]),
      collection
        ? "Identify the original creditor, and produce the original-creditor record of the date of first delinquency you report and of the balance you claim."
        : "I never received this notice.",
      ...(collection ? [] : ["", ...a7DemandBlock()]), "",
      "BLOCK 2 — VERIFICATION",
      "If a consumer reporting agency forwards my dispute, § 1681s-2(b)(1) requires a reasonable investigation of each field disputed below. A \"verified\" response should identify the records reviewed; I ask that it also state whether the § 1681s-2(a)(7) notice was given.", "",
      "BLOCK 3 — METRO 2 FIELD DEFECTS (each an independent ground for deletion)",
      "As reported:", ...quoted.map((x) => `   ${x}`), ...defects, "",
      ...dofdBlock(schedule.filter((r) => ids.includes(r.tradelineId))), "",
      ...(collection ? [...SPECIAL_NOTE, ""] : []),
      "BLOCK 4 — DEMAND AND RESERVATION",
      "Delete this tradeline (Metro 2 Status DA / ECOA Z) or correct every field listed above; notify every consumer reporting agency you furnished it to (§ 1681s-2(b)(1)(D)–(E)); and respond in writing within 30 days. I reserve all rights, including under 15 U.S.C. §§ 1681n and 1681o for any failure to investigate under § 1681s-2(b), and may submit this matter to the CFPB.", "",
      "Sincerely,", "", "______________________________", consumer.name || "[YOUR NAME]", "",
      serviceLine(certified),
    ].join("\n");
    letters.push({ kind: "notice_demand", to: t.furnisher, title: `${t.furnisher} …${rootOf(t)} — furnisher dispute and records demand`, text, tradelineIds: ids, mailLabel, certified });
  }
  return letters;
}

const dofdLine = (r: DofdRow | undefined) => r ? [`   Date of first delinquency (Exhibit A): ${r.verdict} — first late ${r.firstLate ?? "[REQUIRES PROOF]"}, reported ${r.reportedDofd ?? "[not reported]"}${r.varianceMonths ? ` (${r.varianceMonths > 0 ? "+" : ""}${r.varianceMonths} months)` : ""}.`] : [];

/** Pass 0.5 for bureau disputes: the DOFD schedule as the re-aging exhibit. */
function bureauDofdExhibit(rows: DofdRow[]): string[] {
  if (!rows.length) return [];
  return [
    "EXHIBIT A — DOFD SCHEDULE (re-aging exhibit, 15 U.S.C. § 1681s-2(a)(5) and § 1681c(c))", DOFD_HEADER,
    ...rows.flatMap((r) => [dofdRowText(r), ...r.reasons.map((x) => `   - ${x.text}`)]),
    ...(rows.some((r) => BAD_DOFD.includes(r.verdict)) ? ["For each item marked RE-AGED, IMPOSSIBLE or CONTINUITY BREAK, the date of first delinquency must be the month I was first late. Require the furnisher to correct it or delete the item, and do not report it past the purge date shown."] : []),
    "",
  ];
}

/** One dispute letter per bureau (Phase 7, items 13–17). */
export function bureauLetters(lines: Tradeline[], findings: Finding[], consumer: Consumer, date: string, certifiedNos: CertifiedNumbers = {}): Letter[] {
  const letters: Letter[] = [];
  const schedule = dofdSchedule(lines);
  const ids5c = bureauIds(lines);
  for (const bureau of BUREAUS) {
    const mine = lines.filter((t) => t.bureau === bureau && isNegative(t));
    const idFindings = findings.filter((f) => f.flag === 12 && f.bureaus.includes(bureau));
    if (!mine.length && !idFindings.length) continue;
    const reportDate = mine.find((t) => t.reportDate)?.reportDate;
    // The § 1681s-2(a)(7) duty is the creditor's: collectors and debt buyers are left out of the notice demand.
    const creditors = [...new Set(mine.filter((t) => t.role === "original_creditor").map((t) => `${t.furnisher} …${rootOf(t) || "XXXX"}`))];
    const mailLabel = `Credit audit: ${BUREAU_LABEL[bureau]} dispute`;
    const certified = certifiedNos[mailLabel] ?? null;
    const items = mine.map((t, i) => {
      const fs = findings.filter((f) => f.tradelineIds.includes(t.id));
      const reasons = fs.length ? fs.map((f) => `   - ${f.fields}: ${f.defect} (${f.cite})`) : ["   - I dispute the accuracy and completeness of this item as reported."];
      return [`${i + 1}. ${t.furnisher}, account ending ${rootOf(t) || "[XXXX]"}, balance ${money(t.currentBalance)}`,
        `   As reported: ${t.excerpt ? `"${t.excerpt}"` : "[REQUIRES PROOF — paste the report's exact wording]"}`,
        ...reasons, ...dofdLine(schedule.find((r) => r.tradelineId === t.id)), "   Requested action: DELETE, or produce the records used to verify every field listed."].join("\n");
    });
    const text = [
      ...header(consumer, date),
      ...BUREAU_ADDRESS[bureau].split("\n").map(clean), "",
      `${BUREAU_ID_LABEL[bureau]}: ${idText(ids5c, bureau)}`,
      `Re: Dispute under 15 U.S.C. § 1681i(a)${reportDate ? ` — report dated ${reportDate}` : ""}`, "",
      "I dispute the following items as inaccurate or incomplete. Each is identified by the exact report language, the specific Metro 2 field defect, and the authority it violates.", "",
      ...(items.length ? items : ["(No tradeline disputes in this letter.)"]), "",
      "Method of verification (§ 1681i(a)(7)): if any furnisher certifies these items as verified, disclose the method of verification, including whether the furnisher provided the notice required by § 1681s-2(a)(7).", "",
      ...(creditors.length ? [...a7BureauBlock(creditors), ""] : []),
      "Accuracy standard (§ 1681e(b)): reinvestigate against the CDIA Credit Reporting Resource Guide field standards, not merely by forwarding an automated dispute to the furnisher.", "",
      ...bureauDofdExhibit(schedule.filter((r) => mine.some((t) => t.id === r.tradelineId))),
      ...(idFindings.length ? ["Personal identifiers: your file contains " + idFindings.map((f) => f.defect).join("; ") + ". Correct my identifiers and re-associate every tradeline to the correct consumer.", ""] : []),
      "Sincerely,", "", "______________________________", consumer.name || "[YOUR NAME]", "",
      "Enclosures: copy of photo ID, proof of address, marked-up report pages", "",
      serviceLine(certified),
    ].join("\n");
    letters.push({ mailLabel, certified, kind: "bureau_dispute", to: BUREAU_LABEL[bureau], title: `${BUREAU_LABEL[bureau]} dispute (${mine.length} item${mine.length === 1 ? "" : "s"})`, text, tradelineIds: mine.map((t) => t.id) });
  }
  return letters;
}

/** Phase 8 escalation matrix from the mail date. */
export function escalation(mailedDate: string) {
  return [
    { day: 0, date: mailedDate, action: "Letters mailed by certified mail; log each in Proof of Service." },
    { day: 30, date: addDaysIso(mailedDate, 30), action: "No response, or \"verified\" without the records asked for: file a CFPB complaint (furnisher: § 1681s-2(b), with any (a)(7) notice gap as regulator evidence; bureau: § 1681i/§ 1681e(b))." },
    { day: 31, date: addDaysIso(mailedDate, 31), action: "Days 31–45: follow-up § 611(a) dispute citing the first dispute and the records not produced." },
    { day: 45, date: addDaysIso(mailedDate, 45), action: "After day 45: consider state-law claims and a referral to counsel; keep reports, letters and green cards under a litigation hold." },
  ];
}

export type QcItem = { check: string; ok: boolean; detail: string };

/** Section 12 quality-control checklist, computed from the audit. */
export function qualityChecks(lines: Tradeline[], identities: Identity[]): QcItem[] {
  const neg = lines.filter(isNegative);
  const noExcerpt = neg.filter((t) => !t.excerpt);
  const noGrid = neg.filter((t) => !parsePaymentHistory(t.paymentHistory).length);
  const noEcoa = neg.filter((t) => !t.ecoa);
  const buyersNoK1 = lines.filter((t) => t.role !== "original_creditor" && !t.originalCreditor);
  const bureausWithLines = new Set(lines.map((t) => t.bureau));
  const idDone = identities.some((i) => i.bureau === "consumer") && [...bureausWithLines].every((b) => identities.some((i) => i.bureau === b));
  const list = (ts: Tradeline[]) => ts.map(itemName).join(", ");
  return [
    { check: "Every negative tradeline quotes the report", ok: !noExcerpt.length, detail: noExcerpt.length ? `Add the excerpt for ${list(noExcerpt)}.` : "Done." },
    { check: "Payment grid transcribed, not summarized", ok: !noGrid.length, detail: noGrid.length ? `Transcribe the grid for ${list(noGrid)}.` : "Done." },
    { check: "ECOA code checked", ok: !noEcoa.length, detail: noEcoa.length ? `Enter ECOA for ${list(noEcoa)}.` : "Done." },
    { check: "K1 original creditor names checked", ok: !buyersNoK1.length, detail: buyersNoK1.length ? `Enter the original creditor for ${list(buyersNoK1)}.` : "Done." },
    { check: "Identifiers table completed (yours + each bureau)", ok: idDone, detail: idDone ? "Done." : "Enter your true identifiers and what each bureau reports." },
    { check: "Reports from two or more bureaus", ok: bureausWithLines.size >= 2, detail: bureausWithLines.size >= 2 ? "Done." : "Cross-bureau flags need at least two bureaus' reports." },
  ];
}

export function audit(lines: Tradeline[], identities: Identity[], consumer: Consumer, date: string, certifiedNos: CertifiedNumbers = {}) {
  const findings = runFlags(lines, identities);
  // Accounts staff left out are audited as usual but appear in no letter (and not in the DOFD schedule sent with them).
  const mailable = lines.filter((t) => !t.leftOut);
  const kept = new Set(mailable.map((t) => t.id));
  const mailFindings = findings.filter((f) => !f.tradelineIds.length || f.tradelineIds.some((id) => kept.has(id)));
  const dofd = dofdSchedule(mailable);
  return {
    findings,
    dofd,
    dofdText: dofdScheduleText(dofd),
    verdicts: lines.map((t) => ({ tradelineId: t.id, negative: isNegative(t), fields: fieldVerdicts(t) })),
    letters: [...noticeDemandLetters(mailable, mailFindings, consumer, date, certifiedNos), ...bureauLetters(mailable, mailFindings, consumer, date, certifiedNos)],
    qc: qualityChecks(lines, identities),
  };
}

/** Executive defect table as plain text. */
export function defectTable(findings: Finding[]): string {
  const rows = findings.map((f, i) => `${i + 1}. [Flag ${f.flag}] ${f.item} | ${f.bureaus.map((b) => BUREAU_LABEL[b]).join(", ")} | ${f.fields} | ${f.defect} | ${f.cite} | ${f.verdict}`);
  return ["EXECUTIVE DEFECT TABLE", "Item | Bureau(s) | Field(s) | Defect (quoted) | CRRG / Statute | Verdict", "", ...(rows.length ? rows : ["(no defects found)"]), "", OUTPUT_FOOTER].join("\n");
}
