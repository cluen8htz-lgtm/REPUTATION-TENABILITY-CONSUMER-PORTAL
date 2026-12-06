/**
 * output-router.ts — Output contract (workspace Section 13) and THE CHIEF's ship gate for the website. The app uses
 * the same functions through /api/mobile/output (see mobile-route.ts). The rules live in contracts/output.ts.
 *
 * A deliverable is a draft until every gate passes and the client ships it; shipping freezes the full text (body +
 * Section 13 block + footer) and locks the record. Nothing is ever "pending": a draft reads Needs-user-input or Verified.
 */
import { and, asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authedQuery, createRouter } from "./middleware";
import { getDb } from "./queries/connection";
import { fcbaStatements, fcbaViolationLog, outputDeliverables } from "@db/schema";
import { KINDS, KIND_LABEL, OUTPUT_FOOTER, contractBlock, fullText, gates, ready, type Context, type Deliverable } from "@contracts/output";
import { caseState, loadCaselaw } from "./caselaw-router";
import { loadDisputes } from "./dispute-router";

const id = z.number().int().positive();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date (YYYY-MM-DD).");
export const DeliverableInput = z.object({
  title: z.string().trim().min(1, "Give the document a title.").max(255),
  kind: z.enum(KINDS),
  body: z.string().max(200_000),
  exhibitId: id.nullish(),
  violationIds: z.array(id).max(50).default([]),
  precedentIds: z.array(id).max(50).default([]),
  nextStep: z.string().trim().max(500).nullish(),
  nextDate: day.nullish().or(z.literal("").transform(() => null)),
  clockBasis: z.string().trim().max(255).nullish(),
  risk: z.string().trim().max(500).nullish(),
  truthAttested: z.boolean().default(false),
});
export type DeliverableInputT = z.infer<typeof DeliverableInput>;

const ids = (s: string | null) => {
  try { const v = JSON.parse(s ?? "[]"); return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : []; } catch { return []; }
};
const hhmm = (d: Date) => d.toISOString().slice(11, 16);

async function context(userId: number): Promise<Context> {
  const db = getDb();
  const [exhibits, violations, caselaw, state] = await Promise.all([
    db.select().from(fcbaStatements).where(eq(fcbaStatements.userId, userId)).orderBy(asc(fcbaStatements.id)),
    db.select().from(fcbaViolationLog).where(eq(fcbaViolationLog.userId, userId)).orderBy(asc(fcbaViolationLog.violationDate)),
    loadCaselaw(userId),
    caseState(userId),
  ]);
  const entryById = new Map(caselaw.entries.map((e) => [e.id, e]));
  return {
    exhibits: exhibits.map((x) => ({
      id: x.id, exhibitLabel: x.exhibitLabel, fileName: x.fileName, docDate: x.docDate, source: x.source, proves: x.proves, storedAs: x.storedAs,
      folder: x.folder, createdAt: x.createdAt.toISOString(), parentId: x.parentId,
    })),
    violations: violations.map((v) => ({ id: v.id, violationDate: v.violationDate, defendant: v.defendant, statute: v.statute, basis: v.basis, solDeadline: v.solDeadline, solRule: v.solRule })),
    precedents: caselaw.uses.map((u) => ({ id: u.id, block: u.block, problems: u.problems, caseName: entryById.get(u.entryId)?.caseName ?? u.cite })),
    state,
    bankCases: caselaw.entries.filter((e) => e.reviewed && e.current).map((e) => e.caseName),
  };
}

const toDeliverable = (r: typeof outputDeliverables.$inferSelect): Deliverable => ({
  id: r.id, title: r.title, kind: r.kind, body: r.body, source: r.source, exhibitId: r.exhibitId, violationIds: ids(r.violationIds), precedentIds: ids(r.precedentIds),
  nextStep: r.nextStep, nextDate: r.nextDate, clockBasis: r.clockBasis, risk: r.risk, truthAttested: r.truthAttested, shippedAt: r.shippedAt?.toISOString() ?? null,
});

/** Every deliverable with its gates, status and the Section 13 block; plus what can be picked and imported. */
export async function loadOutput(userId: number) {
  const db = getDb();
  const [rows, ctx, disputes] = await Promise.all([
    db.select().from(outputDeliverables).where(eq(outputDeliverables.userId, userId)).orderBy(asc(outputDeliverables.id)),
    context(userId),
    loadDisputes(userId),
  ]);
  const deliverables = rows.slice().reverse().map((r) => {
    const d = toDeliverable(r);
    const g = gates(d, ctx);
    const ok = ready(g);
    return {
      ...d,
      kindLabel: KIND_LABEL[d.kind],
      gates: g,
      ready: ok,
      failing: g.filter((x) => !x.ok).length,
      status: r.shippedAt ? `Shipped ${r.shippedAt.toISOString().slice(0, 10)} ${hhmm(r.shippedAt)}` : ok ? "Verified — ready to ship" : "Needs-user-input",
      block: r.shippedAt ? null : contractBlock(d, ctx),
      text: r.shippedText ?? fullText(d, ctx),
    };
  });
  const imported = new Set(rows.map((r) => r.source).filter(Boolean));
  const importable = disputes.disputes.flatMap((d) => d.rounds.map((r) => ({
    source: `dispute-round:${r.id}`, roundId: r.id, title: `${r.label} — ${d.furnisher} ···${d.accountLast4}`, approved: r.approved,
    deadline: r.clock.deadline, basis: r.clock.basis, imported: imported.has(`dispute-round:${r.id}`),
  })));
  return {
    deliverables,
    state: ctx.state,
    exhibits: ctx.exhibits.map((x) => ({ id: x.id, label: `${x.exhibitLabel} — ${x.fileName}` })),
    violations: ctx.violations.map((v) => ({ id: v.id, label: `${v.violationDate} · ${v.defendant} · ${v.statute}`, solDeadline: v.solDeadline })),
    precedents: ctx.precedents.map((p) => ({ id: p.id, label: p.caseName, problems: p.problems })),
    importable,
    kinds: KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] })),
    footer: OUTPUT_FOOTER,
  };
}

