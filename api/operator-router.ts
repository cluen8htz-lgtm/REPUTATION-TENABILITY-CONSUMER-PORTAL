/**
 * operator-router.ts — The Operator (workspace app agent) for the website. The app uses the same functions through
 * /api/mobile/operator (see mobile-route.ts). The rules live in contracts/operator.ts; no AI is involved.
 */
import { and, asc, desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authedQuery, createRouter } from "./middleware";
import { getDb } from "./queries/connection";
import {
  callLogs, caselawEntries, caselawUses, disputeCases, disputeRounds, fcbaCaseInfo, fcbaEvents, fcbaStatements, fcbaViolationLog, intakeEvents, intakeParams,
  intakeSheets, operatorNotes, operatorState, serviceRegister,
} from "@db/schema";
import { listOfExhibits } from "@contracts/evidence";
import { BLUEPRINT_FOLDERS, OPERATOR_FOOTER, classify, outputContract, pipeline, ruleChecks, statusLabel, type OpExhibit, type OpNote } from "@contracts/operator";
import { addFcbaViolation } from "./fcba-router";
import { loadDisputes } from "./dispute-router";

const id = z.number().int().positive();
export const InjuryInput = z.object({ injury: z.enum(["yes", "no", "unsure"]), injuryNote: z.string().trim().max(1000).nullish() });
export const HintInput = z.object({ basis: z.string().trim().min(25, "Write the specific factual basis (at least a full sentence).").max(4000), violationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish() });

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const latest = (xs: (Date | null | undefined)[]) => xs.reduce<Date | null>((m, x) => (x && (!m || x > m) ? x : m), null);

async function records(userId: number) {
  const db = getDb();
  const [exhibits, violations, calls, notes, info, state, events, service, cases, entries, params] = await Promise.all([
    db.select().from(fcbaStatements).where(eq(fcbaStatements.userId, userId)).orderBy(asc(fcbaStatements.id)),
    db.select().from(fcbaViolationLog).where(eq(fcbaViolationLog.userId, userId)).orderBy(asc(fcbaViolationLog.violationDate)),
    db.select().from(callLogs).where(eq(callLogs.userId, userId)).orderBy(desc(callLogs.calledAt)),
    db.select().from(operatorNotes).where(eq(operatorNotes.userId, userId)),
    db.query.fcbaCaseInfo.findFirst({ where: eq(fcbaCaseInfo.userId, userId) }),
    db.query.operatorState.findFirst({ where: eq(operatorState.userId, userId) }),
    db.select({ at: fcbaEvents.createdAt }).from(fcbaEvents).where(eq(fcbaEvents.userId, userId)).orderBy(desc(fcbaEvents.createdAt)).limit(1),
    db.select({ at: serviceRegister.updatedAt }).from(serviceRegister).where(eq(serviceRegister.userId, userId)).orderBy(desc(serviceRegister.updatedAt)).limit(1),
    db.select({ at: disputeCases.updatedAt }).from(disputeCases).where(eq(disputeCases.userId, userId)).orderBy(desc(disputeCases.updatedAt)).limit(1),
    db.select({ at: caselawEntries.createdAt }).from(caselawEntries).where(eq(caselawEntries.userId, userId)).orderBy(desc(caselawEntries.createdAt)).limit(1),
    db.select({ at: intakeParams.updatedAt }).from(intakeParams).where(eq(intakeParams.userId, userId)),
  ]);
  const lastChange = latest([
    ...exhibits.map((x) => x.createdAt), ...violations.map((v) => v.createdAt), ...calls.map((c) => c.createdAt), ...notes.map((n) => n.updatedAt),
    events[0]?.at, service[0]?.at, cases[0]?.at, entries[0]?.at, params[0]?.at,
  ]);
  return { exhibits, violations, calls, notes, info, state, lastChange };
}

