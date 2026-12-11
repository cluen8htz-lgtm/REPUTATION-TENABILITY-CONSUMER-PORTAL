/**
 * audit-router.ts — Metro 2 credit-report audit (workspace SOP-FCRA-001 v2.3) for the website. The app uses the same
 * functions through /api/mobile/audit (see mobile-route.ts). The rules live in contracts/metro2.ts.
 */
import { and, asc, desc, eq, inArray, isNotNull, like } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authedQuery, createRouter } from "./middleware";
import { getDb } from "./queries/connection";
import { disputeRounds, m2Identities, m2Tradelines, serviceRegister } from "@db/schema";
import { ServiceInputSchema, addServiceEntry, updateServiceEntry } from "./fcba/service";
import { trackingCheckDigitOk } from "@contracts/service";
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
  /** Omitted on a normal save so an edit or a re-read keeps the switch as it is. */
  leftOut: z.boolean().optional(),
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
  const [rows, ids, mail, register, disputeLinks] = await Promise.all([
    db.select().from(m2Tradelines).where(eq(m2Tradelines.userId, userId)).orderBy(asc(m2Tradelines.furnisher), asc(m2Tradelines.bureau), asc(m2Tradelines.id)),
    db.select().from(m2Identities).where(eq(m2Identities.userId, userId)),
    certifiedRows(userId),
    db.select({ id: serviceRegister.id, letter: serviceRegister.letter, addressee: serviceRegister.addressee, trackingNumber: serviceRegister.trackingNumber, letterType: serviceRegister.letterType })
      .from(serviceRegister).where(eq(serviceRegister.userId, userId)).orderBy(desc(serviceRegister.id)),
    db.select({ id: disputeRounds.serviceEntryId }).from(disputeRounds).where(and(eq(disputeRounds.userId, userId), isNotNull(disputeRounds.serviceEntryId))),
  ]);
  const tradelines = rows.map((r) => {
    const t: Partial<typeof r> = { ...r };
    delete t.userId; delete t.createdAt; delete t.updatedAt;
    return t;
  }) as unknown as Tradeline[];
  const identities = ids.map(({ bureau, names, ssnLast4, dob, addresses }) => ({ bureau, names, ssnLast4, dob, addresses })) as Identity[];
  const me = identities.find((i) => i.bureau === "consumer");
  const consumer = { name: me?.names?.split(/[\n;]/)[0]?.trim() || null, address: me?.addresses?.split(/\n|;/)[0]?.trim() || null, dob: me?.dob ?? null };
  // Latest certified number logged for each audit letter (rows come newest first).
  const certified: Record<string, string> = {};
  for (const m of mail) certified[m.letter] ??= m.trackingNumber;
  let result = audit(tradelines, identities, consumer, today(), certified);
  // A number recorded in Proof of service another way (e.g. read from an uploaded receipt) prints on the audit letter
  // when exactly one unclaimed entry is addressed to that letter's recipient, and that entry fits no other letter.
  const disputeEntryIds = new Set(disputeLinks.map((x) => x.id!));
  const certifiedFrom = matchProofOfService(result.letters.filter((l) => !l.certified), register, disputeEntryIds);
  if (Object.keys(certifiedFrom).length) {
    for (const [label, entry] of Object.entries(certifiedFrom)) certified[label] = entry.trackingNumber;
    result = audit(tradelines, identities, consumer, today(), certified);
  }
  const fromLabels = Object.fromEntries(Object.entries(certifiedFrom).map(([label, entry]) => [label, entry.letter]));
  // Numbers already in Proof of service (e.g. read from an uploaded receipt) that no letter uses yet: staff can pick one
  // under a letter. `fits` lists, per letter, the entries whose recipient looks like that letter's.
  const used = new Set(Object.values(certifiedFrom).map((e) => e.id));
  const open = unclaimed(register, disputeEntryIds).filter((m) => !used.has(m.id));
  const receipts = open.map((m) => ({ id: m.id, trackingNumber: m.trackingNumber, letter: m.letter, addressee: m.addressee.split("\n")[0] ?? "" }));
  const receiptFits = Object.fromEntries(result.letters.filter((l) => !l.certified).map((l) => [l.mailLabel, open.filter((m) => fitsRecipient(m, l.to)).map((m) => m.id)]));
  return { tradelines, identities, ...result, certifiedFrom: fromLabels, receipts, receiptFits, defectTable: defectTable(result.findings) };
}

const MAIL_PREFIX = "Credit audit: ";
const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
type RegisterRow = { id: number; letter: string; addressee: string; trackingNumber: string; letterType: string };

