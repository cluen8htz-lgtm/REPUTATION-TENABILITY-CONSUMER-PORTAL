/**
 * dispute-router.ts — Dispute Center (workspace Stage 03) for the website. The app uses the same functions through
 * /api/mobile/disputes (see mobile-route.ts). The rules live in contracts/disputes.ts.
 */
import { and, asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authedQuery, createRouter } from "./middleware";
import { getDb } from "./queries/connection";
import { disputeCases, disputeRounds, fcbaStatements, m2Identities } from "@db/schema";
import { listServiceRegister } from "./fcba/service";
import { addFcbaViolation } from "./fcba-router";
import { BUREAUS } from "@contracts/metro2";
import {
  DISPUTE_FIELDS, DISPUTE_FOOTER, PLAYBOOKS, PLAYBOOK_LABEL, RESULTS, RESULT_LABEL, ROUND_LABEL, bureauGate, cfpbComplaints, crossCheck1099, isOverdue, letterFor,
  nextStep, roundClock, suggestions, vagueItems, type Dispute, type Round,
} from "@contracts/disputes";

const isoDay = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const optDay = isoDay.nullish().or(z.literal("").transform(() => null));
const amount = z.number().int().min(0).max(100_000_000).nullish();
const id = z.number().int().positive();

export const DisputeInput = z.object({
  furnisher: z.string().trim().min(1, "Enter the furnisher.").max(255),
  furnisherAddress: z.string().trim().max(1000).nullish(),
  accountLast4: z.string().trim().min(1, "Enter the last digits of the account.").max(40),
  playbook: z.enum(PLAYBOOKS).default("late_payments"),
  items: z.array(z.object({
    field: z.string().trim().max(80), reported: z.string().trim().max(500), correct: z.string().trim().max(500), why: z.string().trim().max(2000),
  })).max(30),
  reportPulledDate: optDay,
  dofd: optDay,
  reportedBalance: amount,
  form1099: z.enum(["none", "1099-C", "1099-A"]).nullish(),
  form1099Date: optDay,
  form1099Amount: amount,
  exhibitIds: z.array(id).max(50).default([]),
});

export const RoundPatch = z.object({
  approved: z.boolean().optional(),
  serviceEntryId: id.nullish(),
  mailedDate: optDay,
  deliveredDate: optDay,
  extended: z.boolean().optional(),
  result: z.enum(RESULTS).optional(),
  resultDate: optDay,
  noticesProduced: z.boolean().optional(),
  docsProduced: z.boolean().optional(),
});

const today = () => new Date().toISOString().slice(0, 10);
const json = <T>(s: string | null | undefined, fallback: T): T => {
  try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
};

async function ownDispute(userId: number, disputeId: number) {
  const [row] = await getDb().select().from(disputeCases).where(and(eq(disputeCases.id, disputeId), eq(disputeCases.userId, userId)));
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That dispute was not found." });
  return row;
}

