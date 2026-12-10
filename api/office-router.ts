import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { clientProfiles, staffAuditLog, users } from "@db/schema";
import { SERVICE_INTERESTS } from "@contracts/portal";
import { getDb } from "./queries/connection";
import { createRouter, adminQuery } from "./middleware";
import { actingCookie } from "./lib/acting";
import { log } from "./lib/logger";
import { deleteAccountData, orphanRecords } from "./account-delete";
import * as cookie from "cookie";
import { ACTING_COOKIE } from "./lib/acting";
import { generateTemporaryPassword, hashPassword } from "./lib/password";
import { findUserByUnionId } from "./queries/users";
import { assertServiceArea } from "./portal-router";
import { ACTION_LABELS } from "./lib/staff-audit";
import { RETENTION_DAYS, RETENTION_SYSTEM_ID, deletionDue } from "./lib/retention";

/** Back office: staff pick the client whose file they are working on. */
export const officeRouter = createRouter({
  clients: adminQuery.query(async () =>
    getDb().select({ id: users.id, name: users.name, email: users.email, createdAt: users.createdAt, lastSignInAt: users.lastSignInAt })
      .from(users).where(eq(users.role, "user")).orderBy(desc(users.createdAt))),

  /** Pick a client (or clear the choice with null). Only client accounts can be picked, never staff. */
  setClient: adminQuery
    .input(z.object({ clientId: z.number().int().positive().nullable() }))
    .mutation(async ({ ctx, input }) => {
      if (input.clientId !== null) {
        const client = await getDb().query.users.findFirst({ where: and(eq(users.id, input.clientId), eq(users.role, "user")) });
        if (!client) throw new TRPCError({ code: "NOT_FOUND", message: "That client account was not found." });
        log.info("office: client selected", { staffId: ctx.user.id, clientId: client.id });
      }
      ctx.resHeaders.append("set-cookie", actingCookie(ctx.req.headers, input.clientId));
      return { clientId: input.clientId };
    }),

  /** Staff audit log (CC7.1): newest first, optionally for one client. Read-only; there is no way to edit or delete entries. */
  auditLog: adminQuery
    .input(z.object({ clientId: z.number().int().positive().nullish(), limit: z.number().int().min(1).max(500).default(200) }).optional())
    .query(async ({ input }) => {
      const db = getDb();
      const rows = await db.select().from(staffAuditLog)
        .where(input?.clientId ? eq(staffAuditLog.clientId, input.clientId) : undefined)
        .orderBy(desc(staffAuditLog.id)).limit(input?.limit ?? 200);
      const ids = [...new Set(rows.flatMap((r) => [r.staffId, r.clientId]).filter((v): v is number => typeof v === "number"))];
      const people = ids.length ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, ids)) : [];
      const nameOf = new Map(people.map((p) => [p.id, p.name || p.email || `Account #${p.id}`]));
      return rows.map((r) => ({
        ...r,
        label: ACTION_LABELS[r.action] ?? r.action,
        staffName: r.staffId === RETENTION_SYSTEM_ID ? "Automatic retention" : nameOf.get(r.staffId) ?? `Account #${r.staffId} (deleted)`,
        clientName: r.clientId ? nameOf.get(r.clientId) ?? `Client #${r.clientId} (deleted)` : null,
      }));
    }),

  /**
   * Retention (data classification policy v1.1): closing a client's file starts the clock; the file and
   * everything in it is deleted automatically RETENTION_DAYS later unless it is reopened or on legal hold.
   */
  closeFile: adminQuery
    .input(z.object({ clientId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const client = await getDb().query.users.findFirst({ where: and(eq(users.id, input.clientId), eq(users.role, "user")) });
      if (!client) throw new TRPCError({ code: "NOT_FOUND", message: "That client account was not found." });
      if (client.fileClosedAt) throw new TRPCError({ code: "CONFLICT", message: "That file is already closed." });
      const closedAt = new Date();
      await getDb().update(users).set({ fileClosedAt: closedAt }).where(eq(users.id, client.id));
      return { clientId: client.id, closedAt, deletionDue: deletionDue(closedAt), legalHold: client.legalHold, retentionDays: RETENTION_DAYS };
    }),

  reopenFile: adminQuery
    .input(z.object({ clientId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const client = await getDb().query.users.findFirst({ where: and(eq(users.id, input.clientId), eq(users.role, "user")) });
      if (!client) throw new TRPCError({ code: "NOT_FOUND", message: "That client account was not found." });
      await getDb().update(users).set({ fileClosedAt: null }).where(eq(users.id, client.id));
      return { clientId: client.id };
    }),

  /** Legal hold: a held file is never deleted automatically, closed or not. */
  setLegalHold: adminQuery
    .input(z.object({ clientId: z.number().int().positive(), on: z.boolean() }))
    .mutation(async ({ input }) => {
      const client = await getDb().query.users.findFirst({ where: and(eq(users.id, input.clientId), eq(users.role, "user")) });
      if (!client) throw new TRPCError({ code: "NOT_FOUND", message: "That client account was not found." });
      await getDb().update(users).set({ legalHold: input.on }).where(eq(users.id, client.id));
      return { clientId: client.id, legalHold: input.on };
    }),

  /** Maintenance: records left behind by deleted accounts (counts only). */
  orphans: adminQuery.query(() => orphanRecords(false)),

  /** Maintenance: deletes those records and their stored files. */
  removeOrphans: adminQuery.mutation(async ({ ctx }) => {
    const result = await orphanRecords(true);
    log.info("office: orphaned records deleted", { staffId: ctx.user.id, total: result.total, files: result.files, tables: result.tables.map((t) => `${t.table}:${t.rows}`).join(",") });
    return result;
  }),

  /**
   * New client: creates the client's own account (with a temporary password staff can hand them) and intake file,
   * then opens that file in the back office so staff can upload documents and send them to the AI agent.
   */
  newClient: adminQuery
    .input(z.object({
      fullName: z.string().trim().min(2).max(160),
      email: z.string().trim().toLowerCase().email().max(320),
      phone: z.string().trim().max(40).optional(),
      address: z.string().trim().max(300).optional(),
      state: z.enum(["FL", "CA"]),
      county: z.string().min(2).max(80),
      serviceInterest: z.string().min(2).max(80).default(SERVICE_INTERESTS[0]),
    }))
    .mutation(async ({ ctx, input }) => {
      assertServiceArea(input.state, input.county);
      const unionId = `local:${input.email}`;
      if (await findUserByUnionId(unionId)) throw new TRPCError({ code: "CONFLICT", message: "An account with that email already exists. Pick that client from the list instead." });
      const temporaryPassword = generateTemporaryPassword();
      const db = getDb();
      await db.insert(users).values({ unionId, name: input.fullName, email: input.email, role: "user", passwordHash: await hashPassword(temporaryPassword) });
      const client = (await findUserByUnionId(unionId))!;
      await db.insert(clientProfiles).values({
        userId: client.id, fullName: input.fullName, email: input.email, phone: input.phone || null, address: input.address || null,
        state: input.state, county: input.county, serviceInterest: input.serviceInterest, contactPreference: "Phone",
      });
      ctx.resHeaders.append("set-cookie", actingCookie(ctx.req.headers, client.id));
      log.info("office: new client created", { staffId: ctx.user.id, clientId: client.id });
      return { clientId: client.id, email: input.email, temporaryPassword };
    }),

  /**
   * Permanently deletes a client account with all its records and stored files (same as the client's own
   * "Delete account"). Staff accounts can never be deleted here, and staff must type DELETE to confirm.
   */
  deleteClient: adminQuery
    .input(z.object({ clientId: z.number().int().positive(), confirm: z.literal("DELETE") }))
    .mutation(async ({ ctx, input }) => {
      const client = await getDb().query.users.findFirst({ where: and(eq(users.id, input.clientId), eq(users.role, "user")) });
      if (!client) throw new TRPCError({ code: "NOT_FOUND", message: "That client account was not found. Staff accounts cannot be deleted here." });
      const result = await deleteAccountData(client.id);
      // If this client's file was open in the back office, close it.
      if (Number(cookie.parse(ctx.req.headers.get("cookie") || "")[ACTING_COOKIE]) === client.id) ctx.resHeaders.append("set-cookie", actingCookie(ctx.req.headers, null));
      log.info("office: client deleted", { staffId: ctx.user.id, clientId: client.id, rows: result.rows, files: result.files });
      return { clientId: client.id, ...result };
    }),
});
