/**
 * agent-router.ts — the back-office AI agent. It reads each of a client's uploaded or scanned documents (one per call,
 * so a long file never times out a request) together with their intake, and saves what it finds straight to the
 * back-office pages (autopilot):
 *   - every document is filed as a labeled exhibit (the evidence file, /api/bundles/fcba.zip);
 *   - credit reports → tradelines and the bureau's identity section on the Metro 2 audit, whose rule engine then
 *     produces the furnisher and bureau dispute letters;
 *   - certified-mail labels and receipts → the Proof of service register;
 *   - court papers → a court case; dated facts → the master timeline; key fields → an extraction sheet.
 * Every entry is logged on the AI agent page; one that a module rejects stays open there for staff. It copies what is
 * printed; it does not compute legal deadlines or reach legal conclusions, and nothing is mailed without staff.
 * Reputation Tenability is not a law firm.
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { agentProposals, clientProfiles, users, courtCases, documents, intakeEvents, intakeSheets, m2Identities, m2Tradelines, serviceRegister } from "@db/schema";
import { SHEET_FIELDS, cleanValues, type FieldSpec } from "@contracts/intake";
import { BUREAUS, ROLES } from "@contracts/metro2";
import { normalizeTracking } from "@contracts/service";
import { getDb } from "./queries/connection";
import { authedQuery, createRouter, officeQuery } from "./middleware";
import { blob } from "./lib/blob";
import { log } from "./lib/logger";
import { AiUnavailable, aiConfigured, extractJson, type Attachment } from "./ai/llm";
import { EventInput, addEvent, saveSheet } from "./intake-router";
import { IdentitySchema, TradelineSchema, assignReceipt, lettersAwaitingNumbers, loadAudit, saveIdentity, saveTradeline } from "./audit-router";
import { ServiceInputSchema, addServiceEntry, listServiceRegister } from "./fcba/service";
import { analyzeFcbaExhibit, fileFcbaExhibit } from "./fcba-router";
import { assertServiceArea } from "./portal-router";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const READABLE = /^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/plain)$/;
const MAX_BYTES = 20_000_000;
const sheetKeys = SHEET_FIELDS.map((f) => f.key) as [string, ...string[]];
const nullText = z.string().nullable();

/** What the model returns for one document. Every field is nullable: blank on the page means blank here. */
export const DocumentReading = z.object({
  docType: z.enum(["court_summons", "court_pleading", "credit_report", "billing_statement", "collection_letter", "repossession", "payment_record", "correspondence", "mail_receipt", "other"]),
  summary: z.string().describe("Two or three plain sentences: what the document is, who sent it, its date, the amounts. Facts only."),
  docDate: nullText.describe("The date printed on the document (YYYY-MM-DD), or null."),
  proves: z.string().describe("One factual sentence for the evidence log: what this document shows. No legal conclusions."),
  suggestedPage: z.enum(["cases", "audit", "billing_error", "disputes", "repossession", "documents"]),
  sheetTitle: nullText,
  sheet: z.array(z.object({ key: z.enum(sheetKeys), value: z.string() })),
  courtCase: z.object({
    title: z.string(), plaintiff: z.string(), defendant: z.string(), court: nullText, caseNumber: nullText, caseType: nullText,
    filedOn: nullText, servedOn: nullText, nextDeadline: nullText, deadlineLabel: nullText, notes: nullText,
    originalCreditor: nullText.describe("Debt-collection suits: the original creditor named in the complaint (e.g. the bank that issued the card), or null."),
    accountType: nullText.describe("Debt-collection suits: the account type in the complaint (e.g. credit card, personal loan), or null."),
    chargeOffDate: nullText.describe("Debt-collection suits: the charge-off date stated (YYYY-MM-DD), or null."),
    lastPaymentDate: nullText.describe("Debt-collection suits: the last payment date stated (YYYY-MM-DD), or null."),
    allegedBalance: z.number().nullable().describe("Debt-collection suits: the amount the plaintiff claims is owed, in dollars, or null."),
    courtLevel: z.enum(["small_claims", "county", "circuit", "superior", "justice", "district"]).nullable().describe("The court level printed in the caption, or null."),
  }).nullable(),
  tradelines: z.array(z.object({
    bureau: z.enum(BUREAUS), furnisher: z.string(), accountRoot: z.string(), role: z.enum(ROLES), originalCreditor: nullText,
    accountStatus: nullText, paymentHistory: nullText, specialComment: nullText, ccc: nullText, ecoa: nullText,
    creditLimit: z.number().nullable(), highCredit: z.number().nullable(), currentBalance: z.number().nullable(), pastDue: z.number().nullable(),
    dateOpened: nullText, dofd: nullText, dateClosed: nullText, lastPayment: nullText, dateReported: nullText, firstReported: nullText,
    onRecordUntil: nullText, reportDate: nullText,
    reportNumber: nullText.describe("The bureau identifier printed on the report header: Experian Report ID # (Report Number), Equifax Confirmation #, TransUnion File Number."),
    furnisherAddress: nullText.describe("The furnisher's mailing address from this account's Contact Info block, two lines: NUMBER STREET NAME, newline, CITY STATE ZIP."), excerpt: nullText,
  })),
  events: z.array(z.object({ date: z.string(), event: z.string() })),
  reportIdentity: z.object({
    bureau: z.enum(BUREAUS).nullable(), names: nullText, addresses: nullText, ssnLast4: nullText, dob: nullText,
  }).nullable().describe("Credit report only: the personal-information section exactly as the bureau prints it."),
  certifiedMail: z.array(z.object({
    trackingNumber: z.string().describe("The full certified-mail / USPS tracking number as printed (20-22 digits)."),
    addressee: nullText, mailedDate: nullText, letter: nullText.describe("What was mailed, if printed or written on the label."),
    forLetter: nullText.optional().describe("The exact label of the audit letter (from the list in the prompt) this number was mailed with, only when the receipt's addressee or address clearly matches that letter's recipient; otherwise null."),
  })).describe("Every certified-mail label, PS Form 3800 receipt or green card shown in the document."),
});
export type DocumentReading = z.infer<typeof DocumentReading>;
export type Reader = (opts: { prompt: string; system: string; attachment: Attachment }) => Promise<DocumentReading>;

const describeField = (f: FieldSpec) => `${f.key} (${f.label}; ${f.type}${f.options ? `: ${f.options.map((o) => o.value).join("|")}` : ""})`;

