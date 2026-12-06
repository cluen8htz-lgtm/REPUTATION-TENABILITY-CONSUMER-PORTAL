/**
 * intake.ts — Intake module (workspace setup/questionnaire + Stage 01, Intake & Evidence Analyst). Pure; shared by
 * server, browser and (through the field specs the API returns) the Android app; unit-tested.
 *
 *   Questionnaire  Sections A–F → case-params.md
 *   Extraction     one sheet per uploaded document: identity block, dates, Metro 2 fields, statute hooks,
 *                  sequence position; the 8 field-level red flags (auto-flagged to the Metro 2 audit)
 *   Timeline       Master Timeline: Date | Event | Source Doc | Statute Triggered | Exhibit
 *                  ("Nothing enters a pleading that is not a timeline row.")
 *   Routing        theory selector + red flags → the modules to open next, missing documents, estimated clocks
 *   Review gate    a human confirms each extraction sheet before any legal stage relies on it
 *
 * Never invent facts: everything here is what the client entered. Clocks are estimates for review.
 */
import { addDays } from "./service";

// ── Field specs (the app renders its forms from these) ─────────────────────────

export type FieldType = "text" | "textarea" | "date" | "money" | "bool" | "select" | "multi";
export type FieldSpec = { key: string; label: string; type: FieldType; options?: { value: string; label: string }[]; hint?: string; max?: number };
export type SectionSpec = { id: string; title: string; blurb: string; fields: FieldSpec[] };

const opt = (pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));

export const ROLE_OPTIONS = opt([
  ["original_creditor", "Original creditor"], ["servicer", "Servicer"], ["debt_buyer", "Debt buyer"], ["collector", "Collection agency / law firm"],
]);
export const THEORY_OPTIONS = opt([
  ["fcba", "FCBA billing error"], ["fcra_metro2", "FCRA / Metro 2 reporting error"], ["collection_suit", "Collection suit (FDCPA / FCCPA)"],
  ["repossession_ucc", "Repossession / UCC"], ["tila_disclosure", "TILA disclosure"],
]);
export const DOC_OPTIONS = opt([
  ["agreement", "Cardmember agreement + rates/fees table"], ["statements", "All periodic statements"], ["bureau_reports", "Tri-bureau credit reports"],
  ["rmcr", "Score reports (RMCR)"], ["adverse_action", "Adverse-action notices"], ["correspondence", "Opponent correspondence"],
  ["usps", "USPS receipts / tracking"], ["summons", "Summons and complaint"], ["affidavit", "Affidavit of debt"],
]);
export const CAPABILITY_OPTIONS = opt([
  ["certified_mail", "Certified-mail access"], ["notary", "Notary"], ["scanner", "Scanner (or the RT Scanner app)"],
  ["templates", "Templates to upload"], ["efiling", "E-filing portal account"], ["app_sync", "App account synced"],
]);

