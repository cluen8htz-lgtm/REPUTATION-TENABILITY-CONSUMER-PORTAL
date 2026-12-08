/**
 * service.ts — Proof of Service (workspace Stage 10): the Service-of-Process Register, shared by the website and the app.
 *
 *   - One row per certified letter, linked to the letter's exhibit.
 *   - Status ladder plus exceptions; "Delivered" marks the letter exhibit Served and starts its response clock.
 *   - Delivery confirmation → addendum of the letter (Exhibit C-A1); signed return receipt → sub-exhibit (Exhibit C-1).
 *   - Untracked = unserved: correspondence exhibits with no register row are listed as unserved.
 */
import { and, asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getDb } from "../queries/connection";
import { fcbaCaseInfo, fcbaEvents, fcbaStatements, serviceRegister } from "@db/schema";
import {
  EXCEPTION_FIX, LETTER_TYPE_LABEL, LETTER_TYPES, SERVICE_ADDONS, SERVICE_STATUS_LABEL, SERVICE_STATUSES,
  clocksOnDelivery, isServed, normalizeTracking, registerCsv, registerText, serviceBlock, trackingCheckDigitOk, uspsTrackingUrl,
  type LetterType, type RegisterRow, type ServiceStatus,
} from "@contracts/service";
import { fileFcbaExhibit } from "../fcba-router";
import { uspsConfigured } from "../lib/usps";

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** "2026-12-05" or "2026-12-05 14:07". */
const isoMoment = z.string().regex(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/);
const tracking = z.string().trim().transform(normalizeTracking).refine((d) => d.length >= 20 && d.length <= 22, "A certified-mail number has 20 to 22 digits.");

export const ServiceInputSchema = z.object({
  letter: z.string().trim().min(1).max(255),
  letterType: z.enum(LETTER_TYPES).default("other"),
  addressee: z.string().trim().min(1).max(500),
  trackingNumber: tracking,
  mailedDate: isoDay.optional(),
  addons: z.array(z.enum(SERVICE_ADDONS)).max(3).default(["return_receipt"]),
  letterExhibitId: z.number().int().positive().nullish(),
  notes: z.string().max(4000).optional(),
});

export const ServiceUpdateSchema = z.object({
  letter: z.string().trim().min(1).max(255).optional(),
  letterType: z.enum(LETTER_TYPES).optional(),
  addressee: z.string().trim().min(1).max(500).optional(),
  trackingNumber: tracking.optional(),
  mailedDate: isoDay.nullish(),
  addons: z.array(z.enum(SERVICE_ADDONS)).max(3).optional(),
  letterExhibitId: z.number().int().positive().nullish(),
  status: z.enum(SERVICE_STATUSES).optional(),
  /** When the status happened; defaults to today. */
  statusAt: isoMoment.optional(),
  notes: z.string().max(4000).nullish(),
});

const today = () => new Date().toISOString().slice(0, 10);

async function ownEntry(userId: number, id: number) {
  const [row] = await getDb().select().from(serviceRegister).where(and(eq(serviceRegister.id, id), eq(serviceRegister.userId, userId)));
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That register entry was not found." });
  return row;
}

async function ownLetterExhibit(userId: number, id: number) {
  const [row] = await getDb().select().from(fcbaStatements).where(and(eq(fcbaStatements.id, id), eq(fcbaStatements.userId, userId)));
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That exhibit was not found." });
  return row;
}

async function event(userId: number, message: string, statementId?: number | null) {
  await getDb().insert(fcbaEvents).values({ userId, statementId: statementId ?? null, type: "service", message });
}

/** Mark the linked letter exhibit Served (Stage 10: register status change to SERVED [date]). */
async function markLetterServed(userId: number, letterExhibitId: number | null) {
  if (!letterExhibitId) return;
  await getDb().update(fcbaStatements).set({ filingStatus: "served" })
    .where(and(eq(fcbaStatements.id, letterExhibitId), eq(fcbaStatements.userId, userId)));
}

