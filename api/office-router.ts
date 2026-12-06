import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { clientProfiles, users } from "@db/schema";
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
