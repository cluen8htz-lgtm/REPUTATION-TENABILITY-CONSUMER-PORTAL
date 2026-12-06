/**
 * template-router.ts — Template revision engine (workspace Stage 08) for the website. The app uses the same functions
 * through /api/mobile/templates (see mobile-route.ts). The rules live in contracts/template.ts; no AI is involved.
 *
 * Review gate: each change can be accepted or rejected (logged with the time); approval freezes the revised text and
 * locks the revision; only then can it go to the Output contract.
 */
import { and, asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authedQuery, createRouter } from "./middleware";
import { getDb } from "./queries/connection";
import { fcbaCaseInfo, fcbaStatements, fcbaViolationLog, intakeParams, m2Identities, outputDeliverables, templateRevisions } from "@db/schema";
import { LOCKS, LOCK_LABEL, PRIOR_STAGE, TEMPLATE_FOOTER, TEMPLATE_KINDS, TEMPLATE_KIND_LABEL, isFiling, revise, type Facts, type TemplateKind } from "@contracts/template";
import type { ExhibitRef, ViolationRef } from "@contracts/output";
import { loadDisputes } from "./dispute-router";
import { saveDeliverable } from "./output-router";

const id = z.number().int().positive();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date (YYYY-MM-DD).");
export const Selections = z.object({
  exhibitIds: z.array(id).max(60).default([]),
  priorExhibitIds: z.array(id).max(20).default([]),
  filedAsId: id.nullish(),
  disputeId: id.nullish(),
  violationIds: z.array(id).max(50).default([]),
  startDate: day.nullish().or(z.literal("").transform(() => null)),
});
export const TemplateInput = z.object({
  title: z.string().trim().min(1, "Give the template a title.").max(255),
  kind: z.enum(TEMPLATE_KINDS),
  original: z.string().trim().min(1, "Paste the template text.").max(200_000),
  selections: Selections,
});
export type TemplateInputT = z.infer<typeof TemplateInput>;
type Sel = z.infer<typeof Selections>;
type LogEntry = { at: string; action: string };

const parse = <T,>(s: string | null, fallback: T): T => {
  try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
};
const first = (s: string | null | undefined) => s?.split(/[\n;]/)[0]?.trim() || null;

async function context(userId: number) {
  const db = getDb();
  const [exhibits, violations, params, me, info, disputes] = await Promise.all([
    db.select().from(fcbaStatements).where(eq(fcbaStatements.userId, userId)).orderBy(asc(fcbaStatements.id)),
    db.select().from(fcbaViolationLog).where(eq(fcbaViolationLog.userId, userId)).orderBy(asc(fcbaViolationLog.violationDate)),
    db.select({ data: intakeParams.data }).from(intakeParams).where(eq(intakeParams.userId, userId)),
    db.select().from(m2Identities).where(and(eq(m2Identities.userId, userId), eq(m2Identities.bureau, "consumer"))),
    db.query.fcbaCaseInfo.findFirst({ where: eq(fcbaCaseInfo.userId, userId) }),
    loadDisputes(userId),
  ]);
  const p = parse<Record<string, unknown>>(params[0]?.data ?? null, {});
  const s = (k: string) => (typeof p[k] === "string" && (p[k] as string).trim() ? (p[k] as string).trim() : null);
  const ex: ExhibitRef[] = exhibits.map((x) => ({
    id: x.id, exhibitLabel: x.exhibitLabel, fileName: x.fileName, docDate: x.docDate, source: x.source, proves: x.proves, storedAs: x.storedAs,
    folder: x.folder, createdAt: x.createdAt.toISOString(), parentId: x.parentId,
  }));
  const vs: ViolationRef[] = violations.map((v) => ({ id: v.id, violationDate: v.violationDate, defendant: v.defendant, statute: v.statute, basis: v.basis, solDeadline: v.solDeadline, solRule: v.solRule }));
  const posture = s("posture");
  return {
    exhibits: ex, violations: vs, disputes: disputes.disputes,
    state: s("state")?.toUpperCase().slice(0, 2) ?? null,
    posture: (posture === "plaintiff" || posture === "defendant" || posture === "pre_suit" ? posture : null) as "plaintiff" | "defendant" | "pre_suit" | null,
    base: {
      yourName: s("captionName") ?? first(me[0]?.names), yourAddress: first(me[0]?.addresses), opponentName: s("opponentName") ?? info?.defendant ?? null,
      opponentAddress: s("opponentAddress"), caseNumber: s("caseNumber"), court: s("court"), county: s("county"), state: s("state")?.toUpperCase() ?? null,
      today: new Date().toISOString().slice(0, 10),
    } as Facts,
  };
}
type Ctx = Awaited<ReturnType<typeof context>>;