/** Unclaimed Proof of service entries whose addressee matches exactly one audit letter's recipient (one entry per letter). */
const unclaimed = (register: RegisterRow[], disputeEntryIds: Set<number>) => {
  // A second copy of a number already under a letter or a dispute round (e.g. read from a receipt after it was typed) is not open.
  const taken = new Set(register.filter((m) => m.letter.startsWith(MAIL_PREFIX) || disputeEntryIds.has(m.id)).map((m) => m.trackingNumber));
  return register.filter((m) => !m.letter.startsWith(MAIL_PREFIX) && !disputeEntryIds.has(m.id) && !taken.has(m.trackingNumber) && ["fcra_bureau", "furnisher_direct", "other"].includes(m.letterType));
};

/** Words too common in creditor and bureau names to identify one. */
const GENERIC = new Set(("BANK BANKS CREDIT CARD CARDS CARDMEMBER SERVICE SERVICES SOLUTIONS FINANCIAL FINANCE FUNDING NATIONAL ASSOCIATION COMPANY " +
  "CORP CORPORATION GROUP HOLDINGS AMERICA AMERICAN RECOVERY COLLECTION COLLECTIONS ACCOUNT ACCOUNTS DEPT DEPARTMENT ATTN ATTENTION " +
  "CONSUMER DISPUTE DISPUTES LETTER CUSTOMER RELATIONS OFFICE CENTER CENTRE MAIL CERTIFIED RECEIPT RETURN REQUESTED NOTICE DIRECT " +
  "UNITED STATES FIRST PO BOX STREET SUITE ADDRESSEE PRINTED UNKNOWN").split(" "));
const nameWords = (s: string) => new Set(s.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !GENERIC.has(w)));

/**
 * Whether a Proof of service entry looks addressed to this recipient: the names start the same way
 * ("Comenity" / "Comenity Bank"), or they share a distinctive word ("ADS/COMENITY/ZALES CREDIT CARD" / "Comenity Bank").
 */
export function fitsRecipient(m: Pick<RegisterRow, "addressee" | "letter">, to: string) {
  const first = m.addressee.split("\n")[0] ?? "";
  const a = squash(first), t = squash(to);
  if (a.length >= 4 && t.length >= 4 && (a.startsWith(t) || t.startsWith(a))) return true;
  const target = nameWords(to);
  return [...nameWords(first), ...nameWords(m.letter)].some((w) => target.has(w));
}

export function matchProofOfService(letters: Array<{ mailLabel: string; to: string }>, register: RegisterRow[], disputeEntryIds: Set<number>) {
  const open = unclaimed(register, disputeEntryIds);
  const fits = fitsRecipient;
  const out: Record<string, RegisterRow> = {};
  for (const l of letters) {
    const hits = open.filter((m) => fits(m, l.to));
    if (hits.length !== 1) continue;
    if (letters.filter((x) => fits(hits[0], x.to)).length !== 1) continue; // two letters to the same recipient: staff choose
    out[l.mailLabel] = hits[0];
  }
  return out;
}
const certifiedRows = (userId: number) => getDb().select({ id: serviceRegister.id, letter: serviceRegister.letter, trackingNumber: serviceRegister.trackingNumber })
  .from(serviceRegister).where(and(eq(serviceRegister.userId, userId), like(serviceRegister.letter, `${MAIL_PREFIX}%`))).orderBy(desc(serviceRegister.id));

export const LogCertifiedSchema = z.object({ mailLabel: z.string().max(255).startsWith(MAIL_PREFIX), trackingNumber: ServiceInputSchema.shape.trackingNumber, mailedDate: ServiceInputSchema.shape.mailedDate });

/**
 * Staff type the certified-mail number under a letter: it prints on that letter and is logged in Proof of service
 * (or, if that letter already has one, the logged number is corrected).
 */
