/**
 * caselaw-router.ts — Case-law bank (workspace Stage 09) for the website. The app uses the same functions through
 * /api/mobile/caselaw (see mobile-route.ts). The rules live in contracts/caselaw.ts.
 *
 * Append-only (Doctrine 11): a draft can be edited or deleted until it is reviewed. After review it is locked;
 * a correction is a new entry that supersedes it, and both stay in the bank.
 */
import { and, asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authedQuery, createRouter } from "./middleware";
import { getDb } from "./queries/connection";
import { caselawEntries, caselawUses, fcbaStatements, intakeParams } from "@db/schema";
import {
  CIRCUITS, ELEMENTS, ENTRY_FOOTER, LEVELS, LEVEL_LABEL, PATTERN_BANKS, POSTURES, POSTURE_LABEL, SIDES, STATUTES, STATUTE_LABEL, TOPICS, TOPIC_LABEL,
  attachmentProblems, bankEntryLine, coverage, entryText, isCurrent, missingParts, pickQuote, precedentBlock, retrieve, shortCite, warnings, weight,
  forumFromIntake, type Draft, type Entry, type Venue,
} from "@contracts/caselaw";

const id = z.number().int().positive();
const txt = (max: number) => z.string().trim().max(max);

export const EntryInput = z.object({
  caseName: txt(300),
  citation: txt(120),
  court: txt(120),
  year: z.number().int().min(0).max(2100),
  judge: txt(200).nullish(),
  posture: z.enum(POSTURES),
  level: z.enum(LEVELS),
  circuit: z.enum(CIRCUITS).nullish(),
  state: txt(2).nullish(),
  holding: txt(2000),
  statutes: z.array(z.enum(STATUTES)).max(STATUTES.length),
  elements: z.array(txt(300)).max(30),
  issue: txt(500),
  side: z.enum(SIDES),
  winningFacts: txt(4000),
  losingFacts: txt(4000),
  damages: txt(2000),
  quotes: z.array(z.object({ text: txt(3000), pinpoint: txt(40), topic: z.enum(TOPICS).nullish() })).max(20),
  supersedesId: id.nullish(),
});
export type EntryInputT = z.infer<typeof EntryInput>;

export const UseInput = z.object({ entryId: id, quoteIndex: z.number().int().min(0).max(19), exhibitId: id, because: txt(500) });

const toDraft = (i: EntryInputT): Draft => ({
  caseName: i.caseName, citation: i.citation, court: i.court, year: i.year, judge: i.judge || null, posture: i.posture, level: i.level,
  circuit: i.circuit ?? null, state: i.state ? i.state.toUpperCase() : null, holding: i.holding, statutes: [...new Set(i.statutes)],
  elements: [...new Set(i.elements.filter(Boolean))], issue: i.issue, side: i.side, winningFacts: i.winningFacts, losingFacts: i.losingFacts,
  damages: i.damages, quotes: i.quotes.filter((q) => q.text || q.pinpoint).map((q) => ({ text: q.text, pinpoint: q.pinpoint, topic: q.topic ?? null })),
});

const parseDraft = (s: string): Draft | null => {
  try { return JSON.parse(s) as Draft; } catch { return null; }
};

export async function caseState(userId: number) {
  return (await caseVenue(userId)).state;
}

/** The case state and court system from Intake (Doctrine 12 needs both). */
export async function caseVenue(userId: number): Promise<Venue> {
  const [row] = await getDb().select({ data: intakeParams.data }).from(intakeParams).where(eq(intakeParams.userId, userId));
  try {
    const p = JSON.parse(row?.data ?? "{}") as { state?: unknown; forum?: unknown };
    const st = typeof p.state === "string" && p.state.trim() ? p.state.trim().toUpperCase().slice(0, 2) : null;
    return { state: st, forum: forumFromIntake(p.forum) };
  } catch { return { state: null, forum: null }; }
}

async function entries(userId: number): Promise<Entry[]> {
  const rows = await getDb().select().from(caselawEntries).where(eq(caselawEntries.userId, userId)).orderBy(asc(caselawEntries.id));
  const list = rows.flatMap((r) => {
    const d = parseDraft(r.data);
    return d ? [{ ...d, id: r.id, reviewed: r.reviewed, supersedesId: r.supersedesId, supersededById: null as number | null }] : [];
  });
  // A reviewed correction supersedes the entry it corrects; an unreviewed one doesn't yet.
  for (const e of list) if (e.reviewed && e.supersedesId) {
    const old = list.find((x) => x.id === e.supersedesId);
    if (old && !old.supersededById) old.supersededById = e.id;
  }
  return list;
}