export const QUESTIONNAIRE: SectionSpec[] = [
  { id: "A", title: "Parties", blurb: "Who is on the other side. Their role decides who the § 1602(g) creditor is and whether the Heintz attorney question applies.", fields: [
    { key: "opponentName", label: "Opponent's legal name", type: "text", max: 255 },
    { key: "opponentDba", label: "Doing business as (dba)", type: "text", max: 255 },
    { key: "opponentAddress", label: "Opponent's address", type: "textarea", max: 500 },
    { key: "opponentRole", label: "Their role", type: "select", options: ROLE_OPTIONS },
    { key: "otherParties", label: "Other parties (one per line: name, role)", type: "textarea", max: 2000 },
    { key: "captionName", label: "Your name as it appears in the caption", type: "text", max: 255 },
    { key: "proSe", label: "I am representing myself (pro se)", type: "bool" },
    { key: "opposingAttorneys", label: "Attorneys of record on the other side (each is served individually)", type: "textarea", max: 2000 },
  ] },
  { id: "B", title: "Forum", blurb: "Where the case is or will be.", fields: [
    { key: "state", label: "State", type: "text", max: 2, hint: "Two letters, e.g. FL" },
    { key: "county", label: "County", type: "text", max: 80 },
    { key: "forum", label: "Forum", type: "select", options: opt([["none", "Not filed yet"], ["state_court", "State court"], ["federal_court", "Federal court"], ["court", "Court (state or federal not chosen)"], ["aaa", "AAA arbitration"]]), hint: "State or federal decides which case law binds; most collection suits are in state court." },
    { key: "court", label: "Court and division (or AAA office)", type: "text", max: 255 },
    { key: "caseNumber", label: "Case number", type: "text", max: 80 },
    { key: "posture", label: "Your side", type: "select", options: opt([["pre_suit", "Pre-suit"], ["plaintiff", "Plaintiff / claimant"], ["defendant", "Defendant / respondent"]]) },
    { key: "noDefaultConfirmed", label: "The clerk confirmed there is no default judgment", type: "bool" },
  ] },
  { id: "C", title: "Theory selector", blurb: "Pick every theory that applies; more than one means a mixed case.", fields: [
    { key: "theories", label: "Theories", type: "multi", options: THEORY_OPTIONS },
  ] },
  { id: "D", title: "Dates and clocks", blurb: "Exact dates from the documents. Leave blank what you don't have; the timeline shows only what is entered.", fields: [
    { key: "statementDate", label: "Statement date (first statement showing the error)", type: "date" },
    { key: "deliveryDate", label: "Date that statement was delivered", type: "date" },
    { key: "lastPayment", label: "Last payment", type: "date" },
    { key: "dofd", label: "Date of first delinquency (DOFD)", type: "date" },
    { key: "firstContact", label: "First collection contact", type: "date" },
    { key: "validationNotice", label: "Validation notice received (§ 1692g)", type: "date" },
    { key: "suitServed", label: "Suit served on you", type: "date" },
    { key: "answerDeadline", label: "Answer deadline (from the summons)", type: "date" },
    { key: "repoDate", label: "Repossession date", type: "date" },
    { key: "ucc9210Demand", label: "UCC § 9-210 demand mailed", type: "date" },
    { key: "certifiedNumbers", label: "Certified-mail numbers already in hand (Proof of service pairs them)", type: "textarea", max: 2000 },
  ] },
  { id: "E", title: "Documents on hand", blurb: "What you already have. Missing documents for your theories show up under Routing.", fields: [
    { key: "documents", label: "Documents", type: "multi", options: DOC_OPTIONS },
  ] },
  { id: "F", title: "Capability", blurb: "What you can do yourself.", fields: [
    { key: "capabilities", label: "Capabilities", type: "multi", options: CAPABILITY_OPTIONS },
  ] },
];

