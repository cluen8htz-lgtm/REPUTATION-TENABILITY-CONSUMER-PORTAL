import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { users } from "@db/schema";
import { getDb } from "./queries/connection";
import { createRouter, adminQuery } from "./middleware";
import { actingCookie } from "./lib/acting";
import { log } from "./lib/logger";
import { orphanRecords } from "./account-delete";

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
});