export const AGENT_SYSTEM = `You are the intake agent in the back office of Reputation Tenability, a consumer credit-reputation support service. Reputation Tenability is not a law firm and you give no legal advice.
You read one client document and draft entries that staff will check before anything is saved.
Rules:
- Copy only what the document shows. Never guess, infer or fill a value that is not printed. Leave unknown values null, or out of lists.
- Dates: YYYY-MM-DD, only when the full date is printed. Money: plain numbers in dollars.
- Account numbers: last digits only, never a full account or Social Security number.
- Do not calculate legal deadlines. Fill nextDeadline only with a response date printed on a court paper, and say in deadlineLabel that staff must verify it.
- No legal conclusions: do not call anything a violation, unlawful or invalid.
- courtCase only for a summons, complaint or other court paper. tradelines only for a credit report from Experian, Equifax or TransUnion (one per account per bureau).
- For each tradeline, put the report's exact wording for that account (status, balance, dates, remarks) in excerpt, copied word for word; the dispute letters quote it.
- Credit-report account dates printed as month and year only: write YYYY-MM.
- paymentHistory: transcribe EVERY month of the account's payment-history grid, oldest first, as "YYYY-MM:rating" separated by commas, with the rating exactly as printed (OK, 30, 60, 90, 120, 150, 180, CO, COLL, VS, R, FC, ND). Include the current months as well as the late ones and never summarize: the audit derives the month the customer was first late from this grid (the date of first delinquency / re-aging audit, 15 U.S.C. § 1681s-2(a)(5)).
- dofd: only the date the report labels as the date of first delinquency (e.g. "Date of 1st Delinquency", "Date of First Delinquency"). Never put the date opened, date of last activity, date of last payment or charge-off date in dofd.
- onRecordUntil: the date the report says the item remains until or will be removed ("On record until", "Estimated month and year this item will be removed").
- For collection and debt-buyer accounts, copy the original creditor name exactly as printed into originalCreditor and the collection account's date opened into dateOpened.
- reportNumber (SOP § 5C.1): on every tradeline, the bureau identifier from the report header: Experian "Report ID #" / "Report Number", Equifax "Confirmation #", TransUnion "File Number". Copy it digit for digit; leave it null if the report does not print it. Never invent one.
- furnisherAddress (SOP § 5C.4.4–5C.5, required for every tradeline whose report prints it): the furnisher's mailing address exactly as printed in that account's Contact Info / creditor contact block, as two lines separated by a newline: "NUMBER STREET NAME" (or "PO BOX 1234") then "CITY STATE ZIP" (e.g. "PO BOX 9786\nCEDAR RAPIDS IA 52409"). Never a phone number, website or a bracketed note; null only if the report prints no address for that account.
- events: dated facts printed on the document (statement date, letter date, filing date, service date), one line each.
- reportIdentity only for a credit report: copy the names, addresses (one per line), date of birth and the LAST 4 digits of the SSN as the bureau prints them.
- certifiedMail: copy every certified-mail number exactly, digit for digit, from labels, PS Form 3800 receipts and green cards. Never invent or complete a number.
- certifiedMail forLetter: when the prompt lists audit letters waiting for a certified number, set forLetter to the exact label of the letter whose recipient name or address matches the receipt's "Sent To" / addressee (the same company, even if the name is written differently, e.g. "Comenity Bank" for "ADS/COMENITY/ZALES CREDIT CARD", or the same PO box and ZIP). Use each label for at most one number. Null when no letter clearly matches.`;

function sheetValues(items: DocumentReading["sheet"]) {
  const raw: Record<string, unknown> = {};
  for (const { key, value } of items) {
    const f = SHEET_FIELDS.find((x) => x.key === key);
    if (!f || !value.trim()) continue;
    const v = value.trim();
    raw[key] = f.type === "money" ? Number(v.replace(/[$,\s]/g, "")) : f.type === "bool" ? /^(yes|true|y)$/i.test(v) : f.type === "multi" ? v.split(/\s*[,|]\s*/) : v;
  }
  // Drop any single bad value rather than the whole sheet.
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const one = cleanValues(SHEET_FIELDS, { [k]: v });
    if (!one.error && k in one.values) out[k] = one.values[k];
  }
  return out;
}

const date = (v: string | null | undefined) => (v && ISO.test(v.trim()) ? v.trim() : undefined);
/** Credit-report dates: a full date, or month and year only ("YYYY-MM"; "MM/YYYY" is converted). */
const monthOrDate = (v: string | null | undefined) => {
  const t = v?.trim() ?? "";
  if (ISO.test(t) || /^\d{4}-(0[1-9]|1[0-2])$/.test(t)) return t;
  const m = /^(0?[1-9]|1[0-2])\/(\d{4})$/.exec(t);
  return m ? `${m[2]}-${m[1].padStart(2, "0")}` : undefined;
};
const text = (v: string | null | undefined, max: number) => (v && v.trim() ? v.trim().slice(0, max) : undefined);

/** Turns a reading into proposal rows (validated against each module's own input rules). */
const EXHIBIT_CATEGORY: Record<DocumentReading["docType"], string> = {
  credit_report: "credit_reports", billing_statement: "statements", payment_record: "statements", mail_receipt: "tracking",
  collection_letter: "responses", repossession: "agreement", court_summons: "disputes", court_pleading: "disputes", correspondence: "disputes", other: "disputes",
};
const BUREAU_RE = /equifax|experian|trans\s*union/i;

export type ProposalKind = "note" | "exhibit" | "sheet" | "case" | "tradeline" | "identity" | "mail" | "event";

