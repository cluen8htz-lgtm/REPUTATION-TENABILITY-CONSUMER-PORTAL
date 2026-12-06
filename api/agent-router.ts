/**
 * agent-router.ts — the back-office AI agent. For the client staff picked, it reads each uploaded or scanned document
 * (one per call, so a long file never times out a request) together with the client's intake, and drafts entries for
 * the back-office pages: an extraction sheet, a court case, credit-report tradelines and timeline events.
 *
 * Nothing it drafts reaches a module until staff accept it (the human review gate). It copies what is printed; it
 * does not compute legal deadlines or reach legal conclusions. Reputation Tenability is not a law firm.
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { agentProposals, clientProfiles, courtCases, documents } from "@db/schema";
import { SHEET_FIELDS, cleanValues, type FieldSpec } from "@contracts/intake";
import { BUREAUS, ROLES } from "@contracts/metro2";
import { getDb } from "./queries/connection";
import { authedQuery, createRouter, officeQuery } from "./middleware";
import { blob } from "./lib/blob";
import { log } from "./lib/logger";
import { AiUnavailable, aiConfigured, extractStructured, type Attachment } from "./ai/llm";
import { EventInput, addEvent, saveSheet } from "./intake-router";
import { TradelineSchema, saveTradeline } from "./audit-router";
import { assertServiceArea } from "./portal-router";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const READABLE = /^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/plain)$/;
const MAX_BYTES = 20_000_000;
const sheetKeys = SHEET_FIELDS.map((f) => f.key) as [string, ...string[]];
const nullText = z.string().nullable();

/** What the model returns for one document. Every field is nullable: blank on the page means blank here. */
export const DocumentReading = z.object({
  docType: z.enum(["court_summons", "court_pleading", "credit_report", "billing_statement", "collection_letter", "repossession", "payment_record", "correspondence", "other"]),
  summary: z.string().describe("Two or three plain sentences: what the document is, who sent it, its date, the amounts. Facts only."),
  suggestedPage: z.enum(["cases", "audit", "billing_error", "disputes", "repossession", "documents"]),
  sheetTitle: nullText,
  sheet: z.array(z.object({ key: z.enum(sheetKeys), value: z.string() })),
  courtCase: z.object({
    title: z.string(), plaintiff: z.string(), defendant: z.string(), court: nullText, caseNumber: nullText, caseType: nullText,
    filedOn: nullText, servedOn: nullText, nextDeadline: nullText, deadlineLabel: nullText, notes: nullText,
  }).nullable(),
  tradelines: z.array(z.object({
    bureau: z.enum(BUREAUS), furnisher: z.string(), accountRoot: z.string(), role: z.enum(ROLES), originalCreditor: nullText,
    accountStatus: nullText, paymentHistory: nullText, specialComment: nullText, ccc: nullText, ecoa: nullText,
    creditLimit: z.number().nullable(), highCredit: z.number().nullable(), currentBalance: z.number().nullable(), pastDue: z.number().nullable(),
    dateOpened: nullText, dofd: nullText, dateClosed: nullText, lastPayment: nullText, dateReported: nullText, firstReported: nullText,
    onRecordUntil: nullText, reportDate: nullText, reportNumber: nullText, excerpt: nullText,
  })),
  events: z.array(z.object({ date: z.string(), event: z.string() })),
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
- courtCase only for a summons, complaint or other court paper. tradelines only for a credit report (one per account per bureau).
- events: dated facts printed on the document (statement date, letter date, filing date, service date), one line each.`;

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
const text = (v: string | null | undefined, max: number) => (v && v.trim() ? v.trim().slice(0, max) : undefined);

/** Turns a reading into proposal rows (validated against each module's own input rules). */
export function proposalsFrom(reading: DocumentReading, fileName: string) {
  const rows: Array<{ kind: "note" | "sheet" | "case" | "tradeline" | "event"; summary: string; payload: unknown; status: "proposed" | "info" }> = [];
  rows.push({ kind: "note", status: "info", summary: reading.summary.slice(0, 600), payload: { docType: reading.docType, suggestedPage: reading.suggestedPage, fileName } });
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
    };
    rows.push({ kind: "case", status: "proposed", summary: `Court case: ${payload.title}${payload.caseNumber ? ` (${payload.caseNumber})` : ""}`, payload });
  }
  for (const t of reading.tradelines) {
    const parsed = TradelineSchema.safeParse(Object.fromEntries(Object.entries({
      ...t, accountRoot: t.accountRoot.replace(/\D/g, "").slice(-4) || t.accountRoot.slice(-4),
      dateOpened: date(t.dateOpened), dofd: date(t.dofd), dateClosed: date(t.dateClosed), lastPayment: date(t.lastPayment), dateReported: date(t.dateReported),
      firstReported: date(t.firstReported), onRecordUntil: date(t.onRecordUntil), reportDate: date(t.reportDate),
    }).filter(([, v]) => v !== null && v !== undefined && v !== "")));
    if (parsed.success) rows.push({ kind: "tradeline", status: "proposed", summary: `Tradeline: ${parsed.data.furnisher} …${parsed.data.accountRoot} (${parsed.data.bureau})`, payload: parsed.data });
  }
  for (const e of reading.events) {
    const parsed = EventInput.safeParse({ date: e.date.trim(), event: e.event.trim().slice(0, 500), source: fileName.slice(0, 255) });
    if (parsed.success) rows.push({ kind: "event", status: "proposed", summary: `Timeline ${parsed.data.date}: ${parsed.data.event}`.slice(0, 600), payload: parsed.data });
  }
  return rows;
}

const defaultReader: Reader = ({ prompt, system, attachment }) =>
  extractStructured({ schema: DocumentReading, system, prompt, attachments: [attachment], effort: "medium" });

async function unreadDocuments(userId: number) {
  const db = getDb();
  const done = await db.select({ id: agentProposals.documentId }).from(agentProposals)
    .where(and(eq(agentProposals.userId, userId), isNotNull(agentProposals.documentId)));
  const seen = new Set(done.map((d) => d.id));
  const docs = await db.select().from(documents).where(eq(documents.userId, userId)).orderBy(asc(documents.createdAt));
  return docs.filter((d) => !seen.has(d.id));
}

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

/** After a client submits: reads their unread documents in the background (at most `limit`). */
export async function readAllInBackground(userId: number, reader: Reader = defaultReader, limit = 25) {
  try {
    for (let i = 0; i < limit; i++) {
      const r = await readNextDocument(userId, reader);
      if (!r.read || r.remaining === 0) break;
    }
    log.info("agent: submitted file read", { userId });
  } catch (error) {
    log.warn("agent: background read stopped", { userId, error: error instanceof Error ? error.message : String(error) });
  }
}

/** What a client still has to fill in before they can submit. */
export function missingContact(p: Partial<typeof clientProfiles.$inferSelect> | undefined) {
  const need: Array<[keyof typeof clientProfiles.$inferSelect, string]> = [["fullName", "full name"], ["email", "email"], ["phone", "phone number"], ["address", "mailing address"], ["state", "state"], ["county", "county"]];
  return need.filter(([k]) => !String(p?.[k] ?? "").trim()).map(([, label]) => label);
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
  const profile = await db.query.clientProfiles.findFirst({ where: eq(clientProfiles.userId, userId) });
  const prompt = `Client intake: name ${profile?.fullName || "not given"}, state ${profile?.state ?? "not given"}, county ${profile?.county ?? "not given"}, concern "${profile?.serviceInterest ?? "not given"}".
Client's own account (their words, not evidence): ${(profile?.intakeNotes ?? "none").slice(0, 2000)}
Document: "${doc.fileName}", uploaded as "${doc.folder}".
Extraction sheet fields you may fill (key, label, type): ${SHEET_FIELDS.map(describeField).join("; ")}.`;
  try {
    const reading = await reader({ prompt, system: AGENT_SYSTEM, attachment: { bytes: await blob().get(doc.fileKey), contentType: type, title: doc.fileName } });
    const rows = proposalsFrom(reading, doc.fileName);
    await db.insert(agentProposals).values(rows.map((r) => ({ userId, documentId: doc.id, kind: r.kind, status: r.status, summary: r.summary, payload: JSON.stringify(r.payload) })));
    return { read: doc.fileName, remaining: queue.length - 1 };
  } catch (error) {
    if (error instanceof AiUnavailable && error.reason !== "invalid" && error.reason !== "refused") throw new TRPCError({ code: "PRECONDITION_FAILED", message: error.message });
    log.warn("agent: document not read", { userId, documentId: doc.id, error: error instanceof Error ? error.message : String(error) });
    await note(`${doc.fileName}: the agent could not read this document. Review it by hand.`);
    return { read: doc.fileName, remaining: queue.length - 1 };
  }
}

/** Applies an accepted proposal through the module's own save function. */
async function apply(userId: number, p: typeof agentProposals.$inferSelect) {
  const payload = JSON.parse(p.payload);
  switch (p.kind) {
    case "sheet": return saveSheet(userId, null, { title: payload.title, values: payload.values, exhibitId: null });
    case "tradeline": return saveTradeline(userId, null, TradelineSchema.parse(payload));
    case "event": return addEvent(userId, EventInput.parse(payload));
    case "case": {
      const profile = await getDb().query.clientProfiles.findFirst({ where: eq(clientProfiles.userId, userId) });
      if (!profile?.state || !profile.county) throw new TRPCError({ code: "BAD_REQUEST", message: "Set the client's state and county under Intake review → Contact first." });
      assertServiceArea(profile.state, profile.county);
      await getDb().insert(courtCases).values({ userId, state: profile.state as "FL" | "CA", county: profile.county, ...payload });
      return { ok: true };
    }
    default: throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing to apply." });
  }
}

async function decide(userId: number, staffId: number, id: number, accept: boolean) {
  const db = getDb();
  const p = await db.query.agentProposals.findFirst({ where: and(eq(agentProposals.id, id), eq(agentProposals.userId, userId)) });
  if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "That entry was not found." });
  if (p.status !== "proposed") throw new TRPCError({ code: "CONFLICT", message: "That entry was already decided." });
  if (accept) {
    try {
      await apply(userId, p);
    } catch (error) {
      const message = error instanceof TRPCError ? error.message : "That entry could not be saved. Enter it on the page by hand.";
      await db.update(agentProposals).set({ error: message.slice(0, 500) }).where(eq(agentProposals.id, id));
      throw new TRPCError({ code: "BAD_REQUEST", message });
    }
  }
  await db.update(agentProposals).set({ status: accept ? "accepted" : "rejected", error: null, decidedBy: staffId, decidedAt: new Date() }).where(eq(agentProposals.id, id));
  return { ok: true };
}

export const agentRouter = createRouter({
  /**
   * Client intake Submit: marks the file submitted for the back office and, when AI is set up, has the agent read the
   * client's documents right away. The agent only drafts; staff accept each entry.
   */
  submit: authedQuery.mutation(async ({ ctx }) => {
    const db = getDb();
    const profile = await db.query.clientProfiles.findFirst({ where: eq(clientProfiles.userId, ctx.user.id) });
    const missing = missingContact(profile);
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

  /** Lets staff read a document again (e.g. after the client uploads a clearer scan). Drops its open entries. */
  reread: officeQuery.input(z.object({ documentId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await getDb().delete(agentProposals).where(and(eq(agentProposals.userId, ctx.user.id), eq(agentProposals.documentId, input.documentId), inArray(agentProposals.status, ["proposed", "info"])));
      return { ok: true };
    }),
});