/** The Operator console: the rule checks, the per-file output contracts and pipeline, and the list of exhibits. */
export async function loadOperator(userId: number) {
  const [r, disputes] = await Promise.all([records(userId), loadDisputes(userId)]);
  const ex: OpExhibit[] = r.exhibits.map((x) => ({
    id: x.id, exhibitLabel: x.exhibitLabel, fileName: x.fileName, category: x.category, folder: x.folder, docDate: x.docDate, source: x.source, proves: x.proves,
    statute: x.statute, filingStatus: x.filingStatus, storedAs: x.storedAs, parentId: x.parentId, subSeq: x.subSeq, addendumSeq: x.addendumSeq, series: x.series,
    createdAt: x.createdAt.toISOString(),
  }));
  // Rule 6 counts only exhibits whose injury question was answered (accepting a suggestion alone doesn't answer it).
  const notes: OpNote[] = r.notes.flatMap((n) => (n.injury ? [{ exhibitId: n.exhibitId, injury: n.injury, injuryNote: n.injuryNote, hintAccepted: n.hintAccepted }] : []));
  const accepted = new Set(r.notes.filter((n) => n.hintAccepted).map((n) => n.exhibitId));
  const noteBy = new Map(notes.map((n) => [n.exhibitId, n]));
  const violations = r.violations.map((v) => ({ id: v.id, violationDate: v.violationDate, defendant: v.defendant, statute: v.statute, basis: v.basis, solDeadline: v.solDeadline, solRule: v.solRule, exhibitId: v.exhibitId }));
  const rules = ruleChecks({
    exhibits: ex, violations, notes, defendant: r.info?.defendant ?? null, lastBackupAt: iso(r.state?.lastBackupAt), lastChangeAt: iso(r.lastChange),
    calls: r.calls.map((c) => ({ id: c.id, collectorName: c.collectorName, phoneNumber: c.phoneNumber, calledAt: c.calledAt, summary: c.summary })),
    disputes: disputes.disputes.map((d) => ({ furnisher: d.furnisher, gateOpen: d.gate.open, furnisherMailed: d.rounds.some((x) => x.kind !== "bureau" && !!x.mailedDate) })),
  });
  const files = ex.slice().reverse().map((x) => {
    const c = classify(x);
    const note = noteBy.get(x.id);
    return {
      id: x.id, exhibitLabel: x.exhibitLabel, fileName: x.fileName, status: statusLabel(x), blueprintFolder: c.folder, signal: c.signal, hook: c.hook,
      hint: c.hint && !accepted.has(x.id) && !violations.some((v) => v.exhibitId === x.id) ? c.hint : null,
      injuryLikely: c.injuryLikely, injury: note?.injury ?? null, injuryNote: note?.injuryNote ?? null,
      steps: pipeline(x, violations), contract: outputContract(x, violations, note),
    };
  });
  const warnings = rules.filter((x) => x.tone === "warn").length;
  return {
    defendant: r.info?.defendant ?? null,
    matter: r.info?.matter ?? null,
    rules,
    warnings,
    files,
    folders: BLUEPRINT_FOLDERS.map((f) => ({ name: f, count: files.filter((x) => x.blueprintFolder === f).length })),
    listOfExhibits: listOfExhibits({ matter: r.info?.matter, defendant: r.info?.defendant }, r.exhibits),
    lastBackupAt: iso(r.state?.lastBackupAt),
    backupDue: rules.find((x) => x.rule === 8)?.tone === "warn",
    footer: OPERATOR_FOOTER,
  };
}

async function ownExhibit(userId: number, exhibitId: number) {
  const [x] = await getDb().select().from(fcbaStatements).where(and(eq(fcbaStatements.id, exhibitId), eq(fcbaStatements.userId, userId)));
  if (!x) throw new TRPCError({ code: "NOT_FOUND", message: "That exhibit was not found." });
  return x;
}

/** Rule 6: does this exhibit also prove concrete injury / actual damages? */
export async function answerInjury(userId: number, exhibitId: number, input: z.infer<typeof InjuryInput>) {
  await ownExhibit(userId, exhibitId);
  const injuryNote = input.injury === "yes" ? input.injuryNote || null : null;
  await getDb().insert(operatorNotes).values({ userId, exhibitId, injury: input.injury, injuryNote }).onDuplicateKeyUpdate({ set: { injury: input.injury, injuryNote } });
  return { ok: true };
}