export const SHEET_SECTIONS: SectionSpec[] = [
  { id: "identity", title: "Identity block", blurb: "Who and what the document is about.", fields: [
    { key: "furnisher", label: "Creditor / furnisher", type: "text", max: 255 },
    { key: "collector", label: "Collector (if any)", type: "text", max: 255 },
    { key: "accountLast4", label: "Account number, last digits", type: "text", max: 20 },
    { key: "amount", label: "Amount on the document", type: "money" },
    { key: "originalAmount", label: "Original amount (charge-off or placement)", type: "money" },
  ] },
  { id: "dates", title: "Dates", blurb: "Exactly as printed.", fields: [
    { key: "statementDate", label: "Statement date", type: "date" },
    { key: "dueDate", label: "Due date", type: "date" },
    { key: "dai", label: "Date of Account Information", type: "date" },
    { key: "dateOpened", label: "Date opened", type: "date" },
    { key: "dofd", label: "DOFD (Field 25)", type: "date" },
    { key: "chargeOffDate", label: "Charge-off date", type: "date" },
    { key: "lastPayment", label: "Last payment", type: "date" },
    { key: "disputeDates", label: "Dispute dates", type: "text", max: 255 },
    { key: "resultLetterDate", label: "Dispute result letter date", type: "date" },
  ] },
  { id: "metro2", title: "Metro 2 fields (visible or inferable)", blurb: "Leave blank what the document doesn't show.", fields: [
    { key: "f17a", label: "Account Status Code (17A)", type: "text", max: 4, hint: "e.g. 11, 71, 93, 97" },
    { key: "f17b", label: "Payment Rating (17B)", type: "text", max: 4 },
    { key: "f18", label: "Payment History Profile (18)", type: "text", max: 40, hint: "Most recent month first, e.g. 0001BBB" },
    { key: "f19", label: "Special Comment (19)", type: "text", max: 10 },
    { key: "f20", label: "Compliance Condition Code (20)", type: "text", max: 4, hint: "e.g. XB, XC, XF" },
    { key: "f21", label: "Current Balance (21)", type: "money" },
    { key: "f22", label: "Amount Past Due (22)", type: "money" },
    { key: "k1", label: "K1 original creditor name", type: "text", max: 255 },
    { key: "f9", label: "Account Type (9)", type: "text", max: 4 },
    { key: "f8", label: "Portfolio Type (8)", type: "select", options: opt([["", "Not shown"], ["C", "C · Line of credit"], ["I", "I · Installment"], ["M", "M · Mortgage"], ["O", "O · Open"], ["R", "R · Revolving"]]) },
    { key: "f37", label: "ECOA (37)", type: "text", max: 4 },
    { key: "f38", label: "Consumer Information Indicator (38)", type: "text", max: 4 },
  ] },
  { id: "analysis", title: "Statute hooks and sequence", blurb: "Where this document fits.", fields: [
    { key: "statuteHooks", label: "Statute hooks (which statutes this document triggers)", type: "textarea", max: 1000 },
    { key: "sequence", label: "Sequence position", type: "text", max: 255, hint: "Where it sits in the case sequence" },
    { key: "disputeOpen", label: "A dispute about this account was open when this was reported", type: "bool" },
    { key: "paidDeleted", label: "I paid this derogatory account and it was deleted instead of reported as paid", type: "bool" },
    { key: "notes", label: "Notes", type: "textarea", max: 2000 },
  ] },
];

export type Values = Record<string, string | boolean | string[] | number | null | undefined>;

const allFields = (sections: SectionSpec[]) => sections.flatMap((s) => s.fields);
export const QUESTIONNAIRE_FIELDS = allFields(QUESTIONNAIRE);
export const SHEET_FIELDS = allFields(SHEET_SECTIONS);

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Keeps only known keys with values of the right type; returns the first problem, if any. */
export function cleanValues(fields: FieldSpec[], input: Record<string, unknown>): { values: Values; error?: string } {
  const values: Values = {};
  for (const f of fields) {
    const v = input[f.key];
    if (v === undefined || v === null || v === "") continue;
    switch (f.type) {
      case "bool":
        if (typeof v !== "boolean") return { values, error: `${f.label}: expected yes or no.` };
        if (v) values[f.key] = true;
        break;
      case "money": {
        const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""));
        if (!Number.isFinite(n) || n < 0 || n > 100_000_000) return { values, error: `${f.label}: enter an amount in dollars.` };
        values[f.key] = Math.round(n * 100) / 100;
        break;
      }
      case "date":
        if (typeof v !== "string" || !ISO.test(v.trim())) return { values, error: `${f.label}: use YYYY-MM-DD.` };
        values[f.key] = v.trim();
        break;
      case "multi": {
        if (!Array.isArray(v)) return { values, error: `${f.label}: expected a list.` };
        const ok = new Set(f.options!.map((o) => o.value));
        const picked = [...new Set(v.filter((x): x is string => typeof x === "string" && ok.has(x)))];
        if (picked.length) values[f.key] = picked;
        break;
      }
      case "select":
        if (typeof v !== "string" || !f.options!.some((o) => o.value === v)) return { values, error: `${f.label}: pick one of the options.` };
        if (v) values[f.key] = v;
        break;
      default: {
        if (typeof v !== "string") return { values, error: `${f.label}: expected text.` };
        const t = v.trim();
        if (t.length > (f.max ?? 255)) return { values, error: `${f.label}: at most ${f.max ?? 255} characters.` };
        if (t) values[f.key] = t;
      }
    }
  }
  return { values };
}