/** Everything the Case-law bank shows, with weight, bank lines, retrieval and attached precedents computed. */
export async function loadCaselaw(userId: number) {
  const db = getDb();
  const [list, state, useRows, exhibits] = await Promise.all([
    entries(userId),
    caseVenue(userId),
    db.select().from(caselawUses).where(eq(caselawUses.userId, userId)).orderBy(asc(caselawUses.id)),
    db.select({ id: fcbaStatements.id, exhibitLabel: fcbaStatements.exhibitLabel, fileName: fcbaStatements.fileName, proves: fcbaStatements.proves, statute: fcbaStatements.statute })
      .from(fcbaStatements).where(eq(fcbaStatements.userId, userId)).orderBy(asc(fcbaStatements.id)),
  ]);
  const byId = new Map(list.map((e) => [e.id, e]));
  const exhibitById = new Map(exhibits.map((x) => [x.id, x]));
  return {
    caseState: state.state,
    forum: state.forum,
    entries: list.slice().reverse().map((e) => {
      const w = weight(e, state);
      return {
        ...e,
        cite: shortCite(e),
        current: isCurrent(e),
        missing: missingParts(e),
        warnings: warnings(e),
        weight: w,
        levelLabel: LEVEL_LABEL[e.level],
        postureLabel: POSTURE_LABEL[e.posture],
        statuteLabels: e.statutes.map((s) => STATUTE_LABEL[s]),
        bankLine: bankEntryLine(e, state),
        text: entryText(e, state),
      };
    }),
    uses: useRows.map((u) => {
      const e = byId.get(u.entryId) ?? null;
      const q = e?.quotes[u.quoteIndex] ?? null;
      const x = exhibitById.get(u.exhibitId) ?? null;
      return {
        id: u.id, entryId: u.entryId, quoteIndex: u.quoteIndex, exhibitId: u.exhibitId, because: u.because,
        cite: e ? shortCite(e) : "[entry missing]",
        exhibitLabel: x ? `${x.exhibitLabel} — ${x.fileName}` : "[exhibit removed]",
        problems: attachmentProblems(e, q, !!x, u.because),
        block: e && q ? precedentBlock(e, q, state, x, u.because) : "",
      };
    }),
    retrieval: STATUTES.filter((s) => s !== "other").map((s) => {
      const r = retrieve(list, { statute: s }, state);
      const pick = (e: Entry | null) => e && { id: e.id, cite: shortCite(e), quote: pickQuote(e, null), weight: weight(e, state).label };
      return { statute: s, label: STATUTE_LABEL[s], binding: pick(r.binding), persuasive: pick(r.persuasive), defense: pick(r.defense), gaps: r.gaps };
    }),
    coverage: coverage(list),
    exhibits,
    options: {
      statutes: STATUTES.map((v) => ({ value: v, label: STATUTE_LABEL[v], elements: ELEMENTS[v] })),
      topics: TOPICS.map((v) => ({ value: v, label: TOPIC_LABEL[v] })),
      postures: POSTURES.map((v) => ({ value: v, label: POSTURE_LABEL[v] })),
      levels: LEVELS.map((v) => ({ value: v, label: LEVEL_LABEL[v] })),
      circuits: [...CIRCUITS],
      patternBanks: PATTERN_BANKS.length,
    },
    footer: ENTRY_FOOTER,
  };
}

/** Retrieval for one statute and optional topic (strongest binding, persuasive, defense-side). */
export async function retrieveCaselaw(userId: number, statute: (typeof STATUTES)[number], topic: (typeof TOPICS)[number] | null) {
  const [list, state] = await Promise.all([entries(userId), caseVenue(userId)]);
  const r = retrieve(list, { statute, topic }, state);
  const pick = (e: Entry | null) => e && { id: e.id, cite: shortCite(e), quote: pickQuote(e, topic), weight: weight(e, state), holding: e.holding };
  return { binding: pick(r.binding), persuasive: pick(r.persuasive), defense: pick(r.defense), gaps: r.gaps };
}

async function ownEntry(userId: number, entryId: number) {
  const [row] = await getDb().select().from(caselawEntries).where(and(eq(caselawEntries.id, entryId), eq(caselawEntries.userId, userId)));
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That bank entry was not found." });
  return row;
}