/** Accept a suggested violation row (Section 6 hook) with the user's specific factual basis. One row, its own deadline. */
export async function acceptHint(userId: number, exhibitId: number, input: z.infer<typeof HintInput>) {
  const x = await ownExhibit(userId, exhibitId);
  const db = getDb();
  const info = await db.query.fcbaCaseInfo.findFirst({ where: eq(fcbaCaseInfo.userId, userId) });
  if (!info?.defendant?.trim()) throw new TRPCError({ code: "BAD_REQUEST", message: "Set the defendant for this master folder first (Billing error → List of exhibits)." });
  const [note] = await db.select().from(operatorNotes).where(eq(operatorNotes.exhibitId, exhibitId));
  const linked = await db.select({ id: fcbaViolationLog.id }).from(fcbaViolationLog).where(and(eq(fcbaViolationLog.userId, userId), eq(fcbaViolationLog.exhibitId, exhibitId)));
  const hint = classify({ ...x, subSeq: x.subSeq }).hint;
  if (!hint || note?.hintAccepted || linked.length) throw new TRPCError({ code: "BAD_REQUEST", message: "There's no open suggestion for this exhibit." });
  const sol = await addFcbaViolation(userId, { violationDate: input.violationDate || x.docDate || new Date().toISOString().slice(0, 10), defendant: info.defendant, statute: hint.statute, basis: input.basis, exhibitId });
  await db.insert(operatorNotes).values({ userId, exhibitId, hintAccepted: true }).onDuplicateKeyUpdate({ set: { hintAccepted: true } });
  return { ok: true, ...sol };
}

/** Rule 8: the JSON backup of every record (file contents stay in storage; this is the record set). */
export async function exportBackup(userId: number) {
  const db = getDb();
  const [r, service, cases, rounds, entries, uses, params, sheets, ievents] = await Promise.all([
    records(userId),
    db.select().from(serviceRegister).where(eq(serviceRegister.userId, userId)),
    db.select().from(disputeCases).where(eq(disputeCases.userId, userId)),
    db.select().from(disputeRounds).where(eq(disputeRounds.userId, userId)),
    db.select().from(caselawEntries).where(eq(caselawEntries.userId, userId)),
    db.select().from(caselawUses).where(eq(caselawUses.userId, userId)),
    db.select().from(intakeParams).where(eq(intakeParams.userId, userId)),
    db.select().from(intakeSheets).where(eq(intakeSheets.userId, userId)),
    db.select().from(intakeEvents).where(eq(intakeEvents.userId, userId)),
  ]);
  const now = new Date();
  await db.insert(operatorState).values({ userId, lastBackupAt: now }).onDuplicateKeyUpdate({ set: { lastBackupAt: now } });
  const hidden = new Set(["userId", "fileKey", "annotatedFileKey", "labelPhotoKey"]);
  const strip = <T extends Record<string, unknown>>(rows: T[]) => rows.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => !hidden.has(k))));
  const backup = {
    format: "reputation-tenability-backup", version: 1, exportedAt: now.toISOString(),
    note: "Every record in your file. Uploaded documents themselves stay in secure storage and are not inside this file.",
    caseInfo: r.info ? { defendant: r.info.defendant, matter: r.info.matter } : null,
    exhibits: strip(r.exhibits), violationLog: strip(r.violations), callLog: strip(r.calls), operatorNotes: strip(r.notes),
    serviceRegister: strip(service), disputes: strip(cases), disputeRounds: strip(rounds), caselawEntries: strip(entries), caselawUses: strip(uses),
    intake: { params: strip(params), sheets: strip(sheets), events: strip(ievents) },
  };
  const day = now.toISOString().slice(0, 10);
  return { fileName: `${day}_rt-backup.json`, json: JSON.stringify(backup, null, 2), exportedAt: now.toISOString() };
}

export const operatorRouter = createRouter({
  load: authedQuery.query(({ ctx }) => loadOperator(ctx.user.id)),
  answerInjury: authedQuery.input(InjuryInput.extend({ exhibitId: id })).mutation(({ ctx, input }) => answerInjury(ctx.user.id, input.exhibitId, input)),
  acceptHint: authedQuery.input(HintInput.extend({ exhibitId: id })).mutation(({ ctx, input }) => acceptHint(ctx.user.id, input.exhibitId, input)),
  backup: authedQuery.mutation(({ ctx }) => exportBackup(ctx.user.id)),
});