export function proposalsFrom(reading: DocumentReading, fileName: string) {
  const rows: Array<{ kind: ProposalKind; summary: string; payload: unknown; status: "proposed" | "info" }> = [];
  rows.push({ kind: "note", status: "info", summary: reading.summary.slice(0, 600), payload: { docType: reading.docType, suggestedPage: reading.suggestedPage, fileName } });
  rows.push({ kind: "exhibit", status: "proposed", summary: `Evidence: filed ${fileName} as an exhibit`, payload: { category: EXHIBIT_CATEGORY[reading.docType] ?? "disputes", docDate: date(reading.docDate), proves: text(reading.proves, 1000), docType: reading.docType } });
  const values = sheetValues(reading.sheet);
  if (Object.keys(values).length) rows.push({ kind: "sheet", status: "proposed", summary: `Extraction sheet: ${reading.sheetTitle || fileName}`, payload: { title: (reading.sheetTitle || fileName).slice(0, 255), values } });
  const c = reading.courtCase;
  if (c && c.title.trim().length >= 3 && c.plaintiff.trim().length >= 2 && c.defendant.trim().length >= 2) {
    const payload = {
      title: c.title.trim().slice(0, 255), plaintiff: c.plaintiff.trim().slice(0, 255), defendant: c.defendant.trim().slice(0, 255),
      court: text(c.court, 255), caseNumber: text(c.caseNumber, 120), caseType: text(c.caseType, 80) ?? "Debt collection",
      filedOn: date(c.filedOn), servedOn: date(c.servedOn), nextDeadline: date(c.nextDeadline),
      deadlineLabel: date(c.nextDeadline) ? (text(c.deadlineLabel, 100) ?? "Date printed on the paper") + " — verify" : undefined,
      notes: text(c.notes, 5000),
      originalCreditor: text(c.originalCreditor, 255), accountType: text(c.accountType, 80),
      chargeOffDate: date(c.chargeOffDate), lastPaymentDate: date(c.lastPaymentDate),
      allegedBalance: c.allegedBalance != null && c.allegedBalance >= 0 ? Math.round(c.allegedBalance) : undefined,
      courtLevel: c.courtLevel ?? undefined,
    };
    rows.push({ kind: "case", status: "proposed", summary: `Court case: ${payload.title}${payload.caseNumber ? ` (${payload.caseNumber})` : ""}`, payload });
  }
  for (const t of reading.tradelines) {
    const parsed = TradelineSchema.safeParse(Object.fromEntries(Object.entries({
      ...t, accountRoot: t.accountRoot.replace(/\D/g, "").slice(-4) || t.accountRoot.slice(-4),
      dateOpened: monthOrDate(t.dateOpened), dofd: monthOrDate(t.dofd), dateClosed: monthOrDate(t.dateClosed), lastPayment: monthOrDate(t.lastPayment), dateReported: monthOrDate(t.dateReported),
      firstReported: monthOrDate(t.firstReported), onRecordUntil: monthOrDate(t.onRecordUntil), reportDate: date(t.reportDate),
    }).filter(([, v]) => v !== null && v !== undefined && v !== "")));
    if (parsed.success) rows.push({ kind: "tradeline", status: "proposed", summary: `Tradeline: ${parsed.data.furnisher} …${parsed.data.accountRoot} (${parsed.data.bureau})`, payload: parsed.data });
  }
  for (const e of reading.events) {
    const parsed = EventInput.safeParse({ date: e.date.trim(), event: e.event.trim().slice(0, 500), source: fileName.slice(0, 255) });
    if (parsed.success) rows.push({ kind: "event", status: "proposed", summary: `Timeline ${parsed.data.date}: ${parsed.data.event}`.slice(0, 600), payload: parsed.data });
  }
  const id = reading.reportIdentity;
  if (reading.docType === "credit_report" && id?.bureau) {
    const ssn = (id.ssnLast4 ?? "").replace(/\D/g, "").slice(-4);
    const parsed = IdentitySchema.safeParse({ bureau: id.bureau, names: text(id.names, 2000) ?? null, addresses: text(id.addresses, 2000) ?? null, ssnLast4: ssn.length === 4 ? ssn : null, dob: date(id.dob) ?? null });
    if (parsed.success) rows.push({ kind: "identity", status: "proposed", summary: `Credit report audit: ${id.bureau} personal information`, payload: parsed.data });
  }
  const seen = new Set<string>();
  for (const m of reading.certifiedMail) {
    const digits = normalizeTracking(m.trackingNumber);
    if (seen.has(digits)) continue;
    seen.add(digits);
    const addressee = text(m.addressee, 500) ?? "Addressee not printed";
    const parsed = ServiceInputSchema.safeParse({
      letter: text(m.letter, 255) ?? `Letter to ${addressee.split("\n")[0]}`.slice(0, 255), addressee, trackingNumber: digits, mailedDate: date(m.mailedDate),
      letterType: BUREAU_RE.test(addressee) ? "fcra_bureau" : "other", notes: `Read by the AI agent from ${fileName}.`,
    });
    const forLetter = text(m.forLetter, 255);
    if (parsed.success) rows.push({
      kind: "mail", status: "proposed",
      summary: `Certified mail ${parsed.data.trackingNumber} to ${addressee.split("\n")[0]}${forLetter ? ` (for ${forLetter})` : ""}`.slice(0, 600),
      payload: forLetter ? { ...parsed.data, forLetter } : parsed.data,
    });
  }
  return rows;
}

const defaultReader: Reader = ({ prompt, system, attachment }) =>
  extractJson({ schema: DocumentReading, system, prompt, attachments: [attachment], effort: "medium" });

async function unreadDocuments(userId: number) {
  const db = getDb();
  // A document counts as read once it has its note (Read again removes the note).
  const done = await db.select({ id: agentProposals.documentId }).from(agentProposals)
    .where(and(eq(agentProposals.userId, userId), isNotNull(agentProposals.documentId), eq(agentProposals.kind, "note")));
  const seen = new Set(done.map((d) => d.id));
  const docs = await db.select().from(documents).where(eq(documents.userId, userId)).orderBy(asc(documents.createdAt));
  return docs.filter((d) => !seen.has(d.id));
}

/** Documents staff asked to read again: never skipped as a copy of another file already read. */
const forcedReads = new Set<number>();

/** One read at a time per client, so a client's Submit and a staff Run can't read the same document twice. */
const queues = new Map<number, Promise<unknown>>();
function oneAtATime<T>(userId: number, task: () => Promise<T>): Promise<T> {
  const next = (queues.get(userId) ?? Promise.resolve()).catch(() => undefined).then(task);
  queues.set(userId, next);
  void next.finally(() => { if (queues.get(userId) === next) queues.delete(userId); }).catch(() => undefined);
  return next;
}

/** Reads the client's next unread document and stores what the agent drafted. */
export function readNextDocument(userId: number, reader: Reader = defaultReader) {
  return oneAtATime(userId, () => readNext(userId, reader));
}

/** Why the last background read for a client stopped (e.g. the AI account is out of credit), shown on the audit page. */
const backgroundStops = new Map<number, string>();
export const backgroundStop = (userId: number) => backgroundStops.get(userId) ?? null;