/** Everything the Dispute Center shows, with clocks, the Doctrine 1 gate, suggestions and letters computed. */
export async function loadDisputes(userId: number) {
  const db = getDb();
  const [cases, roundRows, exhibitRows, service, me] = await Promise.all([
    db.select().from(disputeCases).where(eq(disputeCases.userId, userId)).orderBy(asc(disputeCases.id)),
    db.select().from(disputeRounds).where(eq(disputeRounds.userId, userId)).orderBy(asc(disputeRounds.id)),
    db.select({ id: fcbaStatements.id, exhibitLabel: fcbaStatements.exhibitLabel, fileName: fcbaStatements.fileName, parentId: fcbaStatements.parentId })
      .from(fcbaStatements).where(eq(fcbaStatements.userId, userId)).orderBy(asc(fcbaStatements.id)),
    listServiceRegister(userId),
    db.select().from(m2Identities).where(and(eq(m2Identities.userId, userId), eq(m2Identities.bureau, "consumer"))),
  ]);
  const consumer = {
    name: me[0]?.names?.split(/[\n;]/)[0]?.trim() || null,
    address: me[0]?.addresses?.split(/[\n;]/)[0]?.trim() || null,
    ssnLast4: me[0]?.ssnLast4 ?? null,
  };
  const serviceById = new Map(service.entries.map((e) => [e.id, e]));
  const exhibitById = new Map(exhibitRows.map((e) => [e.id, e]));
  const now = today();
  const disputes = cases.map((c) => {
    const d: Dispute = {
      id: c.id, furnisher: c.furnisher, accountLast4: c.accountLast4, playbook: c.playbook, items: json(c.items, []), reportPulledDate: c.reportPulledDate,
      form1099: c.form1099, form1099Date: c.form1099Date, form1099Amount: c.form1099Amount, reportedBalance: c.reportedBalance, dofd: c.dofd,
      furnisherAddress: c.furnisherAddress, acceptedKeys: json(c.acceptedKeys, []),
    };
    const rounds: (Round & { serviceEntryId: number | null })[] = roundRows.filter((r) => r.disputeId === c.id).map((r) => {
      const s = r.serviceEntryId ? serviceById.get(r.serviceEntryId) : undefined;
      return {
        id: r.id, kind: r.kind, bureau: r.bureau, approved: r.approved, serviceEntryId: r.serviceEntryId,
        // The certified-mail register is the source of truth for mailing and delivery once a letter is linked.
        mailedDate: s?.mailedDate ?? r.mailedDate, deliveredDate: s?.deliveredDate ?? r.deliveredDate, trackingNumber: s?.trackingNumber ?? null,
        extended: r.extended, result: r.result, resultDate: r.resultDate, noticesProduced: r.noticesProduced, docsProduced: r.docsProduced,
      };
    });
    const exhibitIds = json<number[]>(c.exhibitIds, []).filter((x) => exhibitById.has(x));
    const labels = exhibitIds.map((x) => `${exhibitById.get(x)!.exhibitLabel} — ${exhibitById.get(x)!.fileName}`);
    const all = suggestions(d, rounds, now);
    return {
      ...d,
      playbookLabel: PLAYBOOK_LABEL[d.playbook],
      exhibitIds,
      gate: bureauGate(d, rounds, now),
      vague: vagueItems(d),
      next: nextStep(d, rounds, now),
      notes1099: crossCheck1099(d).notes,
      suggestions: all.filter((s) => !d.acceptedKeys.includes(s.key)),
      accepted: all.filter((s) => d.acceptedKeys.includes(s.key)),
      cfpb: cfpbComplaints(d, rounds, consumer, labels, now),
      rounds: rounds.map((r) => ({
        ...r,
        label: r.kind === "bureau" ? `${ROUND_LABEL.bureau} · ${r.bureau ? r.bureau[0].toUpperCase() + r.bureau.slice(1) : ""}`.replace("Transunion", "TransUnion") : ROUND_LABEL[r.kind],
        resultLabel: RESULT_LABEL[r.result],
        clock: roundClock(r),
        overdue: isOverdue(r, now),
        letter: letterFor(d, r, rounds, consumer, labels, now),
      })),
    };
  });
  return {
    disputes,
    fields: DISPUTE_FIELDS,
    playbooks: PLAYBOOKS.map((p) => ({ value: p, label: PLAYBOOK_LABEL[p] })),
    results: RESULTS.map((r) => ({ value: r, label: RESULT_LABEL[r] })),
    exhibits: exhibitRows,
    service: service.entries.map((e) => ({ id: e.id, letter: e.letter, trackingNumber: e.trackingNumber, mailedDate: e.mailedDate, deliveredDate: e.deliveredDate })),
    consumerMissing: !consumer.name || !consumer.address,
    footer: DISPUTE_FOOTER,
  };
}

export async function saveDispute(userId: number, disputeId: number | null, input: z.infer<typeof DisputeInput>) {
  const db = getDb();
  const exhibitIds = [...new Set(input.exhibitIds)];
  if (exhibitIds.length) {
    const mine = await db.select({ id: fcbaStatements.id }).from(fcbaStatements).where(eq(fcbaStatements.userId, userId));
    const own = new Set(mine.map((m) => m.id));
    if (exhibitIds.some((x) => !own.has(x))) throw new TRPCError({ code: "NOT_FOUND", message: "That exhibit was not found." });
  }
  const row = {
    furnisher: input.furnisher, furnisherAddress: input.furnisherAddress || null, accountLast4: input.accountLast4, playbook: input.playbook,
    items: JSON.stringify(input.items), reportPulledDate: input.reportPulledDate ?? null, dofd: input.dofd ?? null, reportedBalance: input.reportedBalance ?? null,
    form1099: input.form1099 ?? null, form1099Date: input.form1099Date ?? null, form1099Amount: input.form1099Amount ?? null, exhibitIds: JSON.stringify(exhibitIds),
  };
  if (disputeId) {
    await ownDispute(userId, disputeId);
    await db.update(disputeCases).set(row).where(eq(disputeCases.id, disputeId));
    return { id: disputeId };
  }
  const [{ id: newId }] = await db.insert(disputeCases).values({ ...row, userId, acceptedKeys: "[]" }).$returningId();
  // Doctrine 1: every dispute starts with one packet per bureau.
  await db.insert(disputeRounds).values(BUREAUS.map((bureau) => ({ userId, disputeId: newId, kind: "bureau" as const, bureau })));
  return { id: newId };
}

export async function removeDispute(userId: number, disputeId: number) {
  await ownDispute(userId, disputeId);
  const db = getDb();
  await db.delete(disputeRounds).where(and(eq(disputeRounds.disputeId, disputeId), eq(disputeRounds.userId, userId)));
  await db.delete(disputeCases).where(eq(disputeCases.id, disputeId));
  return { ok: true };
}

