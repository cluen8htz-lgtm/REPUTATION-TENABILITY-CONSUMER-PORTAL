import { and, eq, isNotNull, lte } from "drizzle-orm";
import { users } from "@db/schema";
import { getDb } from "../queries/connection";
import { deleteAccountData } from "../account-delete";
import { recordStaffAction } from "./staff-audit";
import { log } from "./logger";

/**
 * Data retention (data classification policy v1.1, gap G-016): a client's data is securely deleted
 * 3 to 6 months after their file closes. Staff close a file in the back office (users.fileClosedAt);
 * this job deletes it once RETENTION_DAYS have passed, which keeps every deletion inside that window
 * as long as the job runs at least once a quarter. It runs daily. Files on legal hold are skipped.
 *
 * Each deletion is written to the staff audit log as action "retention.delete" with staffId 0
 * (the system), so there is a record of what was deleted and when.
 */
export const RETENTION_DAYS = 90;
export const RETENTION_SYSTEM_ID = 0;
const DAY_MS = 86_400_000;

export const deletionDue = (closedAt: Date) => new Date(closedAt.getTime() + RETENTION_DAYS * DAY_MS);

export async function runRetention(now = new Date()): Promise<{ deleted: number[] }> {
  const db = getDb();
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * DAY_MS);
  const due = await db.select({ id: users.id, fileClosedAt: users.fileClosedAt }).from(users)
    .where(and(eq(users.role, "user"), eq(users.legalHold, false), isNotNull(users.fileClosedAt), lte(users.fileClosedAt, cutoff)));
  const deleted: number[] = [];
  for (const client of due) {
    try {
      const result = await deleteAccountData(client.id);
      deleted.push(client.id);
      await recordStaffAction({
        staffId: RETENTION_SYSTEM_ID,
        action: "retention.delete",
        clientId: client.id,
        targetType: "user",
        targetId: client.id,
        detail: `File closed ${client.fileClosedAt!.toISOString().slice(0, 10)}; deleted after ${RETENTION_DAYS} days: ${result.rows} records, ${result.files} files`,
      });
      log.info("retention: client file deleted", { clientId: client.id, closedAt: client.fileClosedAt, rows: result.rows, files: result.files });
    } catch (error) {
      log.error("retention: delete failed", { clientId: client.id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { deleted };
}

/** Starts the daily job (production only). RETENTION_JOB=off turns it off. */
export function startRetentionJob() {
  if (process.env.RETENTION_JOB === "off") {
    log.warn("retention: automatic deletion is turned off (RETENTION_JOB=off)");
    return;
  }
  const pass = () => void runRetention().catch((error) => log.error("retention: pass failed", { error: String(error) }));
  setTimeout(pass, 5 * 60_000);
  setInterval(pass, DAY_MS).unref();
}