async function own(userId: number, deliverableId: number) {
  const [r] = await getDb().select().from(outputDeliverables).where(and(eq(outputDeliverables.id, deliverableId), eq(outputDeliverables.userId, userId)));
  if (!r) throw new TRPCError({ code: "NOT_FOUND", message: "That document was not found." });
  return r;
}

async function checkRefs(userId: number, input: DeliverableInputT) {
  const ctx = await context(userId);
  if (input.exhibitId && !ctx.exhibits.some((x) => x.id === input.exhibitId)) throw new TRPCError({ code: "NOT_FOUND", message: "That exhibit was not found." });
  if (input.violationIds.some((v) => !ctx.violations.some((x) => x.id === v))) throw new TRPCError({ code: "NOT_FOUND", message: "A violation row was not found." });
  if (input.precedentIds.some((p) => !ctx.precedents.some((x) => x.id === p))) throw new TRPCError({ code: "NOT_FOUND", message: "An attached precedent was not found." });
}

const values = (i: DeliverableInputT) => ({
  title: i.title, kind: i.kind, body: i.body, exhibitId: i.exhibitId ?? null,
  violationIds: JSON.stringify([...new Set(i.violationIds)]), precedentIds: JSON.stringify([...new Set(i.precedentIds)]),
  nextStep: i.nextStep || null, nextDate: i.nextDate || null, clockBasis: i.clockBasis || null, risk: i.risk || null, truthAttested: i.truthAttested,
});

export async function saveDeliverable(userId: number, deliverableId: number | null, input: DeliverableInputT) {
  await checkRefs(userId, input);
  const db = getDb();
  if (deliverableId) {
    const r = await own(userId, deliverableId);
    if (r.shippedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "This document has shipped and is locked. Start a new version instead." });
    // Any edit clears the truthfulness confirmation unless it is sent again with the edit.
    await db.update(outputDeliverables).set(values(input)).where(eq(outputDeliverables.id, deliverableId));
    return { id: deliverableId };
  }
  const [{ id: newId }] = await db.insert(outputDeliverables).values({ userId, ...values(input) }).$returningId();
  return { id: newId };
}

/** Bring a Dispute Center letter in as a deliverable, with its response clock as the next step. */
export async function importDisputeLetter(userId: number, roundId: number) {
  const source = `dispute-round:${roundId}`;
  const db = getDb();
  const [dupe] = await db.select({ id: outputDeliverables.id }).from(outputDeliverables).where(and(eq(outputDeliverables.userId, userId), eq(outputDeliverables.source, source)));
  if (dupe) return { id: dupe.id };
  const disputes = await loadDisputes(userId);
  for (const d of disputes.disputes) {
    const r = d.rounds.find((x) => x.id === roundId);
    if (!r) continue;
    const [{ id: newId }] = await db.insert(outputDeliverables).values({
      userId, source, kind: "letter", title: `${r.label} — ${d.furnisher} ···${d.accountLast4}`.slice(0, 255), body: r.letter,
      violationIds: "[]", precedentIds: "[]",
      nextStep: r.clock.deadline ? "Check for the reinvestigation result; escalate if not corrected" : null,
      nextDate: r.clock.deadline, clockBasis: r.clock.deadline ? r.clock.basis.slice(0, 255) : null,
    }).$returningId();
    return { id: newId };
  }
  throw new TRPCError({ code: "NOT_FOUND", message: "That dispute letter was not found." });
}

export async function removeDeliverable(userId: number, deliverableId: number) {
  const r = await own(userId, deliverableId);
  if (r.shippedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Shipped documents stay on file." });
  await getDb().delete(outputDeliverables).where(eq(outputDeliverables.id, deliverableId));
  return { ok: true };
}

/** THE CHIEF: ship only when every gate passes. Freezes the full text with its Section 13 block. */
export async function shipDeliverable(userId: number, deliverableId: number) {
  const r = await own(userId, deliverableId);
  if (r.shippedAt) return { ok: true, text: r.shippedText ?? "" };
  const ctx = await context(userId);
  const d = toDeliverable(r);
  const failing = gates(d, ctx).filter((x) => !x.ok);
  if (failing.length) throw new TRPCError({ code: "BAD_REQUEST", message: `Not ready to ship: ${failing.map((x) => x.title).join("; ")}.` });
  const text = fullText(d, ctx);
  await getDb().update(outputDeliverables).set({ shippedAt: new Date(), shippedText: text }).where(eq(outputDeliverables.id, deliverableId));
  return { ok: true, text };
}

export const outputRouter = createRouter({
  load: authedQuery.query(({ ctx }) => loadOutput(ctx.user.id)),
  save: authedQuery.input(DeliverableInput.extend({ id: id.nullish() })).mutation(({ ctx, input }) => saveDeliverable(ctx.user.id, input.id ?? null, input)),
  importDispute: authedQuery.input(z.object({ roundId: id })).mutation(({ ctx, input }) => importDisputeLetter(ctx.user.id, input.roundId)),
  remove: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeDeliverable(ctx.user.id, input.id)),
  ship: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => shipDeliverable(ctx.user.id, input.id)),
});