export async function addRound(userId: number, disputeId: number, kind: "furnisher_direct" | "escalation") {
  const all = await loadDisputes(userId);
  const d = all.disputes.find((x) => x.id === disputeId);
  if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "That dispute was not found." });
  if (!d.gate.open) throw new TRPCError({ code: "BAD_REQUEST", message: `Bureau first (Doctrine 1): ${d.gate.missing[0]}` });
  if (kind === "furnisher_direct" && d.rounds.some((r) => r.kind === "furnisher_direct")) throw new TRPCError({ code: "BAD_REQUEST", message: "The furnisher direct dispute is already started." });
  if (kind === "escalation" && !d.rounds.some((r) => r.kind === "furnisher_direct" && r.mailedDate)) throw new TRPCError({ code: "BAD_REQUEST", message: "Mail the furnisher direct dispute before escalating." });
  await getDb().insert(disputeRounds).values({ userId, disputeId, kind });
  return { ok: true };
}

export async function updateRound(userId: number, roundId: number, patch: z.infer<typeof RoundPatch>) {
  const db = getDb();
  const [r] = await db.select().from(disputeRounds).where(and(eq(disputeRounds.id, roundId), eq(disputeRounds.userId, userId)));
  if (!r) throw new TRPCError({ code: "NOT_FOUND", message: "That letter was not found." });
  const approved = patch.approved ?? r.approved;
  const mailing = (patch.mailedDate !== undefined && patch.mailedDate !== null) || (patch.serviceEntryId !== undefined && patch.serviceEntryId !== null);
  if (mailing && !approved) throw new TRPCError({ code: "BAD_REQUEST", message: "Review and approve the packet before you mail it." });
  if (patch.approved === false && (r.mailedDate || r.serviceEntryId)) throw new TRPCError({ code: "BAD_REQUEST", message: "This letter is already mailed; it can't be unapproved." });
  if (patch.serviceEntryId) {
    const reg = await listServiceRegister(userId);
    if (!reg.entries.some((e) => e.id === patch.serviceEntryId)) throw new TRPCError({ code: "NOT_FOUND", message: "That certified letter was not found in Proof of service." });
  }
  const set: Partial<typeof disputeRounds.$inferInsert> = {};
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) (set as Record<string, unknown>)[k] = v;
  if (Object.keys(set).length) await db.update(disputeRounds).set(set).where(eq(disputeRounds.id, roundId));
  return { ok: true };
}

export async function removeRound(userId: number, roundId: number) {
  const db = getDb();
  const [r] = await db.select().from(disputeRounds).where(and(eq(disputeRounds.id, roundId), eq(disputeRounds.userId, userId)));
  if (!r) throw new TRPCError({ code: "NOT_FOUND", message: "That letter was not found." });
  if (r.kind === "bureau") throw new TRPCError({ code: "BAD_REQUEST", message: "Bureau packets are part of every dispute and can't be removed." });
  await db.delete(disputeRounds).where(eq(disputeRounds.id, roundId));
  return { ok: true };
}

/** Doctrine 3: accept one suggested violation into the violation log (its own row, its own deadline). */
export async function acceptViolation(userId: number, disputeId: number, key: string) {
  const all = await loadDisputes(userId);
  const d = all.disputes.find((x) => x.id === disputeId);
  if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "That dispute was not found." });
  const s = d.suggestions.find((x) => x.key === key);
  if (!s) throw new TRPCError({ code: "BAD_REQUEST", message: "That violation was already logged or no longer applies." });
  const sol = await addFcbaViolation(userId, { violationDate: s.date, defendant: s.defendant, statute: s.statute, basis: s.basis });
  await getDb().update(disputeCases).set({ acceptedKeys: JSON.stringify([...d.acceptedKeys, key]) }).where(eq(disputeCases.id, disputeId));
  return { ok: true, ...sol };
}

export const disputeRouter = createRouter({
  load: authedQuery.query(({ ctx }) => loadDisputes(ctx.user.id)),
  save: authedQuery.input(DisputeInput.extend({ id: id.nullish() })).mutation(({ ctx, input }) => saveDispute(ctx.user.id, input.id ?? null, input)),
  remove: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeDispute(ctx.user.id, input.id)),
  addRound: authedQuery.input(z.object({ disputeId: id, kind: z.enum(["furnisher_direct", "escalation"]) })).mutation(({ ctx, input }) => addRound(ctx.user.id, input.disputeId, input.kind)),
  updateRound: authedQuery.input(RoundPatch.extend({ id })).mutation(({ ctx, input }) => { const { id: roundId, ...patch } = input; return updateRound(ctx.user.id, roundId, patch); }),
  removeRound: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeRound(ctx.user.id, input.id)),
  acceptViolation: authedQuery.input(z.object({ disputeId: id, key: z.string().max(80) })).mutation(({ ctx, input }) => acceptViolation(ctx.user.id, input.disputeId, input.key)),
});
