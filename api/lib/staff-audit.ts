import { staffAuditLog } from "@db/schema";
import { getDb } from "../queries/connection";
import { clientIp } from "./ratelimit";
import { log } from "./logger";

/**
 * Staff audit log (SOC 2 CC7.1): who on staff did what, to which client, and when.
 * Written for every change staff make through the API (each tRPC mutation run by a staff
 * account, see api/middleware.ts) and every file staff download (api/files-route.ts).
 * Rows are only ever inserted; nothing in the app updates or deletes them.
 *
 * Writing the row never blocks or fails the staff member's request: if the insert fails, the
 * entry goes to the application log instead, marked so it can be found.
 */
export type StaffAction = {
  staffId: number;
  action: string;
  clientId?: number | null;
  targetType?: string | null;
  targetId?: number | null;
  detail?: string | null;
  headers?: Headers;
};

export async function recordStaffAction(entry: StaffAction): Promise<void> {
  const row = {
    staffId: entry.staffId,
    action: entry.action.slice(0, 60),
    clientId: entry.clientId ?? null,
    targetType: entry.targetType?.slice(0, 40) ?? null,
    targetId: entry.targetId ?? null,
    detail: entry.detail?.slice(0, 500) ?? null,
    ip: entry.headers ? clientIp(entry.headers).slice(0, 64) : null,
  };
  try {
    await getDb().insert(staffAuditLog).values(row);
  } catch (e) {
    log.error("staff audit: could not store entry", { ...row, error: (e as Error).message });
  }
}

/** Plain-language labels for the actions auditors and the Owner most often look for. */
export const ACTION_LABELS: Record<string, string> = {
  "office.setClient": "Opened or closed a client's file",
  "office.newClient": "Created a client",
  "office.deleteClient": "Deleted a client",
  "office.removeOrphans": "Deleted orphaned records",
  "auth.inviteClient": "Invited an account",
  "auth.resetClientPassword": "Reset a password",
  "auth.resetClientTwoFactor": "Turned off two-factor",
  "file.download": "Viewed or downloaded a file",
  "office.closeFile": "Closed a client's file",
  "office.reopenFile": "Reopened a client's file",
  "office.setLegalHold": "Changed a legal hold",
  "retention.delete": "Deleted a closed file (retention)",
};

/** Picks the id of the account an action was about from a procedure's input, without logging the input itself. */
export function subjectFromInput(input: unknown): { clientId: number | null; detail: string | null } {
  if (!input || typeof input !== "object") return { clientId: null, detail: null };
  const o = input as Record<string, unknown>;
  const id = [o.clientId, o.userId].find((v) => typeof v === "number" && Number.isInteger(v) && v > 0) as number | undefined;
  if ("clientId" in o && o.clientId === null) return { clientId: null, detail: "closed the open file" };
  return { clientId: id ?? null, detail: null };
}
