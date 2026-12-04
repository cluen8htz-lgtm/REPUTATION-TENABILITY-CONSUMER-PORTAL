/**
 * evidence.ts — exhibit designation for the FCBA file: continuous, never-reused letter and number series
 * and addenda (Exhibit C-A1). Counters live in fcbaCaseInfo; existing clients are seeded from the highest
 * label already used, so earlier letters are never handed out again even after a removal.
 */
import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../queries/connection";
import { fcbaCaseInfo, fcbaStatements } from "@db/schema";
import { exhibitLabel } from "@contracts/fcba-engine";
import { addendumLabel, letterIndex, numberIndex, numberLabel, type ExhibitSeries } from "@contracts/evidence";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** Lock (or create, seeded from existing labels) the client's case row. */
async function lockCaseInfo(tx: Tx, userId: number) {
  const [info] = await tx.select().from(fcbaCaseInfo).where(eq(fcbaCaseInfo.userId, userId)).for("update");
  if (info) return info;
  const rows = await tx.select({ label: fcbaStatements.exhibitLabel }).from(fcbaStatements).where(eq(fcbaStatements.userId, userId));
  const letterSeq = Math.max(0, ...rows.map((r) => (letterIndex(r.label) ?? -1) + 1));
  const numberSeq = Math.max(0, ...rows.map((r) => numberIndex(r.label) ?? 0));
  await tx.insert(fcbaCaseInfo).values({ userId, letterSeq, numberSeq });
  const [created] = await tx.select().from(fcbaCaseInfo).where(eq(fcbaCaseInfo.userId, userId)).for("update");
  return created;
}

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    // Two first-ever uploads at once can both try to create the case row; the second simply retries.
    if (String((error as { code?: string }).code ?? error).includes("ER_DUP_ENTRY")) return run();
    throw error;
  }
}

/** Next designation for a new exhibit: the next letter or number, or the next addendum of a parent. */
export function allocateExhibitLabel(userId: number, series: ExhibitSeries, parentId?: number | null) {
  return withRetry(() => getDb().transaction(async (tx) => {
    if (parentId) {
      const [parent] = await tx.select().from(fcbaStatements).where(and(eq(fcbaStatements.id, parentId), eq(fcbaStatements.userId, userId))).for("update");
      if (!parent) throw new TRPCError({ code: "NOT_FOUND", message: "The exhibit to attach this addendum to was not found." });
      if (parent.parentId) throw new TRPCError({ code: "BAD_REQUEST", message: "Attach addenda to a main exhibit, not to another addendum." });
      const n = parent.addendumSeq + 1;
      await tx.update(fcbaStatements).set({ addendumSeq: n }).where(eq(fcbaStatements.id, parent.id));
      return { label: addendumLabel(parent.exhibitLabel, n), series: parent.series, parentId: parent.id };
    }
    const info = await lockCaseInfo(tx, userId);
    if (series === "number") {
      const n = info.numberSeq + 1;
      await tx.update(fcbaCaseInfo).set({ numberSeq: n }).where(eq(fcbaCaseInfo.id, info.id));
      return { label: numberLabel(n), series, parentId: null };
    }
    await tx.update(fcbaCaseInfo).set({ letterSeq: info.letterSeq + 1 }).where(eq(fcbaCaseInfo.id, info.id));
    return { label: exhibitLabel(info.letterSeq), series, parentId: null };
  }));
}

/** Save the case / defendant master folder (keeps the counters). */
export function saveCaseInfo(userId: number, defendant: string, matter: string) {
  return withRetry(() => getDb().transaction(async (tx) => {
    const info = await lockCaseInfo(tx, userId);
    await tx.update(fcbaCaseInfo).set({ defendant: defendant || null, matter: matter || null }).where(eq(fcbaCaseInfo.id, info.id));
    return { defendant, matter };
  }));
}