const str = (v: Values, k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
const num = (v: Values, k: string) => (typeof v[k] === "number" ? (v[k] as number) : null);
const list = (v: Values, k: string) => (Array.isArray(v[k]) ? (v[k] as string[]) : []);
const label = (options: { value: string; label: string }[], value: string) => options.find((o) => o.value === value)?.label ?? value;

// ── case-params.md ─────────────────────────────────────────────────────────────

export function caseParamsMd(p: Values): string {
  const lines = ["# case-params.md", "Generated from the Case Intake Questionnaire. Values are as entered; blanks are [TBD].", ""];
  for (const s of QUESTIONNAIRE) {
    lines.push(`## SECTION ${s.id} — ${s.title.toUpperCase()}`);
    for (const f of s.fields) {
      const v = p[f.key];
      let shown: string;
      if (f.type === "bool") shown = v ? "Yes" : "No / not confirmed";
      else if (f.type === "multi") shown = list(p, f.key).map((x) => label(f.options!, x)).join("; ") || "[TBD]";
      else if (f.type === "select") shown = v ? label(f.options!, String(v)) : "[TBD]";
      else shown = v === undefined || v === null || v === "" ? "[TBD]" : String(v);
      lines.push(`- ${f.label}: ${shown}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

// ── Field-level red flags (Stage 01 → auto-flag to the Metro 2 audit) ───────────

export type RedFlag = { code: string; title: string; detail: string; cite: string; sheetIds: number[] };
export type Sheet = { id: number; exhibitLabel?: string | null; values: Values; confirmed?: boolean };

const DEROGATORY = new Set(["61", "62", "63", "64", "65", "71", "78", "80", "82", "83", "84", "88", "89", "93", "94", "95", "96", "97"]);
const COLLECTION_TYPES = new Set(["48", "0C"]);
const name = (s: Sheet) => [str(s.values, "furnisher") || str(s.values, "collector") || "Document", s.values.accountLast4 ? `…${s.values.accountLast4}` : "", s.exhibitLabel ? `(${s.exhibitLabel})` : ""].filter(Boolean).join(" ");
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function isCollection(v: Values) {
  return str(v, "f17a") === "93" || COLLECTION_TYPES.has(str(v, "f9").toUpperCase()) || !!str(v, "collector");
}

/** Embedded "B" (no history) or "D" (no history reported) between reported months in a Payment History Profile. */
export function embeddedGaps(profile: string): { b: boolean; d: boolean } {
  const p = profile.toUpperCase().replace(/[\s,|-]/g, "");
  const embedded = (ch: string) => {
    for (let i = 0; i < p.length; i++) {
      if (p[i] !== ch) continue;
      if (/[^BD]/.test(p.slice(0, i)) && /[^BD]/.test(p.slice(i + 1))) return true;
    }
    return false;
  };
  return { b: embedded("B"), d: embedded("D") };
}

export function redFlags(sheets: Sheet[]): RedFlag[] {
  const flags: RedFlag[] = [];
  const add = (code: string, title: string, s: Sheet[], detail: string, cite: string) => flags.push({ code, title, detail, cite, sheetIds: s.map((x) => x.id) });
  for (const s of sheets) {
    const v = s.values;
    const status = str(v, "f17a");
    const pastDue = num(v, "f22");
    if (status === "11" && pastDue !== null && pastDue > 0)
      add("RF-1", "Status 11 (current) with a past-due balance", [s], `${name(s)}: Account Status 11 is reported with Amount Past Due ${money(pastDue)}.`, "15 U.S.C. § 1681s-2(a)(2); Metro 2 accuracy and integrity standard");
    const dofd = str(v, "dofd");
    const co = str(v, "chargeOffDate");
    const derog = DEROGATORY.has(status) || !!co;
    if (derog && !dofd)
      add("RF-2", "DOFD missing on a derogatory account", [s], `${name(s)}: derogatory status ${status || "(charge-off)"} with no Date of First Delinquency.`, "15 U.S.C. § 1681c(c) (§ 605(c)); CRRG Exhibit 9 hierarchy");
    if (dofd && co && dofd > co)
      add("RF-2", "DOFD after the charge-off it supposedly led to", [s], `${name(s)}: DOFD ${dofd} is later than the charge-off date ${co}.`, "15 U.S.C. § 1681c(c) (§ 605(c)); CRRG Exhibit 9 hierarchy");
    if (dofd && str(v, "dai") && dofd > str(v, "dai"))
      add("RF-2", "DOFD after the Date of Account Information", [s], `${name(s)}: DOFD ${dofd} is later than the Date of Account Information ${str(v, "dai")}.`, "15 U.S.C. § 1681c(c) (§ 605(c))");
    if (isCollection(v)) {
      if (!str(v, "k1"))
        add("RF-3", "Collection tradeline without the K1 original creditor", [s], `${name(s)}: collection account with no original creditor name (K1).`, "Metro 2 K1 Segment; 15 U.S.C. § 1681s-2(a)(1)");
      const opened = str(v, "dateOpened");
      if (opened && dofd && opened > dofd)
        add("RF-3", "Date Opened reported as the collection placement date", [s], `${name(s)}: Date Opened ${opened} is after the DOFD ${dofd}, which suggests the placement date was reported instead of the original account's.`, "Metro 2 Field 10; 15 U.S.C. § 1681s-2(a)(1)");
    }
    if (v.disputeOpen === true && !str(v, "f20"))
      add("RF-4", "No Compliance Condition Code during an open dispute", [s], `${name(s)}: reported while a dispute was open, with no Compliance Condition Code (XB, or XF for an FCBA dispute).`, "15 U.S.C. § 1681s-2(a)(3); CRRG Exhibit 8");
    const gaps = embeddedGaps(str(v, "f18"));
    if (gaps.b)
      add("RF-5", "\"B\" (no history) embedded in the Payment History Profile", [s], `${name(s)}: profile "${str(v, "f18")}" has a B between reported months, which is prohibited.`, "Metro 2 Field 18; CRRG");
    if (gaps.d)
      add("RF-5", "\"D\" (no history reported) embedded in the Payment History Profile", [s], `${name(s)}: profile "${str(v, "f18")}" has a D between reported months. Allowed, but a flag: ask why months were not reported.`, "Metro 2 Field 18; CRRG");
    const bal = num(v, "f21") ?? num(v, "amount");
    const orig = num(v, "originalAmount");
    if (status === "93" && bal !== null && orig !== null && bal > orig)
      add("RF-7", "Collection balance above the original amount", [s], `${name(s)}: status 93 with balance ${money(bal)} above the original ${money(orig)}; fees or interest may be included [VERIFY against the agreement and CRRG Field 21/22 rules].`, "Metro 2 Fields 21–22; 15 U.S.C. § 1692f(1) where a collector adds unauthorized amounts");
    if (v.paidDeleted === true)
      add("RF-8", "Paid derogatory deleted instead of reported as paid", [s], `${name(s)}: the account was paid and then deleted rather than updated to paid.`, "CRRG 2-3; Metro 2 FAQ 16");
  }
  // RF-6 duplicates: same creditor (furnisher or K1) and same original amount or DOFD, different account numbers.
  for (let i = 0; i < sheets.length; i++) {
    for (let j = i + 1; j < sheets.length; j++) {
      const [a, b] = [sheets[i], sheets[j]];
      const who = (s: Sheet) => [norm(str(s.values, "furnisher")), norm(str(s.values, "k1"))].filter(Boolean);
      const sameWho = who(a).some((x) => who(b).includes(x));
      const accA = norm(str(a.values, "accountLast4"));
      const accB = norm(str(b.values, "accountLast4"));
      if (!sameWho || !accA || !accB || accA === accB) continue;
      const sameOrig = num(a.values, "originalAmount") !== null && num(a.values, "originalAmount") === num(b.values, "originalAmount");
      const sameDofd = !!str(a.values, "dofd") && str(a.values, "dofd") === str(b.values, "dofd");
      if (sameOrig || sameDofd)
        add("RF-6", "Possible duplicate tradeline (account number changed)", [a, b], `${name(a)} and ${name(b)}: same creditor and same ${sameDofd ? "DOFD" : "original amount"}, different account numbers.`, "Metro 2 L1 Segment; FAQ 21");
    }
  }
  return flags;
}

// ── Master timeline ────────────────────────────────────────────────────────────

export type TimelineRow = { date: string; event: string; source: string; statute: string; exhibit: string; origin: "intake" | "sheet" | "exhibit" | "service" | "violation" | "manual"; id?: number };

const PARAM_EVENTS: [string, string, string][] = [
  ["statementDate", "Periodic statement reflecting the error", "12 C.F.R. § 1026.13(b) (60-day notice window)"],
  ["deliveryDate", "Statement delivered", "12 C.F.R. § 1026.13(b)"],
  ["lastPayment", "Last payment", ""],
  ["dofd", "Date of first delinquency", "15 U.S.C. § 1681c(a)(4), (c)"],
  ["firstContact", "First collection contact", "15 U.S.C. § 1692g(a)"],
  ["validationNotice", "Validation notice received", "15 U.S.C. § 1692g(b) (30-day dispute window)"],
  ["suitServed", "Suit served", "Answer clock starts"],
  ["answerDeadline", "Answer deadline (per summons)", ""],
  ["repoDate", "Repossession", "UCC § 9-609"],
  ["ucc9210Demand", "UCC § 9-210 demand mailed", "UCC § 9-210(b) (14 days to respond); Fla. Stat. § 679.210(2); Cal. Com. Code § 9210(b)"],
];
const SHEET_EVENTS: [string, string, string][] = [
  ["statementDate", "Statement", ""],
  ["dateOpened", "Account opened (as reported)", ""],
  ["dofd", "DOFD (as reported)", "15 U.S.C. § 1681c(c)"],
  ["chargeOffDate", "Charge-off (as reported)", ""],
  ["lastPayment", "Last payment (as reported)", ""],
  ["resultLetterDate", "Dispute result letter", "15 U.S.C. § 1681i(a)(6)"],
];

export type TimelineInputs = {
  params: Values;
  sheets: Sheet[];
  exhibits: { exhibitLabel: string; fileName: string; docDate: string | null; proves: string | null; statute: string | null }[];
  service: { letter: string; trackingNumber: string; mailedDate: string | null; deliveredDate: string | null; letterExhibit: string | null }[];
  violations: { violationDate: string; basis: string; statute: string; exhibit: string | null }[];
  manual: { id: number; date: string; event: string; source: string | null; statute: string | null; exhibit: string | null }[];
};

export function masterTimeline(x: TimelineInputs): TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const [k, event, statute] of PARAM_EVENTS) {
    const d = str(x.params, k);
    if (d) rows.push({ date: d, event, source: "Case intake questionnaire", statute, exhibit: "", origin: "intake" });
  }
  for (const s of x.sheets) {
    for (const [k, event, statute] of SHEET_EVENTS) {
      const d = str(s.values, k);
      if (d) rows.push({ date: d, event: `${event}: ${name(s)}`, source: `Extraction sheet${s.confirmed ? "" : " [UNCONFIRMED]"}`, statute, exhibit: s.exhibitLabel ?? "", origin: "sheet" });
    }
  }
  for (const e of x.exhibits) {
    if (e.docDate) rows.push({ date: e.docDate, event: e.proves ? `${e.fileName}: ${e.proves}` : e.fileName, source: "Evidence log", statute: e.statute ?? "", exhibit: e.exhibitLabel, origin: "exhibit" });
  }
  for (const s of x.service) {
    if (s.mailedDate) rows.push({ date: s.mailedDate, event: `Mailed certified: ${s.letter} (No. ${s.trackingNumber})`, source: "Proof of service", statute: "", exhibit: s.letterExhibit ?? "", origin: "service" });
    if (s.deliveredDate) rows.push({ date: s.deliveredDate, event: `Delivered: ${s.letter}`, source: "USPS tracking (Proof of service)", statute: "", exhibit: s.letterExhibit ?? "", origin: "service" });
  }
  for (const v of x.violations) rows.push({ date: v.violationDate, event: `Violation: ${v.basis}`, source: "Violation log", statute: v.statute, exhibit: v.exhibit ?? "", origin: "violation" });
  for (const m of x.manual) rows.push({ date: m.date, event: m.event, source: m.source ?? "Entered by hand", statute: m.statute ?? "", exhibit: m.exhibit ?? "", origin: "manual", id: m.id });
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.event.localeCompare(b.event));
}