/** After a client submits: reads their unread documents in the background (at most `limit`). */
const backgroundRunning = new Set<number>();
export async function readAllInBackground(userId: number, reader: Reader = defaultReader, limit = 25) {
  if (backgroundRunning.has(userId)) return; // one background read per client; a second tap adds nothing
  backgroundRunning.add(userId);
  try {
    for (let i = 0; i < limit; i++) {
      const r = await readNextDocument(userId, reader);
      if (!r.read || r.remaining === 0) break;
    }
    backgroundStops.delete(userId);
    log.info("agent: submitted file read", { userId });
    await matchReceipts(userId).catch((error) => log.warn("agent: receipt matching stopped", { userId, error: String(error) }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    backgroundStops.set(userId, message);
    log.warn("agent: background read stopped", { userId, error: message });
  } finally {
    backgroundRunning.delete(userId);
  }
}
export const backgroundReading = (userId: number) => backgroundRunning.has(userId);

// ── Receipts that reached Proof of service without a recipient ("Addressee not printed") ─────────────────
export const ReceiptMatch = z.object({
  matches: z.array(z.object({
    trackingNumber: z.string().describe("A certified-mail number from the list, digits only."),
    forLetter: nullText.describe("The exact label of the audit letter this number was mailed with, or null."),
    evidence: nullText.describe("Where the document shows it: e.g. 'page 3: number printed above the Comenity letter's recipient block'."),
    stampedAt: nullText.describe("The date and time stamped or printed for this number on the receipt, as YYYY-MM-DD HH:MM (24-hour), or null."),
  })),
});
export type ReceiptMatcher = (opts: { prompt: string; system: string; attachment: Attachment }) => Promise<z.infer<typeof ReceiptMatch>>;
const defaultMatcher: ReceiptMatcher = ({ prompt, system, attachment }) =>
  extractJson({ schema: ReceiptMatch, system, prompt, attachments: [attachment], effort: "medium" });

export const MATCH_SYSTEM = `You match certified-mail numbers to the letters they were mailed with, for the back office of Reputation Tenability (not a law firm).
You get one client document and two lists: certified-mail numbers read from it, and audit letters waiting for a number (label | recipient | address).
Rules:
- Match a number to a letter only when the document itself ties them together: the number printed or written on that letter's page, a label or envelope addressed to that recipient, a PS Form 3800 "Sent To" or green card "Article Addressed to" naming that recipient or address, or a log that lists both.
- The same company may be written differently (e.g. "Comenity Bank" for "ADS/COMENITY/ZALES CREDIT CARD"); the same PO box and ZIP also identify it.
- Never match by order, by count, or by guessing. Never use one letter for two numbers. Leave forLetter null when the document does not show the recipient for that number.
- Copy the numbers digit for digit; do not invent numbers.
- stampedAt: for every number, copy the date and time the receipt or label stamps for it (postmark, acceptance or print time), as YYYY-MM-DD HH:MM; null if none is shown.`;

/** Proof of service numbers no letter uses yet, with the documents the agent read them from. */
async function unmatchedByDocument(userId: number) {
  const db = getDb();
  const { receipts } = await loadAudit(userId);
  if (!receipts.length) return new Map<number, string[]>();
  const open = new Set(receipts.map((r) => r.trackingNumber));
  const mails = await db.select({ documentId: agentProposals.documentId, payload: agentProposals.payload }).from(agentProposals)
    .where(and(eq(agentProposals.userId, userId), eq(agentProposals.kind, "mail"), isNotNull(agentProposals.documentId)));
  const byDoc = new Map<number, string[]>();
  for (const m of mails) {
    const n = String((JSON.parse(m.payload) as { trackingNumber?: string }).trackingNumber ?? "");
    if (!open.has(n)) continue;
    byDoc.set(m.documentId!, [...new Set([...(byDoc.get(m.documentId!) ?? []), n])]);
  }
  return byDoc;
}

const matchedSignature = new Map<number, string>();
const matching = new Set<number>();

/**
 * Has the agent look again at the documents behind unmatched receipts and put each number on the letter the document
 * ties it to. Runs by itself after documents are read and when the audit opens; it only calls the AI again when the
 * open numbers or the letters waiting for one have changed.
 */
export async function matchReceipts(userId: number, matcher: ReceiptMatcher = defaultMatcher) {
  if (matching.has(userId)) return { assigned: 0, skipped: true };
  matching.add(userId);
  try {
    const letters = await lettersAwaitingNumbers(userId);
    const byDoc = letters.length ? await unmatchedByDocument(userId) : new Map<number, string[]>();
    const signature = JSON.stringify([letters.map((l) => l.mailLabel).sort(), [...byDoc.values()].flat().sort()]);
    if (!byDoc.size || matchedSignature.get(userId) === signature) return { assigned: 0, skipped: true };
    const db = getDb();
    let assigned = 0;
    const stamps = new Map<string, string>();
    for (const [documentId, numbers] of [...byDoc.entries()].slice(0, 10)) {
      const [doc] = await db.select().from(documents).where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
      if (!doc || !READABLE.test(doc.contentType ?? "") || doc.size > MAX_BYTES) continue;
      const waiting = await lettersAwaitingNumbers(userId);
      if (!waiting.length) break;
      const prompt = `Document: "${doc.fileName}".
Certified-mail numbers read from it that no letter uses yet:
${numbers.map((n) => `- ${n}`).join("\n")}
Audit letters waiting for a certified-mail number (label | recipient | address):
${waiting.map((l) => `- ${l.mailLabel} | ${l.to} | ${l.address || "address not printed"}`).join("\n")}`;
      const reply = await matcher({ prompt, system: MATCH_SYSTEM, attachment: { bytes: await blob().get(doc.fileKey), contentType: doc.contentType ?? "application/pdf", title: doc.fileName } });
      const labels = new Set(waiting.map((l) => l.mailLabel));
      const used = new Set<string>();
      for (const m of reply.matches) {
        const stamped = m.stampedAt?.trim().match(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/)?.[0];
        if (stamped) stamps.set(normalizeTracking(m.trackingNumber), stamped.replace("T", " "));
        const n = normalizeTracking(m.trackingNumber);
        if (!m.forLetter || !labels.has(m.forLetter) || used.has(m.forLetter) || !numbers.includes(n)) continue;
        if (await assignReceipt(userId, n, m.forLetter)) {
          used.add(m.forLetter);
          assigned++;
          await db.insert(agentProposals).values({ userId, documentId, kind: "note", status: "info", summary: `Certified No. ${n} put on "${m.forLetter}"${m.evidence ? ` (${m.evidence.slice(0, 200)})` : ""}.`.slice(0, 600), payload: JSON.stringify({ fileName: doc.fileName, matched: n }) });
        }
      }
    }
    assigned += await matchByMailingOrder(userId, stamps);
    // Remember what was tried, so the same numbers and letters are not sent to the AI again.
    const after = await lettersAwaitingNumbers(userId);
    const left = after.length ? await unmatchedByDocument(userId) : new Map<number, string[]>();
    matchedSignature.set(userId, JSON.stringify([after.map((l) => l.mailLabel).sort(), [...left.values()].flat().sort()]));
    if (assigned) log.info("agent: receipts matched to letters", { userId, assigned });
    return { assigned, skipped: false };
  } finally {
    matching.delete(userId);
  }
}

/**
 * Owner's mailing practice: the letters go out in the order of the Letters page, and the receipt time-stamps each
 * number. The earliest-stamped unmatched number goes on the first waiting letter, the next on the second, and so on
 * (numbers without a stamp keep the order they appear in the document). When the receipt has more numbers than
 * letters waiting, the earliest ones are the letters (owner's instruction) and the rest are marked as other mail, so
 * they are never put on a letter added later. Fewer numbers than letters: nothing is guessed.
 */
export async function matchByMailingOrder(userId: number, stamps: Map<string, string> = new Map()) {
  const db = getDb();
  const waiting = await lettersAwaitingNumbers(userId);
  if (!waiting.length) return 0;
  const otherMail = new Set((await db.select({ n: serviceRegister.trackingNumber, notes: serviceRegister.notes }).from(serviceRegister)
    .where(eq(serviceRegister.userId, userId))).filter((r) => r.notes?.includes(OTHER_MAIL)).map((r) => r.n));
  const open = new Set((await loadAudit(userId)).receipts.map((r) => r.trackingNumber).filter((n) => !otherMail.has(n)));
  const mails = await db.select({ id: agentProposals.id, documentId: agentProposals.documentId, payload: agentProposals.payload }).from(agentProposals)
    .where(and(eq(agentProposals.userId, userId), eq(agentProposals.kind, "mail"), isNotNull(agentProposals.documentId))).orderBy(asc(agentProposals.id));
  const seen = new Set<string>();
  const inDocOrder: Array<{ n: string; documentId: number; pos: number }> = [];
  for (const m of mails) {
    const n = String((JSON.parse(m.payload) as { trackingNumber?: string }).trackingNumber ?? "");
    if (!open.has(n) || seen.has(n)) continue;
    seen.add(n);
    inDocOrder.push({ n, documentId: m.documentId!, pos: inDocOrder.length });
  }
  if (inDocOrder.length < waiting.length) {
    if (inDocOrder.length) log.info("agent: mailing order not applied (fewer numbers than letters)", { userId, numbers: inDocOrder.length, letters: waiting.length });
    return 0;
  }
  const allStamped = inDocOrder.every((x) => stamps.has(x.n));
  const sorted = allStamped ? [...inDocOrder].sort((a, b) => stamps.get(a.n)!.localeCompare(stamps.get(b.n)!) || a.pos - b.pos) : inDocOrder;
  const ordered = sorted.slice(0, waiting.length);
  let assigned = 0;
  for (let i = 0; i < ordered.length; i++) {
    if (!(await assignReceipt(userId, ordered[i].n, waiting[i].mailLabel))) continue;
    assigned++;
    await db.insert(agentProposals).values({
      userId, documentId: ordered[i].documentId, kind: "note", status: "info",
      summary: `Certified No. ${ordered[i].n} put on "${waiting[i].mailLabel}" by mailing order (${allStamped ? `stamped ${stamps.get(ordered[i].n)}` : "receipt order"}; letter ${i + 1} of ${waiting.length} waiting on the Letters page).`.slice(0, 600),
      payload: JSON.stringify({ matched: ordered[i].n, by: "mailing_order" }),
    });
  }
  // The later numbers on the receipt were other mail: keep them out of future matching.
  const rest = sorted.slice(waiting.length).map((x) => x.n);
  if (assigned === waiting.length && rest.length) {
    const rows = await db.select({ id: serviceRegister.id, notes: serviceRegister.notes }).from(serviceRegister)
      .where(and(eq(serviceRegister.userId, userId), inArray(serviceRegister.trackingNumber, rest)));
    for (const r of rows) await db.update(serviceRegister).set({ notes: [r.notes, `${OTHER_MAIL}: stamped after the ${waiting.length} audit letters on the same receipt.`].filter(Boolean).join("\n") }).where(eq(serviceRegister.id, r.id));
  }
  if (assigned) log.info("agent: receipts matched by mailing order", { userId, assigned, otherMail: assigned === waiting.length ? rest.length : 0 });
  return assigned;
}
const OTHER_MAIL = "Other mail (not an audit letter)";

/** Fire-and-forget form used by page loads and the background reader. */
const matchFailedAt = new Map<number, number>();
export function matchReceiptsSoon(userId: number) {
  if (!aiConfigured() || matching.has(userId) || (matchFailedAt.get(userId) ?? 0) > Date.now() - 30 * 60_000) return;
  void matchReceipts(userId).catch((error) => {
    matchFailedAt.set(userId, Date.now()); // e.g. AI out of credit: wait before trying again
    log.warn("agent: receipt matching stopped", { userId, error: error instanceof Error ? error.message : String(error) });
  });
}

/** After a deploy: one pass over every client who has unmatched receipts and letters waiting. */
export async function matchAllReceipts() {
  if (!aiConfigured()) return;
  const users = await getDb().selectDistinct({ userId: agentProposals.userId }).from(agentProposals).where(eq(agentProposals.kind, "mail"));
  for (const { userId } of users) {
    try { await matchReceipts(userId); } catch (error) { log.warn("agent: receipt matching stopped", { userId, error: String(error) }); }
  }
}

/** What a client still has to fill in before they can submit. */
export function missingContact(p: Partial<typeof clientProfiles.$inferSelect> | undefined) {
  const need: Array<[keyof typeof clientProfiles.$inferSelect, string]> = [["fullName", "full name"], ["email", "email"], ["phone", "phone number"], ["address", "mailing address"], ["state", "state"], ["county", "county"]];
  return need.filter(([k]) => !String(p?.[k] ?? "").trim()).map(([, label]) => label);
}

/** The audit letters still waiting for a certified number, for the agent to match receipts to. */
async function awaitingList(userId: number) {
  const open = await lettersAwaitingNumbers(userId).catch(() => []);
  if (!open.length) return "";
  return `\nAudit letters waiting for a certified-mail number (label | recipient | address):\n${open.map((l) => `- ${l.mailLabel} | ${l.to} | ${l.address || "address not printed"}`).join("\n")}`;
}

async function readNext(userId: number, reader: Reader) {
  const db = getDb();
  const queue = await unreadDocuments(userId);
  const doc = queue[0];
  if (!doc) return { read: null, remaining: 0 };
  const note = (summary: string) => db.insert(agentProposals).values({ userId, documentId: doc.id, kind: "note", status: "info", summary, payload: JSON.stringify({ fileName: doc.fileName }) });
  const type = doc.contentType ?? "";
  if (!READABLE.test(type) || doc.size > MAX_BYTES) {
    await note(`${doc.fileName}: not read (${doc.size > MAX_BYTES ? "larger than 20 MB" : `the agent can't read ${type || "this file type"}`}). Review it by hand.`);
    return { read: doc.fileName, remaining: queue.length - 1 };
  }
  // The same file uploaded again (same name and size as one already read) is not read or filed twice.
  const readIds = new Set((await db.select({ id: agentProposals.documentId }).from(agentProposals)
    .where(and(eq(agentProposals.userId, userId), eq(agentProposals.kind, "note")))).map((r) => r.id));
  const twin = (await db.select({ id: documents.id, fileName: documents.fileName, size: documents.size }).from(documents).where(eq(documents.userId, userId)))
    .find((d) => d.id !== doc.id && readIds.has(d.id) && d.fileName === doc.fileName && d.size === doc.size);
  if (twin && !forcedReads.delete(doc.id)) {
    await note(`${doc.fileName}: the same file was already read; not read or filed again.`);
    return { read: doc.fileName, remaining: queue.length - 1 };
  }
  const profile = await db.query.clientProfiles.findFirst({ where: eq(clientProfiles.userId, userId) });
  const prompt = `Client intake: name ${profile?.fullName || "not given"}, state ${profile?.state ?? "not given"}, county ${profile?.county ?? "not given"}, concern "${profile?.serviceInterest ?? "not given"}".
Client's own account (their words, not evidence): ${(profile?.intakeNotes ?? "none").slice(0, 2000)}
Document: "${doc.fileName}", uploaded as "${doc.folder}".
Extraction sheet fields you may fill (key, label, type): ${SHEET_FIELDS.map(describeField).join("; ")}.${await awaitingList(userId)}`;
  try {
    const reading = await reader({ prompt, system: AGENT_SYSTEM, attachment: { bytes: await blob().get(doc.fileKey), contentType: type, title: doc.fileName } });
    // The client may have deleted their account while Claude was reading: save nothing then.
    if (!(await db.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true } }))) return { read: null, remaining: 0 };
    const rows = proposalsFrom(reading, doc.fileName);
    await db.insert(agentProposals).values(rows.map((r) => ({ userId, documentId: doc.id, kind: r.kind, status: r.status, summary: r.summary, payload: JSON.stringify(r.payload) })));
    await autopilot(userId, doc.id);
    return { read: doc.fileName, remaining: queue.length - 1 };
  } catch (error) {
    if (error instanceof AiUnavailable && error.reason !== "invalid" && error.reason !== "refused") throw new TRPCError({ code: "PRECONDITION_FAILED", message: error.message });
    log.warn("agent: document not read", { userId, documentId: doc.id, error: error instanceof Error ? error.message : String(error) });
    await note(`${doc.fileName}: the agent could not read this document. Review it by hand.`);
    return { read: doc.fileName, remaining: queue.length - 1 };
  }
}