export async function logCertified(userId: number, input: { mailLabel: string; trackingNumber: string; mailedDate?: string }) {
  const letter = (await loadAudit(userId)).letters.find((l) => l.mailLabel === input.mailLabel);
  if (!letter) throw new TRPCError({ code: "NOT_FOUND", message: "That letter is no longer in the audit. Refresh the page." });
  const [existing] = (await certifiedRows(userId)).filter((m) => m.letter === input.mailLabel);
  const digits = input.trackingNumber.replace(/\D/g, "");
  await assertNumberFree(userId, digits, input.mailLabel);
  const receipt = (await openReceipts(userId)).find((m) => m.trackingNumber === digits);
  if (existing && receipt) {
    // The new number is already in Proof of service (e.g. from a receipt): use that entry, and put the old one back in the list.
    await getDb().update(serviceRegister).set({ letter: `Letter to ${letter.to}`.slice(0, 255) }).where(and(eq(serviceRegister.id, existing.id), eq(serviceRegister.userId, userId)));
    await claimReceipt(userId, receipt.id, input.mailLabel, letter.kind);
  } else if (existing) await updateServiceEntry(userId, existing.id, { trackingNumber: input.trackingNumber, ...(input.mailedDate ? { mailedDate: input.mailedDate } : {}) });
  else if (receipt) await claimReceipt(userId, receipt.id, input.mailLabel, letter.kind); // already logged (e.g. from a receipt): keep its tracking and evidence
  else await addServiceEntry(userId, ServiceInputSchema.parse({ letter: input.mailLabel, letterType: letter.kind === "bureau_dispute" ? "fcra_bureau" : "furnisher_direct", addressee: letter.to, trackingNumber: input.trackingNumber, mailedDate: input.mailedDate }));
  return { ok: true, warning: trackingCheckDigitOk(input.trackingNumber) ? null : "The last digit of this number doesn't match the USPS check digit. Compare it with your receipt (PS Form 3800)." };
}

/**
 * One label, one letter: a certified number already printed on another audit letter, or used by a dispute round,
 * can't be put on this one (the envelope can carry only one sticker with that number).
 */
export async function assertNumberFree(userId: number, digits: string, mailLabel: string) {
  const db = getDb();
  const [rows, links] = await Promise.all([
    db.select({ id: serviceRegister.id, letter: serviceRegister.letter }).from(serviceRegister)
      .where(and(eq(serviceRegister.userId, userId), eq(serviceRegister.trackingNumber, digits))),
    db.select({ id: disputeRounds.serviceEntryId }).from(disputeRounds).where(and(eq(disputeRounds.userId, userId), isNotNull(disputeRounds.serviceEntryId))),
  ]);
  const rounds = new Set(links.map((x) => x.id));
  const other = rows.find((m) => (m.letter.startsWith(MAIL_PREFIX) && m.letter !== mailLabel) || rounds.has(m.id));
  if (!other) return;
  const where = other.letter.startsWith(MAIL_PREFIX) ? `the letter "${other.letter.slice(MAIL_PREFIX.length)}"` : `"${other.letter}"`;
  throw new TRPCError({ code: "CONFLICT", message: `No. ${digits.replace(/(\d{4})(?=\d)/g, "$1 ")} is already used on ${where}. Each label goes on one letter: use another label for this one.` });
}

/** Proof of service entries no audit letter or dispute round has claimed. */
async function openReceipts(userId: number) {
  const db = getDb();
  const [register, links] = await Promise.all([
    db.select({ id: serviceRegister.id, letter: serviceRegister.letter, addressee: serviceRegister.addressee, trackingNumber: serviceRegister.trackingNumber, letterType: serviceRegister.letterType })
      .from(serviceRegister).where(eq(serviceRegister.userId, userId)),
    db.select({ id: disputeRounds.serviceEntryId }).from(disputeRounds).where(and(eq(disputeRounds.userId, userId), isNotNull(disputeRounds.serviceEntryId))),
  ]);
  return unclaimed(register, new Set(links.map((x) => x.id!)));
}

/** Files an existing Proof of service entry under an audit letter, so its number prints there; its tracking and evidence stay. */
async function claimReceipt(userId: number, entryId: number, mailLabel: string, kind: string) {
  await getDb().update(serviceRegister).set({ letter: mailLabel.slice(0, 255), letterType: kind === "bureau_dispute" ? "fcra_bureau" : "furnisher_direct" })
    .where(and(eq(serviceRegister.id, entryId), eq(serviceRegister.userId, userId)));
}

/** Audit letters still waiting for a certified number, with the recipient's address lines from the letter (for the agent). */
export async function lettersAwaitingNumbers(userId: number) {
  const claimed = new Set((await certifiedRows(userId)).map((m) => m.letter));
  // Letters that already print a number (logged under them, or matched from Proof of service) are not waiting.
  return (await loadAudit(userId)).letters.filter((l) => !claimed.has(l.mailLabel) && !l.certified).map((l) => {
    const lines = l.text.split("\n").map((x) => x.trim());
    const at = lines.findIndex((x) => x.length > 0 && x.toUpperCase().startsWith(l.to.toUpperCase()));
    const address = at >= 0 ? lines.slice(at + 1, at + 3).filter((x) => x && !/^re:/i.test(x)).join(", ") : "";
    return { mailLabel: l.mailLabel, to: l.to, address };
  });
}