const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export function timelineCsv(rows: TimelineRow[]): string {
  return ["Date,Event,Source Doc,Statute Triggered,Exhibit", ...rows.map((r) => [r.date, r.event, r.source, r.statute, r.exhibit].map(cell).join(","))].join("\n");
}
export function timelineText(rows: TimelineRow[]): string {
  return ["MASTER TIMELINE", "Date | Event | Source Doc | Statute Triggered | Exhibit", "", ...rows.map((r) => [r.date, r.event, r.source, r.statute || "—", r.exhibit || "—"].join(" | "))].join("\n");
}

// ── Extraction sheet text ──────────────────────────────────────────────────────

export function extractionSheetText(s: Sheet, flags: RedFlag[]): string {
  const lines = [`EXTRACTION SHEET — ${name(s)}`, s.confirmed ? "Reviewed and confirmed by the client." : "NOT YET CONFIRMED: check every value against the document before any legal stage uses it.", ""];
  for (const sec of SHEET_SECTIONS) {
    lines.push(sec.title.toUpperCase());
    for (const f of sec.fields) {
      const v = s.values[f.key];
      if (v === undefined || v === null || v === "" || v === false) continue;
      lines.push(`  ${f.label}: ${f.type === "bool" ? "Yes" : f.type === "money" ? money(v as number) : f.type === "select" ? label(f.options!, String(v)) : String(v)}`);
    }
  }
  const mine = flags.filter((f) => f.sheetIds.includes(s.id));
  lines.push("", "RED FLAGS");
  lines.push(...(mine.length ? mine.map((f) => `  ${f.code} ${f.title}: ${f.detail} (${f.cite})`) : ["  None found from the values entered."]));
  return lines.join("\n");
}

