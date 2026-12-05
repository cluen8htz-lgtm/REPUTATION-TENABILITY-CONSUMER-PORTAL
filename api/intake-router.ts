/**
 * intake-router.ts — Intake module (workspace questionnaire + Stage 01) for the website. The app uses the same
 * functions through /api/mobile/intake (see mobile-route.ts). The rules live in contracts/intake.ts.
 */
import { and, asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authedQuery, createRouter } from "./middleware";
import { getDb } from "./queries/connection";
import { fcbaStatements, intakeEvents, intakeParams, intakeSheets } from "@db/schema";
import { listServiceRegister } from "./fcba/service";
import { listFcbaViolations } from "./fcba-router";
import {
  INTAKE_FOOTER, QUESTIONNAIRE, QUESTIONNAIRE_FIELDS, SHEET_FIELDS, SHEET_SECTIONS, caseParamsMd, cleanValues, clocks, extractionSheetText,
  masterTimeline, redFlags, routing, timelineCsv, timelineText, type Sheet, type Values,
} from "@contracts/intake";

const parse = (json: string | null | undefined): Values => {
  try {
    const v = JSON.parse(json ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};

function clean(fields: typeof SHEET_FIELDS, input: Record<string, unknown>) {
  const r = cleanValues(fields, input);
  if (r.error) throw new TRPCError({ code: "BAD_REQUEST", message: r.error });
  return r.values;
}

/** Everything the Intake page and the app show. */
export async function loadIntake(userId: number) {
  const db = getDb();
  const [paramRows, sheetRows, eventRows, exhibitRows, service, violations] = await Promise.all([
    db.select().from(intakeParams).where(eq(intakeParams.userId, userId)),
    db.select().from(intakeSheets).where(eq(intakeSheets.userId, userId)).orderBy(asc(intakeSheets.id)),
    db.select().from(intakeEvents).where(eq(intakeEvents.userId, userId)).orderBy(asc(intakeEvents.date), asc(intakeEvents.id)),
    db.select({ id: fcbaStatements.id, exhibitLabel: fcbaStatements.exhibitLabel, fileName: fcbaStatements.fileName, docDate: fcbaStatements.docDate, proves: fcbaStatements.proves, statute: fcbaStatements.statute, parentId: fcbaStatements.parentId })
      .from(fcbaStatements).where(eq(fcbaStatements.userId, userId)).orderBy(asc(fcbaStatements.id)),
    listServiceRegister(userId),
    listFcbaViolations(userId),
  ]);
  const labelOf = new Map(exhibitRows.map((e) => [e.id, e.exhibitLabel]));
  const params = parse(paramRows[0]?.data);
  const sheets: (Sheet & { exhibitId: number | null; title: string | null })[] = sheetRows.map((r) => ({
    id: r.id, exhibitId: r.exhibitId, title: r.title, exhibitLabel: r.exhibitId ? labelOf.get(r.exhibitId) ?? null : null, values: parse(r.data), confirmed: r.confirmed,
  }));
  const flags = redFlags(sheets);
  const timeline = masterTimeline({
    params, sheets,
    exhibits: exhibitRows,
    service: service.entries.map((e) => ({ letter: e.letter, trackingNumber: e.trackingNumber, mailedDate: e.mailedDate, deliveredDate: e.deliveredDate, letterExhibit: e.letterExhibit })),
    violations: violations.map((v) => ({ violationDate: v.violationDate, basis: v.basis, statute: v.statute, exhibit: v.exhibitId ? labelOf.get(v.exhibitId) ?? null : null })),
    manual: eventRows.map((e) => ({ id: e.id, date: e.date, event: e.event, source: e.source, statute: e.statute, exhibit: e.exhibitId ? labelOf.get(e.exhibitId) ?? null : null })),
  });
  return {
    questionnaire: QUESTIONNAIRE,
    sheetSections: SHEET_SECTIONS,
    params,
    caseParamsMd: caseParamsMd(params),
    sheets: sheets.map((s) => ({ ...s, flags: flags.filter((f) => f.sheetIds.includes(s.id)), text: extractionSheetText(s, flags) })),
    flags,
    exhibits: exhibitRows.map(({ id, exhibitLabel, fileName, parentId }) => ({ id, exhibitLabel, fileName, parentId })),
    timeline,
    timelineText: timelineText(timeline),
    timelineCsv: timelineCsv(timeline),
    clocks: clocks(params),
    ...routing(params, flags, sheets),
    footer: INTAKE_FOOTER,
  };
}

export async function saveParams(userId: number, input: Record<string, unknown>) {
  const data = JSON.stringify(clean(QUESTIONNAIRE_FIELDS, input));
  await getDb().insert(intakeParams).values({ userId, data }).onDuplicateKeyUpdate({ set: { data } });
  return { ok: true };
}

async function ownExhibit(userId: number, exhibitId: number | null | undefined) {
  if (!exhibitId) return null;
  const [row] = await getDb().select({ id: fcbaStatements.id }).from(fcbaStatements).where(and(eq(fcbaStatements.id, exhibitId), eq(fcbaStatements.userId, userId)));
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That exhibit was not found." });
  return row.id;
}

export const SheetInput = z.object({
  exhibitId: z.number().int().positive().nullish(),
  title: z.string().trim().max(255).nullish(),
  values: z.record(z.string(), z.unknown()),
});

/** Adds ([id] null) or replaces a sheet. Any edit clears the confirmation: the review gate runs again. */
export async function saveSheet(userId: number, id: number | null, input: z.infer<typeof SheetInput>) {
  const db = getDb();
  const values = clean(SHEET_FIELDS, input.values);
  const exhibitId = await ownExhibit(userId, input.exhibitId);
  const row = { exhibitId, title: input.title || null, data: JSON.stringify(values), confirmed: false, confirmedAt: null };
  if (id) {
    const [own] = await db.select({ id: intakeSheets.id }).from(intakeSheets).where(and(eq(intakeSheets.id, id), eq(intakeSheets.userId, userId)));
    if (!own) throw new TRPCError({ code: "NOT_FOUND", message: "That extraction sheet was not found." });
    await db.update(intakeSheets).set(row).where(eq(intakeSheets.id, id));
  } else {
    await db.insert(intakeSheets).values({ ...row, userId });
  }
  return { ok: true };
}

export async function confirmSheet(userId: number, id: number, confirmed: boolean) {
  const db = getDb();
  const [own] = await db.select({ id: intakeSheets.id }).from(intakeSheets).where(and(eq(intakeSheets.id, id), eq(intakeSheets.userId, userId)));
  if (!own) throw new TRPCError({ code: "NOT_FOUND", message: "That extraction sheet was not found." });
  await db.update(intakeSheets).set({ confirmed, confirmedAt: confirmed ? new Date() : null }).where(eq(intakeSheets.id, id));
  return { ok: true };
}

export async function removeSheet(userId: number, id: number) {
  await getDb().delete(intakeSheets).where(and(eq(intakeSheets.id, id), eq(intakeSheets.userId, userId)));
  return { ok: true };
}

export const EventInput = z.object({
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."),
  event: z.string().trim().min(1, "Describe the event.").max(500),
  source: z.string().trim().max(255).nullish(),
  statute: z.string().trim().max(255).nullish(),
  exhibitId: z.number().int().positive().nullish(),
});

export async function addEvent(userId: number, input: z.infer<typeof EventInput>) {
  const exhibitId = await ownExhibit(userId, input.exhibitId);
  await getDb().insert(intakeEvents).values({ userId, date: input.date, event: input.event, source: input.source || null, statute: input.statute || null, exhibitId });
  return { ok: true };
}

export async function removeEvent(userId: number, id: number) {
  await getDb().delete(intakeEvents).where(and(eq(intakeEvents.id, id), eq(intakeEvents.userId, userId)));
  return { ok: true };
}

const id = z.number().int().positive();

export const intakeRouter = createRouter({
  load: authedQuery.query(({ ctx }) => loadIntake(ctx.user.id)),
  saveParams: authedQuery.input(z.record(z.string(), z.unknown())).mutation(({ ctx, input }) => saveParams(ctx.user.id, input)),
  saveSheet: authedQuery.input(SheetInput.extend({ id: id.nullish() })).mutation(({ ctx, input }) => saveSheet(ctx.user.id, input.id ?? null, input)),
  confirmSheet: authedQuery.input(z.object({ id, confirmed: z.boolean() })).mutation(({ ctx, input }) => confirmSheet(ctx.user.id, input.id, input.confirmed)),
  removeSheet: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeSheet(ctx.user.id, input.id)),
  addEvent: authedQuery.input(EventInput).mutation(({ ctx, input }) => addEvent(ctx.user.id, input)),
  removeEvent: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeEvent(ctx.user.id, input.id)),
});