/**
 * The agent read a receipt and named the audit letter it was mailed with: file that Proof of service entry under the
 * letter so its number prints there. Does nothing if the letter is gone or already has a number, or the number is
 * already used by another letter or a dispute round.
 */
export async function assignReceipt(userId: number, trackingNumber: string, mailLabel: string) {
  if (!mailLabel.startsWith(MAIL_PREFIX)) return false;
  const letter = (await loadAudit(userId)).letters.find((l) => l.mailLabel === mailLabel);
  if (!letter || (await certifiedRows(userId)).some((m) => m.letter === mailLabel)) return false;
  const entry = (await openReceipts(userId)).find((m) => m.trackingNumber === trackingNumber.replace(/\D/g, ""));
  if (!entry) return false;
  await claimReceipt(userId, entry.id, mailLabel, letter.kind);
  return true;
}

export const UseReceiptSchema = z.object({ mailLabel: z.string().max(255).startsWith(MAIL_PREFIX), entryId: z.number().int().positive() });

/** Staff pick a number already in Proof of service (e.g. read from an uploaded receipt) for an audit letter. */
export async function useReceipt(userId: number, input: z.infer<typeof UseReceiptSchema>) {
  const letter = (await loadAudit(userId)).letters.find((l) => l.mailLabel === input.mailLabel);
  if (!letter) throw new TRPCError({ code: "NOT_FOUND", message: "That letter is no longer in the audit. Refresh the page." });
  if ((await certifiedRows(userId)).some((m) => m.letter === input.mailLabel)) throw new TRPCError({ code: "CONFLICT", message: "This letter already has a number. Type the new number to change it." });
  const entry = (await openReceipts(userId)).find((m) => m.id === input.entryId);
  if (!entry) throw new TRPCError({ code: "NOT_FOUND", message: "That number is already used by another letter. Refresh the page." });
  await claimReceipt(userId, entry.id, input.mailLabel, letter.kind);
  return { ok: true, warning: trackingCheckDigitOk(entry.trackingNumber) ? null : "The last digit of this number doesn't match the USPS check digit. Compare it with your receipt (PS Form 3800)." };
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

const firstWord = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").trim().split(/\s+/)[0] ?? "";

/** Leaves an account out of every letter, or puts it back: the same account on every bureau (same last digits, same furnisher). */
export async function setLeftOut(userId: number, id: number, leftOut: boolean) {
  const db = getDb();
  const [row] = await db.select().from(m2Tradelines).where(and(eq(m2Tradelines.id, id), eq(m2Tradelines.userId, userId)));
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That tradeline was not found." });
  const same = (await db.select({ id: m2Tradelines.id, furnisher: m2Tradelines.furnisher, accountRoot: m2Tradelines.accountRoot }).from(m2Tradelines).where(eq(m2Tradelines.userId, userId)))
    .filter((t) => t.id === row.id || (t.accountRoot === row.accountRoot && firstWord(t.furnisher) === firstWord(row.furnisher)));
  await db.update(m2Tradelines).set({ leftOut }).where(and(eq(m2Tradelines.userId, userId), inArray(m2Tradelines.id, same.map((t) => t.id))));
  return { ok: true, updated: same.length };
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
  load: authedQuery.query(({ ctx }) => {
    // Receipts with no recipient on file: the agent re-checks their documents in the background (only when something changed).
    void import("./agent-router").then((m) => m.matchReceiptsSoon(ctx.user.id)).catch(() => {});
    return loadAudit(ctx.user.id);
  }),
  saveTradeline: authedQuery.input(TradelineSchema.extend({ id: id.nullish() })).mutation(({ ctx, input }) => {
    const { id: rowId, ...fields } = input;
    return saveTradeline(ctx.user.id, rowId ?? null, fields);
  }),
  removeTradeline: authedQuery.input(z.object({ id })).mutation(({ ctx, input }) => removeTradeline(ctx.user.id, input.id)),
  setLeftOut: authedQuery.input(z.object({ id, leftOut: z.boolean() })).mutation(({ ctx, input }) => setLeftOut(ctx.user.id, input.id, input.leftOut)),
  saveIdentity: authedQuery.input(IdentitySchema).mutation(({ ctx, input }) => saveIdentity(ctx.user.id, input)),
  logCertified: authedQuery.input(LogCertifiedSchema)
    .mutation(({ ctx, input }) => logCertified(ctx.user.id, input)),
  useReceipt: authedQuery.input(UseReceiptSchema).mutation(({ ctx, input }) => useReceipt(ctx.user.id, input)),
});