/** The whole register for one client, with clocks, service blocks and the exportable index. */
export async function listServiceRegister(userId: number) {
  const db = getDb();
  const [rows, stmts, info] = await Promise.all([
    db.select().from(serviceRegister).where(eq(serviceRegister.userId, userId)).orderBy(asc(serviceRegister.mailedDate), asc(serviceRegister.id)),
    db.select({ id: fcbaStatements.id, label: fcbaStatements.exhibitLabel, fileName: fcbaStatements.fileName, category: fcbaStatements.category, parentId: fcbaStatements.parentId })
      .from(fcbaStatements).where(eq(fcbaStatements.userId, userId)),
    db.query.fcbaCaseInfo.findFirst({ where: eq(fcbaCaseInfo.userId, userId) }),
  ]);
  const label = (id: number | null) => (id ? stmts.find((s) => s.id === id)?.label ?? null : null);
  const entries = rows.map((r) => {
    const addons = r.addons ? r.addons.split(",").filter(Boolean) : [];
    const status = r.status as ServiceStatus;
    return {
      id: r.id,
      letter: r.letter,
      letterType: r.letterType as LetterType,
      letterTypeLabel: LETTER_TYPE_LABEL[r.letterType as LetterType],
      addressee: r.addressee,
      trackingNumber: r.trackingNumber,
      checkDigitOk: trackingCheckDigitOk(r.trackingNumber),
      mailedDate: r.mailedDate,
      addons,
      status,
      statusLabel: SERVICE_STATUS_LABEL[status],
      statusAt: r.statusAt,
      served: isServed(status),
      exceptionFix: EXCEPTION_FIX[status] ?? null,
      deliveredDate: r.deliveredDate,
      clocks: r.deliveredDate ? clocksOnDelivery(r.letterType as LetterType, r.deliveredDate) : [],
      letterExhibitId: r.letterExhibitId,
      letterExhibit: label(r.letterExhibitId),
      deliveryExhibitId: r.deliveryExhibitId,
      deliveryExhibit: label(r.deliveryExhibitId),
      receiptExhibitId: r.receiptExhibitId,
      receiptExhibit: label(r.receiptExhibitId),
      notes: r.notes,
      serviceBlock: serviceBlock(r.trackingNumber, r.mailedDate, addons),
      trackUrl: uspsTrackingUrl(r.trackingNumber),
    };
  });
  const registerRows: RegisterRow[] = entries.map((e) => ({
    letter: e.letter, addressee: e.addressee, trackingNumber: e.trackingNumber, mailedDate: e.mailedDate, addons: e.addons, status: e.status,
    statusAt: e.statusAt, letterExhibit: e.letterExhibit, deliveryExhibit: e.deliveryExhibit, receiptExhibit: e.receiptExhibit,
  }));
  const linked = new Set(rows.map((r) => r.letterExhibitId).filter(Boolean));
  // Untracked = unserved (Doctrine 13): correspondence exhibits that no certified letter in the register points to.
  const untracked = stmts.filter((s) => s.category === "disputes" && !s.parentId && !linked.has(s.id)).map((s) => ({ id: s.id, label: s.label, fileName: s.fileName }));
  const caseInfo = { matter: info?.matter, defendant: info?.defendant };
  return { entries, untracked, registerText: registerText(caseInfo, registerRows), registerCsv: registerCsv(registerRows), autoTracking: uspsConfigured() };
}

export async function addServiceEntry(userId: number, input: z.infer<typeof ServiceInputSchema>) {
  if (input.letterExhibitId) await ownLetterExhibit(userId, input.letterExhibitId);
  await getDb().insert(serviceRegister).values({
    userId, letter: input.letter, letterType: input.letterType, addressee: input.addressee, trackingNumber: input.trackingNumber,
    mailedDate: input.mailedDate ?? null, addons: input.addons.join(","), letterExhibitId: input.letterExhibitId ?? null, notes: input.notes || null,
  });
  await event(userId, `Certified No. ${input.trackingNumber} logged for "${input.letter}" to ${input.addressee}.`, input.letterExhibitId);
  return {
    ok: true,
    warning: trackingCheckDigitOk(input.trackingNumber) ? null : "The last digit of this number doesn't match the USPS check digit. Compare it with your receipt (PS Form 3800).",
  };
}