type Applied = { skipped?: string; exhibitId?: number; warning?: string | null };

/** Fills the audit's consumer identity (used in every letter) from the intake, if staff haven't entered one. */
async function ensureConsumerIdentity(userId: number) {
  const db = getDb();
  const [me] = await db.select({ id: m2Identities.id }).from(m2Identities).where(and(eq(m2Identities.userId, userId), eq(m2Identities.bureau, "consumer")));
  if (me) return;
  const p = await db.query.clientProfiles.findFirst({ where: eq(clientProfiles.userId, userId) });
  if (p?.fullName && p.address) await saveIdentity(userId, { bureau: "consumer", names: p.fullName, addresses: p.address, ssnLast4: null, dob: null });
}

/** Saves one entry through the module's own save function. Re-reading a document never adds the same thing twice. */
async function apply(userId: number, p: typeof agentProposals.$inferSelect, exhibitId: number | null): Promise<Applied> {
  const db = getDb();
  const payload = JSON.parse(p.payload);
  switch (p.kind) {
    case "exhibit": {
      const doc = p.documentId ? await db.query.documents.findFirst({ where: and(eq(documents.id, p.documentId), eq(documents.userId, userId)) }) : undefined;
      if (!doc) throw new TRPCError({ code: "NOT_FOUND", message: "The document is no longer on file." });
      const [done] = await db.select({ payload: agentProposals.payload }).from(agentProposals)
        .where(and(eq(agentProposals.userId, userId), eq(agentProposals.documentId, doc.id), eq(agentProposals.kind, "exhibit"), eq(agentProposals.status, "accepted")));
      if (done) return { skipped: "already filed", exhibitId: JSON.parse(done.payload).exhibitId };
      const filed = await fileFcbaExhibit(userId, {
        name: doc.fileName, bytes: await blob().get(doc.fileKey), contentType: doc.contentType ?? undefined, category: payload.category, isFirstStatement: false,
        docDate: payload.docDate, source: "Client upload, read by the AI agent", proves: payload.proves,
      });
      if (payload.category === "statements" && payload.docType === "billing_statement") {
        void analyzeFcbaExhibit(userId, filed.id).catch((e) => log.warn("agent: statement analysis failed", { userId, error: e instanceof Error ? e.message : String(e) }));
      }
      return { exhibitId: filed.id };
    }
    case "sheet": {
      if (exhibitId) {
        const [same] = await db.select({ id: intakeSheets.id }).from(intakeSheets).where(and(eq(intakeSheets.userId, userId), eq(intakeSheets.exhibitId, exhibitId), eq(intakeSheets.title, payload.title)));
        if (same) { await saveSheet(userId, same.id, { title: payload.title, values: payload.values, exhibitId }); return { skipped: "updated the sheet already on file" }; }
      }
      await saveSheet(userId, null, { title: payload.title, values: payload.values, exhibitId });
      return {};
    }
    case "tradeline": {
      const t = TradelineSchema.parse(payload);
      // The same account read again may come back spelled a little differently: match on bureau, the account's last
      // digits and the furnisher name's start, so a re-read updates the tradeline instead of adding a second one.
      const key = (f: string, root: string) => `${f.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6)}|${root.replace(/\D/g, "").slice(-4)}`;
      const same = (await db.select({ id: m2Tradelines.id, furnisher: m2Tradelines.furnisher, accountRoot: m2Tradelines.accountRoot }).from(m2Tradelines)
        .where(and(eq(m2Tradelines.userId, userId), eq(m2Tradelines.bureau, t.bureau))))
        .find((x) => (x.furnisher === t.furnisher && x.accountRoot === t.accountRoot) || key(x.furnisher, x.accountRoot) === key(t.furnisher, t.accountRoot));
      await saveTradeline(userId, same?.id ?? null, t);
      return same ? { skipped: "updated the tradeline already on file" } : {};
    }
    case "identity": await saveIdentity(userId, IdentitySchema.parse(payload)); return {};
    case "mail": {
      const m = ServiceInputSchema.parse(payload);
      const forLetter = typeof payload.forLetter === "string" ? payload.forLetter : null;
      const [same] = await db.select({ id: serviceRegister.id }).from(serviceRegister).where(and(eq(serviceRegister.userId, userId), eq(serviceRegister.trackingNumber, m.trackingNumber)));
      const r = same ? null : await addServiceEntry(userId, m);
      // The number goes on the audit letter it was mailed with, so it prints there without anyone typing it.
      const onLetter = forLetter ? await assignReceipt(userId, m.trackingNumber, forLetter) : false;
      if (same) return { skipped: onLetter ? "this number was already in Proof of service; now on its letter" : "this number is already in Proof of service" };
      return { warning: r?.warning ?? null };
    }
    case "event": {
      const e = EventInput.parse(payload);
      const [same] = await db.select({ id: intakeEvents.id }).from(intakeEvents).where(and(eq(intakeEvents.userId, userId), eq(intakeEvents.date, e.date), eq(intakeEvents.event, e.event)));
      if (same) return { skipped: "already on the timeline" };
      await addEvent(userId, { ...e, exhibitId });
      return {};
    }
    case "case": {
      const profile = await db.query.clientProfiles.findFirst({ where: eq(clientProfiles.userId, userId) });
      if (!profile?.state || !profile.county) throw new TRPCError({ code: "BAD_REQUEST", message: "Set the client's state and county under Intake review → Contact first." });
      assertServiceArea(profile.state, profile.county);
      if (payload.caseNumber) {
        const [same] = await db.select({ id: courtCases.id }).from(courtCases).where(and(eq(courtCases.userId, userId), eq(courtCases.caseNumber, payload.caseNumber)));
        if (same) return { skipped: "this case number is already on file" };
      }
      await db.insert(courtCases).values({ userId, state: profile.state as "FL" | "CA", county: profile.county, ...payload });
      return {};
    }
    default: throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing to apply." });
  }
}