export async function saveEntry(userId: number, entryId: number | null, input: EntryInputT) {
  const db = getDb();
  const data = JSON.stringify(toDraft(input));
  if (entryId) {
    const row = await ownEntry(userId, entryId);
    if (row.reviewed) throw new TRPCError({ code: "BAD_REQUEST", message: "Reviewed entries are locked (append-only). Add a correction instead." });
    await db.update(caselawEntries).set({ data }).where(eq(caselawEntries.id, entryId));
    return { id: entryId };
  }
  let supersedesId: number | null = null;
  if (input.supersedesId) {
    const old = await ownEntry(userId, input.supersedesId);
    if (!old.reviewed) throw new TRPCError({ code: "BAD_REQUEST", message: "Edit the draft directly — only reviewed entries need a correction." });
    const list = await entries(userId);
    if (list.find((e) => e.id === old.id)?.supersededById) throw new TRPCError({ code: "BAD_REQUEST", message: "That entry is already superseded. Correct the newest version." });
    supersedesId = old.id;
  }
  const [{ id: newId }] = await db.insert(caselawEntries).values({ userId, data, supersedesId }).$returningId();
  return { id: newId };
}

export async function removeEntry(userId: number, entryId: number) {
  const row = await ownEntry(userId, entryId);
  if (row.reviewed) throw new TRPCError({ code: "BAD_REQUEST", message: "Reviewed entries stay in the bank (append-only). Add a correction instead." });
  await getDb().delete(caselawEntries).where(eq(caselawEntries.id, entryId));
  return { ok: true };
}

/** Review gate: the user has read the entry once and checked it against the opinion. Locks it. */
export async function reviewEntry(userId: number, entryId: number) {
  const row = await ownEntry(userId, entryId);
  if (row.reviewed) return { ok: true };
  const d = parseDraft(row.data);
  const missing = d ? missingParts(d) : ["The entry could not be read."];
  if (missing.length) throw new TRPCError({ code: "BAD_REQUEST", message: `Complete the entry first: ${missing[0]}` });
  if (row.supersedesId) {
    const list = await entries(userId);
    if (list.find((e) => e.id === row.supersedesId)?.supersededById) throw new TRPCError({ code: "BAD_REQUEST", message: "Another correction already superseded that entry." });
  }
  await getDb().update(caselawEntries).set({ reviewed: true, reviewedAt: new Date() }).where(eq(caselawEntries.id, entryId));
  return { ok: true };
}

/** Attach a precedent to an Evidence Log row. Check 4b: only current entries with pinpointed quotes. */
export async function attachPrecedent(userId: number, input: z.infer<typeof UseInput>) {
  const db = getDb();
  const list = await entries(userId);
  const e = list.find((x) => x.id === input.entryId) ?? null;
  const [x] = await db.select({ id: fcbaStatements.id }).from(fcbaStatements).where(and(eq(fcbaStatements.id, input.exhibitId), eq(fcbaStatements.userId, userId)));
  const problems = attachmentProblems(e, e?.quotes[input.quoteIndex], !!x, input.because);
  if (problems.length) throw new TRPCError({ code: e ? "BAD_REQUEST" : "NOT_FOUND", message: problems[0] });
  const [{ id: newId }] = await db.insert(caselawUses).values({ userId, ...input }).$returningId();
  return { id: newId };
}

export async function removeUse(userId: number, useId: number) {
  const db = getDb();
  const [u] = await db.select({ id: caselawUses.id }).from(caselawUses).where(and(eq(caselawUses.id, useId), eq(caselawUses.userId, userId)));
  if (!u) throw new TRPCError({ code: "NOT_FOUND", message: "That attached precedent was not found." });
  await db.delete(caselawUses).where(eq(caselawUses.id, useId));
  return { ok: true };
}

export const caselawRouter = createRouter({
  load: authedQuery.query(({ ctx }) => loadCaselaw(ctx.user.id)),
  retrieve: authedQuery.input(z.object({ statute: z.enum(STATUTES), topic: z.enum(TOPICS).nullish() }))
    .query(({ ctx, input }) => retrieveCaselaw(ctx.user.id, input.statute, input.topic ?? null)),
  save: authedQuery.input(EntryInput.extend({ id: id.nullish() })).mutation(({ ctx, input }) => saveEntry(ctx.user.id, input.id ?? null, input)),
  remove: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeEntry(ctx.user.id, input.id)),
  review: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => reviewEntry(ctx.user.id, input.id)),
  attach: authedQuery.input(UseInput).mutation(({ ctx, input }) => attachPrecedent(ctx.user.id, input)),
  removeUse: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeUse(ctx.user.id, input.id)),
});