function run(ctx: Ctx, kind: TemplateKind, original: string, sel: Sel, rejected: string[]) {
  const d = sel.disputeId ? ctx.disputes.find((x) => x.id === sel.disputeId) ?? null : null;
  const facts: Facts = {
    ...ctx.base,
    ...(d ? {
      accountLast4: d.accountLast4, dofd: d.dofd, reportDate: d.reportPulledDate, balance: d.reportedBalance != null ? `$${d.reportedBalance.toLocaleString("en-US")}` : null,
      ...(kind === "furnisher_dispute" ? { opponentName: d.furnisher, opponentAddress: d.furnisherAddress } : {}),
    } : {}),
  };
  return revise({
    original, kind, facts, posture: ctx.posture, state: ctx.state, exhibits: ctx.exhibits, selectedExhibitIds: sel.exhibitIds, priorExhibitIds: sel.priorExhibitIds,
    filedAsId: sel.filedAsId ?? null, dispute: d ? { id: d.id, furnisher: d.furnisher, accountLast4: d.accountLast4, items: d.items } : null,
    violations: ctx.violations.filter((v) => sel.violationIds.includes(v.id)), startDate: sel.startDate ?? null, rejected,
  });
}

/** Every revision with its six-lock result, plus the pickers. */
export async function loadTemplates(userId: number) {
  const [rows, ctx] = await Promise.all([
    getDb().select().from(templateRevisions).where(eq(templateRevisions.userId, userId)).orderBy(asc(templateRevisions.id)),
    context(userId),
  ]);
  return {
    revisions: rows.slice().reverse().map((r) => {
      const sel = Selections.parse(parse(r.selections, {}));
      const rev = run(ctx, r.kind, r.original, sel, parse<string[]>(r.rejected, []));
      return {
        id: r.id, title: r.title, kind: r.kind, kindLabel: TEMPLATE_KIND_LABEL[r.kind], original: r.original, selections: sel,
        changes: rev.changes.map((c) => ({ ...c, lockLabel: LOCK_LABEL[c.lock] })), need: rev.need, warnings: rev.warnings, clocks: rev.clocks,
        text: r.approvedText ?? rev.text, approvedAt: r.approvedAt?.toISOString() ?? null, outputId: r.outputId,
        status: r.outputId ? "Sent to Output contract" : r.approvedAt ? `Approved ${r.approvedAt.toISOString().slice(0, 16).replace("T", " ")}` : "Needs-user-input — review the changes",
        log: parse<LogEntry[]>(r.log, []),
      };
    }),
    state: ctx.state,
    exhibits: ctx.exhibits.map((x) => ({ id: x.id, label: `${x.exhibitLabel} — ${x.fileName}` })),
    violations: ctx.violations.map((v) => ({ id: v.id, label: `${v.violationDate} · ${v.defendant} · ${v.statute}` })),
    disputes: ctx.disputes.map((d) => ({ id: d.id, label: `${d.furnisher} ···${d.accountLast4} (${d.items.length} item${d.items.length === 1 ? "" : "s"})` })),
    kinds: TEMPLATE_KINDS.map((k) => ({ value: k, label: TEMPLATE_KIND_LABEL[k], prior: PRIOR_STAGE[k] })),
    locks: LOCKS.map((l) => ({ value: l, label: LOCK_LABEL[l] })),
    footer: TEMPLATE_FOOTER,
  };
}

async function own(userId: number, revisionId: number) {
  const [r] = await getDb().select().from(templateRevisions).where(and(eq(templateRevisions.id, revisionId), eq(templateRevisions.userId, userId)));
  if (!r) throw new TRPCError({ code: "NOT_FOUND", message: "That template was not found." });
  return r;
}
const locked = () => new TRPCError({ code: "BAD_REQUEST", message: "This revision is approved and locked. Start a new revision from it instead." });
const logged = (r: { log: string | null }, action: string) => JSON.stringify([...parse<LogEntry[]>(r.log, []), { at: new Date().toISOString(), action }].slice(-200));

async function checkSelections(userId: number, sel: Sel) {
  const ctx = await context(userId);
  const ex = new Set(ctx.exhibits.map((x) => x.id));
  if ([...sel.exhibitIds, ...sel.priorExhibitIds, ...(sel.filedAsId ? [sel.filedAsId] : [])].some((x) => !ex.has(x))) throw new TRPCError({ code: "NOT_FOUND", message: "An exhibit was not found." });
  if (sel.violationIds.some((v) => !ctx.violations.some((x) => x.id === v))) throw new TRPCError({ code: "NOT_FOUND", message: "A violation row was not found." });
  if (sel.disputeId && !ctx.disputes.some((d) => d.id === sel.disputeId)) throw new TRPCError({ code: "NOT_FOUND", message: "That dispute was not found." });
}

export async function saveTemplate(userId: number, revisionId: number | null, input: TemplateInputT) {
  await checkSelections(userId, input.selections);
  const db = getDb();
  const values = { title: input.title, kind: input.kind, original: input.original, selections: JSON.stringify(input.selections) };
  if (revisionId) {
    const r = await own(userId, revisionId);
    if (r.approvedAt) throw locked();
    await db.update(templateRevisions).set({ ...values, log: logged(r, "Template or selections edited; changes re-run") }).where(eq(templateRevisions.id, revisionId));
    return { id: revisionId };
  }
  const [{ id: newId }] = await db.insert(templateRevisions).values({ userId, ...values, rejected: "[]", log: JSON.stringify([{ at: new Date().toISOString(), action: "Template added" }]) }).$returningId();
  return { id: newId };
}