const ORDER: ProposalKind[] = ["exhibit", "identity", "tradeline", "mail", "case", "event", "sheet"];

/** Saves one entry and records the outcome. Errors stay on the entry, open for staff. */
async function applyOne(userId: number, p: typeof agentProposals.$inferSelect, exhibitId: number | null, staffId: number | null) {
  const db = getDb();
  try {
    const r = await apply(userId, p, exhibitId);
    const payload = r.exhibitId ? JSON.stringify({ ...JSON.parse(p.payload), exhibitId: r.exhibitId }) : p.payload;
    await db.update(agentProposals).set({ status: "accepted", payload, error: (r.skipped ?? r.warning ?? null)?.slice(0, 500) ?? null, decidedBy: staffId, decidedAt: new Date() }).where(eq(agentProposals.id, p.id));
    return r;
  } catch (error) {
    const message = error instanceof TRPCError ? error.message : error instanceof z.ZodError ? "A value didn't pass the page's checks. Enter it by hand." : "This entry could not be saved. Enter it on the page by hand.";
    await db.update(agentProposals).set({ error: message.slice(0, 500) }).where(eq(agentProposals.id, p.id));
    throw new TRPCError({ code: "BAD_REQUEST", message });
  }
}

/** Autopilot: saves every open entry of one document, the exhibit first so the rest can point to it. */
export async function autopilot(userId: number, documentId: number) {
  const db = getDb();
  await ensureConsumerIdentity(userId);
  const open = await db.select().from(agentProposals).where(and(eq(agentProposals.userId, userId), eq(agentProposals.documentId, documentId), eq(agentProposals.status, "proposed")));
  open.sort((a, b) => ORDER.indexOf(a.kind as ProposalKind) - ORDER.indexOf(b.kind as ProposalKind));
  let exhibitId: number | null = null;
  const [filed] = await db.select({ payload: agentProposals.payload }).from(agentProposals)
    .where(and(eq(agentProposals.userId, userId), eq(agentProposals.documentId, documentId), eq(agentProposals.kind, "exhibit"), eq(agentProposals.status, "accepted")));
  if (filed) exhibitId = JSON.parse(filed.payload).exhibitId ?? null;
  for (const p of open) {
    try {
      const r = await applyOne(userId, p, exhibitId, null);
      if (p.kind === "exhibit" && r.exhibitId) exhibitId = r.exhibitId;
    } catch { /* left open with its error */ }
  }
}