export async function updateServiceEntry(userId: number, id: number, input: z.infer<typeof ServiceUpdateSchema>) {
  const row = await ownEntry(userId, id);
  if (input.letterExhibitId) await ownLetterExhibit(userId, input.letterExhibitId);
  const statusAt = input.statusAt ?? today();
  const statusChanged = input.status !== undefined && input.status !== row.status;
  const deliveredNow = statusChanged && isServed(input.status!) && !row.deliveredDate;
  await getDb().update(serviceRegister).set({
    ...(input.letter !== undefined ? { letter: input.letter } : {}),
    ...(input.letterType !== undefined ? { letterType: input.letterType } : {}),
    ...(input.addressee !== undefined ? { addressee: input.addressee } : {}),
    ...(input.trackingNumber !== undefined ? { trackingNumber: input.trackingNumber } : {}),
    ...(input.mailedDate !== undefined ? { mailedDate: input.mailedDate } : {}),
    ...(input.addons !== undefined ? { addons: input.addons.join(",") } : {}),
    ...(input.letterExhibitId !== undefined ? { letterExhibitId: input.letterExhibitId } : {}),
    ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
    ...(statusChanged ? { status: input.status, statusAt } : {}),
    ...(deliveredNow ? { deliveredDate: statusAt.slice(0, 10) } : {}),
  }).where(eq(serviceRegister.id, row.id));
  if (statusChanged) {
    await event(userId, `Certified No. ${row.trackingNumber} (${row.letter}): ${SERVICE_STATUS_LABEL[input.status!]} ${statusAt}.`, row.letterExhibitId);
    if (isServed(input.status!)) await markLetterServed(userId, input.letterExhibitId ?? row.letterExhibitId);
  }
  return { ok: true };
}

export async function removeServiceEntry(userId: number, id: number) {
  const row = await ownEntry(userId, id);
  await getDb().delete(serviceRegister).where(eq(serviceRegister.id, row.id));
  await event(userId, `Register entry for Certified No. ${row.trackingNumber} (${row.letter}) removed. Its exhibits stay filed.`, row.letterExhibitId);
  return { ok: true };
}

export type ProofKind = "delivery" | "receipt";

/**
 * File the delivery confirmation (addendum, Exhibit C-A1) or the signed green card (sub-exhibit, Exhibit C-1)
 * against the letter's exhibit, and move the register row to Delivered / Return receipt received.
 */
export async function attachServiceProof(userId: number, id: number, kind: ProofKind, file: { name: string; bytes: Uint8Array; contentType?: string; docDate?: string }) {
  const row = await ownEntry(userId, id);
  const date = file.docDate ?? today();
  const what = kind === "delivery" ? "USPS delivery confirmation" : "Signed return receipt (PS Form 3811)";
  const filed = await fileFcbaExhibit(userId, {
    name: file.name,
    bytes: file.bytes,
    contentType: file.contentType,
    category: "tracking",
    isFirstStatement: false,
    parentId: row.letterExhibitId,
    childKind: kind === "delivery" ? "addendum" : "sub",
    docDate: date,
    source: "USPS",
    proves: `${what}: "${row.letter}" delivered to ${row.addressee}, Certified No. ${row.trackingNumber}.`,
    statute: LETTER_TYPE_LABEL[row.letterType as LetterType],
    filingStatus: "received",
  });
  const status: ServiceStatus = kind === "receipt" ? "return_receipt" : row.status === "return_receipt" ? "return_receipt" : "delivered";
  await getDb().update(serviceRegister).set({
    ...(kind === "delivery" ? { deliveryExhibitId: filed.id } : { receiptExhibitId: filed.id }),
    status,
    statusAt: status === row.status ? row.statusAt : date,
    deliveredDate: row.deliveredDate ?? date,
  }).where(eq(serviceRegister.id, row.id));
  await markLetterServed(userId, row.letterExhibitId);
  await event(userId, `${filed.exhibitLabel} (${what.toLowerCase()}) filed for Certified No. ${row.trackingNumber}.`, filed.id);
  return { ...filed, message: `Filed. ${file.name} is ${filed.exhibitLabel}${row.letterExhibitId ? "" : " (link the letter's exhibit to attach future proof to it)"}.` };
}