/** Accept or reject one change. Every decision is logged (strategy changes are never silent). */
export async function decideChange(userId: number, revisionId: number, changeId: string, accept: boolean) {
  const r = await own(userId, revisionId);
  if (r.approvedAt) throw locked();
  const ctx = await context(userId);
  const sel = Selections.parse(parse(r.selections, {}));
  const rejected = new Set(parse<string[]>(r.rejected, []));
  const c = run(ctx, r.kind, r.original, sel, [...rejected]).changes.find((x) => x.id === changeId);
  if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "That change no longer applies. Refresh." });
  if (accept) rejected.delete(changeId); else rejected.add(changeId);
  const what = `${LOCK_LABEL[c.lock]}: ${accept ? "accepted" : "rejected"} "${c.before.slice(0, 60)}" → "${c.after.slice(0, 60)}"`;
  await getDb().update(templateRevisions).set({ rejected: JSON.stringify([...rejected]), log: logged(r, what) }).where(eq(templateRevisions.id, revisionId));
  return { ok: true };
}

/** Review gate: the client approves; the revised text is frozen and the revision locked. */
export async function approveTemplate(userId: number, revisionId: number) {
  const r = await own(userId, revisionId);
  if (r.approvedAt) return { ok: true };
  const rev = run(await context(userId), r.kind, r.original, Selections.parse(parse(r.selections, {})), parse<string[]>(r.rejected, []));
  const acc = rev.changes.filter((c) => c.accepted).length;
  await getDb().update(templateRevisions).set({
    approvedAt: new Date(), approvedText: rev.text,
    log: logged(r, `Approved: ${acc} change(s) accepted, ${rev.changes.length - acc} rejected; ${rev.need.length} item(s) still needed`),
  }).where(eq(templateRevisions.id, revisionId));
  return { ok: true };
}

/** Step 7: the approved revision goes to the Output contract (THE CHIEF's gates) before release. */
export async function sendToOutput(userId: number, revisionId: number) {
  const r = await own(userId, revisionId);
  if (!r.approvedAt || !r.approvedText) throw new TRPCError({ code: "BAD_REQUEST", message: "Approve the revision first." });
  if (r.outputId) return { outputId: r.outputId };
  const sel = Selections.parse(parse(r.selections, {}));
  const clock = run(await context(userId), r.kind, r.original, sel, parse<string[]>(r.rejected, [])).clocks.find((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.date));
  const { id: outputId } = await saveDeliverable(userId, null, {
    title: r.title, kind: isFiling(r.kind) ? "filing" : r.kind === "billing_error" || r.kind === "validation" ? "notice" : "letter", body: r.approvedText,
    exhibitId: sel.filedAsId ?? null, violationIds: sel.violationIds, precedentIds: [],
    nextStep: clock?.label.replace(/^[^:]+:\s*/, "") ?? null, nextDate: clock?.date ?? null, clockBasis: clock?.basis.slice(0, 255) ?? null, risk: null, truthAttested: false,
  });
  const db = getDb();
  await db.update(outputDeliverables).set({ source: `template:${r.id}` }).where(eq(outputDeliverables.id, outputId));
  await db.update(templateRevisions).set({ outputId, log: logged(r, "Sent to the Output contract") }).where(eq(templateRevisions.id, revisionId));
  return { outputId };
}

/** A new draft revision from an approved one (same template and selections; changes re-run). */
export async function reviseAgain(userId: number, revisionId: number) {
  const r = await own(userId, revisionId);
  const [{ id: newId }] = await getDb().insert(templateRevisions).values({
    userId, title: `${r.title} (revised)`.slice(0, 255), kind: r.kind, original: r.original, selections: r.selections, rejected: r.rejected ?? "[]",
    log: JSON.stringify([{ at: new Date().toISOString(), action: `New revision started from #${r.id}` }]),
  }).$returningId();
  return { id: newId };
}

export async function removeTemplate(userId: number, revisionId: number) {
  const r = await own(userId, revisionId);
  if (r.approvedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Approved revisions stay on file." });
  await getDb().delete(templateRevisions).where(eq(templateRevisions.id, revisionId));
  return { ok: true };
}

export const templateRouter = createRouter({
  load: authedQuery.query(({ ctx }) => loadTemplates(ctx.user.id)),
  save: authedQuery.input(TemplateInput.extend({ id: id.nullish() })).mutation(({ ctx, input }) => saveTemplate(ctx.user.id, input.id ?? null, input)),
  decide: authedQuery.input(z.object({ id, changeId: z.string().max(80), accept: z.boolean() })).mutation(({ ctx, input }) => decideChange(ctx.user.id, input.id, input.changeId, input.accept)),
  approve: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => approveTemplate(ctx.user.id, input.id)),
  sendToOutput: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => sendToOutput(ctx.user.id, input.id)),
  reviseAgain: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => reviseAgain(ctx.user.id, input.id)),
  remove: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeTemplate(ctx.user.id, input.id)),
});