/** Staff retry (accept) or dismiss (reject) an entry the autopilot couldn't save. */
async function decide(userId: number, staffId: number, id: number, accept: boolean) {
  const db = getDb();
  const p = await db.query.agentProposals.findFirst({ where: and(eq(agentProposals.id, id), eq(agentProposals.userId, userId)) });
  if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "That entry was not found." });
  if (p.status !== "proposed") throw new TRPCError({ code: "CONFLICT", message: "That entry was already decided." });
  if (accept) {
    const [filed] = p.documentId ? await db.select({ payload: agentProposals.payload }).from(agentProposals)
      .where(and(eq(agentProposals.userId, userId), eq(agentProposals.documentId, p.documentId), eq(agentProposals.kind, "exhibit"), eq(agentProposals.status, "accepted"))) : [];
    await applyOne(userId, p, filed ? JSON.parse(filed.payload).exhibitId ?? null : null, staffId);
    return { ok: true };
  }
  await db.update(agentProposals).set({ status: "rejected", decidedBy: staffId, decidedAt: new Date() }).where(eq(agentProposals.id, id));
  return { ok: true };
}

/** What the agent's work produced for this client, for the AI agent page. */
async function workDone(userId: number) {
  const db = getDb();
  const [audit, service, exhibits] = await Promise.all([
    loadAudit(userId),
    listServiceRegister(userId),
    db.select({ id: agentProposals.documentId }).from(agentProposals).where(and(eq(agentProposals.userId, userId), eq(agentProposals.kind, "exhibit"), eq(agentProposals.status, "accepted"))),
  ]);
  return {
    tradelines: audit.tradelines.length,
    findings: audit.findings.length,
    letters: audit.letters.map((l) => ({ kind: l.kind, to: l.to, title: l.title })),
    certifiedMail: service.entries.map((e) => ({ id: e.id, trackingNumber: e.trackingNumber, addressee: e.addressee, mailedDate: e.mailedDate, deliveredDate: e.deliveredDate })),
    exhibits: new Set(exhibits.map((e) => e.id)).size,
  };
}

