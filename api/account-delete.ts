/**
 * account-delete.ts — "Delete my account": removes the client's account, every record that belongs to it in every
 * table with a userId column, and every stored file (exhibits, annotated copies, documents, call audio). Recordings
 * still held at Twilio are deleted there too. This cannot be undone; the Account page says so and asks the client
 * to confirm with their password (or by typing DELETE for accounts that sign in with Google).
 *
 * Tables are found from the schema, so a module added later is covered without editing this file.
 */
import { eq, getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { MySqlTable } from "drizzle-orm/mysql-core";
import { TRPCError } from "@trpc/server";
import * as schema from "@db/schema";
import { getDb } from "./queries/connection";
import { blob } from "./lib/blob";
import { log } from "./lib/logger";

/** Columns that hold a key in private file storage. */
const FILE_COLUMNS = ["fileKey", "annotatedFileKey", "labelPhotoKey"];

export function userTables() {
  return (Object.values(schema) as unknown[]).filter((t): t is MySqlTable => is(t, MySqlTable) && getTableName(t) !== "users" && "userId" in getTableColumns(t));
}

export async function deleteAccountData(userId: number) {
  const db = getDb();
  let files = 0;
  let rows = 0;
  // Recordings first: their Twilio copies need the sids before the rows go.
  try {
    const recs = await db.select().from(schema.callRecordings).where(eq(schema.callRecordings.userId, userId));
    if (recs.some((r) => r.recordingSid || r.transcriptSid)) {
      const { twilio } = await import("./voice/recorder");
      for (const r of recs) {
        if (r.recordingSid) await twilio().deleteRecording(r.recordingSid).catch(() => undefined);
        if (r.transcriptSid) await twilio().deleteTranscript(r.transcriptSid).catch(() => undefined);
      }
    }
  } catch (error) {
    log.warn("account delete: twilio cleanup skipped", { error: error instanceof Error ? error.message : String(error) });
  }
  for (const table of userTables()) {
    const cols = getTableColumns(table) as unknown as Record<string, (typeof schema.users)["id"]>;
    const keyCols = FILE_COLUMNS.filter((c) => c in cols);
    if (keyCols.length) {
      const found = (await db.select().from(table).where(eq(cols.userId, userId))) as Record<string, unknown>[];
      for (const row of found) for (const c of keyCols) {
        const key = row[c];
        if (typeof key === "string" && key) { await blob().remove(key).catch(() => undefined); files++; }
      }
    }
    const [res] = (await db.delete(table).where(eq(cols.userId, userId))) as unknown as [{ affectedRows?: number }];
    rows += res?.affectedRows ?? 0;
  }
  await db.delete(schema.users).where(eq(schema.users.id, userId));
  return { files, rows };
}

/**
 * Records whose account no longer exists (e.g. a background read that finished after the account was deleted).
 * Rows with no userId (shared records) are never touched. With `remove`, deletes the rows and their stored files.
 */
export async function orphanRecords(remove: boolean) {
  const db = getDb();
  const tables: Array<{ table: string; rows: number }> = [];
  let files = 0;
  for (const table of userTables()) {
    const cols = getTableColumns(table) as unknown as Record<string, (typeof schema.users)["id"]>;
    const orphan = sql`${cols.userId} is not null and ${cols.userId} not in (select ${schema.users.id} from ${schema.users})`;
    const found = (await db.select().from(table).where(orphan)) as Record<string, unknown>[];
    if (!found.length) continue;
    tables.push({ table: getTableName(table), rows: found.length });
    if (!remove) continue;
    for (const row of found) for (const c of FILE_COLUMNS.filter((k) => k in cols)) {
      const key = row[c];
      if (typeof key === "string" && key) { await blob().remove(key).catch(() => undefined); files++; }
    }
    await db.delete(table).where(orphan);
  }
  return { tables, total: tables.reduce((n, t) => n + t.rows, 0), files };
}

/** Guarded entry point for the Account page. Staff (admin) accounts can't delete themselves here. */
export async function deleteOwnAccount(user: { id: number; role: string; unionId: string; passwordHash: string | null }, confirm: { password?: string | null; typed?: string | null }) {
  if (user.role === "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Staff accounts can't be deleted from here." });
  if (user.unionId.startsWith("local:") && user.passwordHash) {
    const { verifyPassword } = await import("./lib/password");
    if (!confirm.password || !(await verifyPassword(confirm.password, user.passwordHash))) throw new TRPCError({ code: "UNAUTHORIZED", message: "That password is incorrect." });
  } else if ((confirm.typed ?? "").trim() !== "DELETE") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Type DELETE to confirm." });
  }
  const result = await deleteAccountData(user.id);
  log.info("account deleted", { userId: user.id, files: result.files, rows: result.rows });
  return result;
}
