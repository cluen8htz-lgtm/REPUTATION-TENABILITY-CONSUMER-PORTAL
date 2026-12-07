/**
 * audit-router.ts — Metro 2 credit-report audit (workspace SOP-FCRA-001 v2.2) for the website. The app uses the same
 * functions through /api/mobile/audit (see mobile-route.ts). The rules live in contracts/metro2.ts.
 */
import { and, asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authedQuery, createRouter } from "./middleware";
import { getDb } from "./queries/connection";
import { m2Identities, m2Tradelines } from "@db/schema";
import { BUREAUS, ROLES, audit, defectTable, type Identity, type Tradeline } from "@contracts/metro2";

const date = z.string().trim().regex(/^(\d{4}-\d{2}(-\d{2})?|\d{1,2}\/(\d{1,2}\/)?\d{2,4})$/, "Use YYYY-MM-DD, YYYY-MM or MM/YYYY.").max(10);
const optDate = date.nullish().or(z.literal("").transform(() => null));
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const amount = z.number().int().min(0).max(100_000_000).nullish();

export const TradelineSchema = z.object({
  bureau: z.enum(BUREAUS),
  furnisher: z.string().trim().min(1, "Enter the furnisher.").max(255),
  accountRoot: z.string().trim().min(1, "Enter the last digits of the account number.").max(40),
  role: z.enum(ROLES).default("original_creditor"),
  originalCreditor: optText(255),
  accountStatus: optText(120),
  paymentHistory: optText(4000),
  specialComment: optText(255),
  ccc: optText(10),
  creditLimit: amount,
  highCredit: amount,
  currentBalance: amount,
  pastDue: amount,
  dateOpened: optDate,
  dofd: optDate,
  dateClosed: optDate,
  lastPayment: optDate,
  dateReported: optDate,
  balanceSince: optDate,
  firstReported: optDate,
  onRecordUntil: optDate,
  disputeDate: optDate,
  ecoa: optText(40),
  excerpt: optText(4000),
  reportDate: optDate,
  reportNumber: optText(60),
  furnisherAddress: optText(500),
});

export const IdentitySchema = z.object({
  bureau: z.enum(["consumer", ...BUREAUS]),
  names: optText(2000),
  ssnLast4: z.string().trim().regex(/^\d{4}$/, "SSN: last 4 digits only.").nullish().or(z.literal("").transform(() => null)),
  dob: optDate,
  addresses: optText(2000),
});

const today = () => new Date().toISOString().slice(0, 10);

/** Tradelines, identifiers, and the computed audit (findings, verdicts, letters, QC). */
export async function loadAudit(userId: number) {
  const db = getDb();
  const [rows, ids] = await Promise.all([
    db.select().from(m2Tradelines).where(eq(m2Tradelines.userId, userId)).orderBy(asc(m2Tradelines.furnisher), asc(m2Tradelines.bureau), asc(m2Tradelines.id)),
    db.select().from(m2Identities).where(eq(m2Identities.userId, userId)),
  ]);
  const tradelines = rows.map((r) => {
    const t: Partial<typeof r> = { ...r };
    delete t.userId; delete t.createdAt; delete t.updatedAt;
    return t;
  }) as unknown as Tradeline[];
  const identities = ids.map(({ bureau, names, ssnLast4, dob, addresses }) => ({ bureau, names, ssnLast4, dob, addresses })) as Identity[];
  const me = identities.find((i) => i.bureau === "consumer");
  const consumer = { name: me?.names?.split(/[\n;]/)[0]?.trim() || null, address: me?.addresses?.split(/\n|;/)[0]?.trim() || null, dob: me?.dob ?? null };
  const result = audit(tradelines, identities, consumer, today());
  return { tradelines, identities, ...result, defectTable: defectTable(result.findings) };
}

export async function saveTradeline(userId: number, id: number | null, input: z.infer<typeof TradelineSchema>) {
  const db = getDb();
  if (id) {
    const [row] = await db.select({ id: m2Tradelines.id }).from(m2Tradelines).where(and(eq(m2Tradelines.id, id), eq(m2Tradelines.userId, userId)));
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That tradeline was not found." });
    await db.update(m2Tradelines).set(input).where(eq(m2Tradelines.id, id));
  } else {
    await db.insert(m2Tradelines).values({ ...input, userId });
  }
  return { ok: true };
}

export async function removeTradeline(userId: number, id: number) {
  await getDb().delete(m2Tradelines).where(and(eq(m2Tradelines.id, id), eq(m2Tradelines.userId, userId)));
  return { ok: true };
}

export async function saveIdentity(userId: number, input: z.infer<typeof IdentitySchema>) {
  const { bureau, ...fields } = input;
  await getDb().insert(m2Identities).values({ userId, bureau, ...fields }).onDuplicateKeyUpdate({ set: fields });
  return { ok: true };
}

const id = z.number().int().positive();

export const auditRouter = createRouter({
  load: authedQuery.query(({ ctx }) => loadAudit(ctx.user.id)),
  saveTradeline: authedQuery.input(TradelineSchema.extend({ id: id.nullish() })).mutation(({ ctx, input }) => {
    const { id: rowId, ...fields } = input;
    return saveTradeline(ctx.user.id, rowId ?? null, fields);
  }),
  removeTradeline: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeTradeline(ctx.user.id, input.id)),
  saveIdentity: authedQuery.input(IdentitySchema).mutation(({ ctx, input }) => saveIdentity(ctx.user.id, input)),
});