export const agentRouter = createRouter({
  /**
   * Client intake Submit: marks the file submitted for the back office and, when AI is set up, has the agent read the
   * client's documents right away. The agent only drafts; staff accept each entry.
   */
  submit: authedQuery.mutation(async ({ ctx }) => {
    const db = getDb();
    const profile = await db.query.clientProfiles.findFirst({ where: eq(clientProfiles.userId, ctx.user.id) });
    // Staff sending a file on a client's behalf need only the name and service area.
    const missing = missingContact(profile).filter((m) => !ctx.staff || ["full name", "state", "county"].includes(m));
    if (missing.length) throw new TRPCError({ code: "BAD_REQUEST", message: `Before you submit, fill in and save your ${missing.join(", ")} on the Contact tab.` });
    await db.update(clientProfiles).set({ intakeCompleted: true, submittedAt: new Date() }).where(eq(clientProfiles.userId, ctx.user.id));
    const unread = (await unreadDocuments(ctx.user.id)).length;
    const agent = aiConfigured() && unread > 0;
    if (agent) void readAllInBackground(ctx.user.id);
    log.info("intake: submitted", { userId: ctx.user.id, unread, agent, staffId: ctx.staff?.id });
    return { unread, agent };
  }),

  load: officeQuery.query(async ({ ctx }) => {
    const rows = await getDb().select().from(agentProposals).where(eq(agentProposals.userId, ctx.user.id)).orderBy(desc(agentProposals.createdAt), asc(agentProposals.id));
    return {
      aiReady: aiConfigured(),
      unread: (await unreadDocuments(ctx.user.id)).length,
      work: await workDone(ctx.user.id),
      proposals: rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as Record<string, unknown> })),
    };
  }),

  /** Reads one document; the page calls it until `remaining` is 0. */
  readNext: officeQuery.mutation(async ({ ctx }) => {
    if (!aiConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The AI agent is not set up on this server: add ANTHROPIC_API_KEY to the portal's Railway variables." });
    const result = await readNextDocument(ctx.user.id);
    log.info("agent: document read", { staffId: ctx.staff.id, clientId: ctx.user.id, remaining: result.remaining });
    return result;
  }),

  decide: officeQuery.input(z.object({ id: z.number().int().positive(), accept: z.boolean() }))
    .mutation(({ ctx, input }) => decide(ctx.user.id, ctx.staff.id, input.id, input.accept)),

  /** Accepts every open entry (optionally of one document); reports any that could not be saved. */
  acceptAll: officeQuery.input(z.object({ documentId: z.number().int().positive().nullish() }))
    .mutation(async ({ ctx, input }) => {
      const where = [eq(agentProposals.userId, ctx.user.id), eq(agentProposals.status, "proposed")];
      if (input.documentId) where.push(eq(agentProposals.documentId, input.documentId));
      const open = await getDb().select({ id: agentProposals.id }).from(agentProposals).where(and(...where));
      let accepted = 0;
      const failed: string[] = [];
      for (const { id } of open) {
        try { await decide(ctx.user.id, ctx.staff.id, id, true); accepted++; } catch (e) { failed.push(e instanceof Error ? e.message : String(e)); }
      }
      return { accepted, failed };
    }),

  /** Lets staff read a document again (e.g. after a clearer scan). Saved work stays; open entries and the note go. */
  reread: officeQuery.input(z.object({ documentId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await getDb().delete(agentProposals).where(and(eq(agentProposals.userId, ctx.user.id), eq(agentProposals.documentId, input.documentId), inArray(agentProposals.status, ["proposed", "info"])));
      forcedReads.add(input.documentId);
      log.info("agent.reread", { staffId: ctx.staff.id, clientId: ctx.user.id, documentId: input.documentId });
      return { ok: true };
    }),

  /**
   * Reads every credit report on file again with the current rules (bureau IDs, furnisher addresses, SOP § 5C),
   * in the background. Saved tradelines are updated in place; nothing already saved is deleted.
   */
  /** Whether a background read is running for this client, and why the last one stopped. */
  backgroundStatus: officeQuery.query(({ ctx }) => ({ running: backgroundReading(ctx.user.id), stop: backgroundStop(ctx.user.id) })),

  rereadCreditReports: officeQuery.mutation(async ({ ctx }) => {
    if (!aiConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The AI agent is not set up on this server: add ANTHROPIC_API_KEY to the portal's Railway variables." });
    const db = getDb();
    const rows = await db.select({ id: agentProposals.documentId }).from(agentProposals)
      .where(and(eq(agentProposals.userId, ctx.user.id), isNotNull(agentProposals.documentId), inArray(agentProposals.kind, ["tradeline", "identity"])));
    const ids = [...new Set(rows.map((r) => r.id).filter((id): id is number => id !== null))];
    if (!ids.length) return { reports: 0 };
    if (backgroundReading(ctx.user.id)) return { reports: ids.length, alreadyRunning: true };
    await db.delete(agentProposals).where(and(eq(agentProposals.userId, ctx.user.id), inArray(agentProposals.documentId, ids), inArray(agentProposals.status, ["proposed", "info"])));
    for (const id of ids) forcedReads.add(id);
    backgroundStops.delete(ctx.user.id);
    void readAllInBackground(ctx.user.id);
    log.info("agent: credit reports read again", { staffId: ctx.staff.id, clientId: ctx.user.id, reports: ids.length });
    return { reports: ids.length };
  }),
});