// ── Routing decision, missing documents and estimated clocks ───────────────────

export type Route = { module: string; link: string; why: string; urgent?: boolean };
export type Clock = { label: string; date: string; basis: string };

const NEEDS: Record<string, string[]> = {
  fcba: ["agreement", "statements", "correspondence", "usps"],
  fcra_metro2: ["bureau_reports", "rmcr", "adverse_action", "usps"],
  collection_suit: ["summons", "affidavit", "correspondence", "statements", "agreement"],
  repossession_ucc: ["agreement", "correspondence", "usps"],
  tila_disclosure: ["agreement", "statements"],
};

function addYears(iso: string, years: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

export function clocks(p: Values): Clock[] {
  const out: Clock[] = [];
  const statement = str(p, "statementDate");
  if (statement) out.push({ label: "FCBA billing-error notice due", date: addDays(statement, 60), basis: "60 days after the first statement showing the error was sent (12 C.F.R. § 1026.13(b)(1))" });
  const validation = str(p, "validationNotice");
  if (validation) out.push({ label: "§ 1692g dispute / validation window ends", date: addDays(validation, 30), basis: "30 days after you received the validation notice (15 U.S.C. § 1692g(a)(3)–(4), (b))" });
  const contact = str(p, "firstContact");
  if (contact) out.push({ label: "FDCPA suit deadline for that contact", date: addYears(contact, 1), basis: "1 year from the violation (15 U.S.C. § 1692k(d)); each later violation has its own year" });
  const served = str(p, "suitServed");
  const state = str(p, "state").toUpperCase();
  if (served && (state === "FL" || state === "CA"))
    out.push({ label: "Answer due (estimate)", date: addDays(served, state === "FL" ? 20 : 30), basis: state === "FL" ? "20 days after service (Fla. R. Civ. P. 1.140(a)(1))" : "30 days after service (Cal. Code Civ. Proc. § 412.20(a)(3))" });
  const demand = str(p, "ucc9210Demand");
  if (demand) out.push({ label: "UCC § 9-210 response due", date: addDays(demand, 14), basis: `14 days after the secured party receives the request (UCC § 9-210(b)${state === "FL" ? "; Fla. Stat. § 679.210(2)" : state === "CA" ? "; Cal. Com. Code § 9210(b)" : ""}); count from delivery` });
  const dofd = str(p, "dofd");
  if (dofd) out.push({ label: "Negative reporting must end (estimate)", date: addYears(addDays(dofd, 180), 7), basis: "7 years after the 180-day period that starts with the delinquency (15 U.S.C. § 1681c(a)(4), (c)(1)); bureaus often remove it earlier, at DOFD + 7 years" });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function routing(p: Values, flags: RedFlag[], sheets: Sheet[]): { routes: Route[]; missingDocs: string[]; notes: string[] } {
  const theories = list(p, "theories");
  const docs = new Set(list(p, "documents"));
  const routes: Route[] = [];
  const role = str(p, "opponentRole");
  if (theories.includes("collection_suit") || str(p, "posture") === "defendant") {
    const answer = str(p, "answerDeadline") || clocks(p).find((c) => c.label.startsWith("Answer"))?.date;
    routes.push({ module: "Court cases (collection defense)", link: "/portal/cases", why: `You are being sued: calendar the answer${answer ? ` due ${answer}` : ""} first.${p.noDefaultConfirmed ? "" : " Ask the clerk to confirm there is no default judgment."}`, urgent: true });
  }
  if (theories.includes("fcba") || theories.includes("tila_disclosure"))
    routes.push({ module: "Billing error (FCBA / Reg Z)", link: "/portal/billing-error", why: "Statement forensics, the evidence and violation logs, and the billing-error notice." });
  if (theories.includes("fcra_metro2") || flags.length)
    routes.push({ module: "Credit report audit (Metro 2)", link: "/portal/audit", why: flags.length ? `${flags.length} red flag(s) from your extraction sheets go to the audit.` : "Transcribe each bureau's tradelines and run the 12-flag matrix." });
  if (theories.includes("repossession_ucc"))
    routes.push({ module: "Repossession (UCC)", link: "/portal/repossession", why: "Notice, disposition and § 9-210 accounting." });
  if (theories.length)
    routes.push({ module: "Proof of service", link: "/portal/billing-error", why: "Every letter goes certified; the register pairs each number with its letter." });
  const unconfirmed = sheets.filter((s) => !s.confirmed).length;
  if (unconfirmed) routes.unshift({ module: "Confirm extraction sheets", link: "/portal/intake", why: `${unconfirmed} sheet(s) not confirmed yet. Review gate: confirm each before any legal stage relies on it.`, urgent: true });

  const missing = new Set<string>();
  for (const t of theories) for (const d of NEEDS[t] ?? []) if (!docs.has(d)) missing.add(d);
  const notes: string[] = [];
  if (!theories.length) notes.push("Pick at least one theory in Section C so the case can be routed.");
  if (role && role !== "original_creditor" && (theories.includes("fcba") || theories.includes("tila_disclosure")))
    notes.push("Your opponent is not the original creditor. FCBA/TILA claims run against the § 1602(g) creditor; lock down who that is before relying on them (an assignee's TILA liability is limited: 15 U.S.C. § 1641).");
  if (str(p, "opposingAttorneys") && (role === "collector" || role === "debt_buyer"))
    notes.push("A lawyer who regularly collects consumer debts can be a debt collector under the FDCPA (Heintz v. Jenkins, 514 U.S. 291 (1995)). Consider each attorney of record separately.");
  if (theories.length > 1) notes.push("Mixed case: keep each theory's violations separate and cross-reference them rather than merging counts.");
  return { routes, missingDocs: [...missing].map((d) => label(DOC_OPTIONS, d)), notes };
}

export const INTAKE_FOOTER = "Estimates and drafts for your review, not legal advice. Verify every date against the documents. Reputation Tenability is not a law firm.";
