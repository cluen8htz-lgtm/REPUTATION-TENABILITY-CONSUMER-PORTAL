import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { authedQuery, createRouter, officeQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { clientProfiles, courtCases, documents, users } from "@db/schema";
import { answerEstimate, breakdownScript, isDebtBuyer } from "@contracts/lawsuit";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).nullish();
const short = (n: number) => z.string().trim().max(n).nullish();
const blank = <T>(v: T | "" | null | undefined) => (v === "" || v === undefined ? null : v);

export const COURT_LEVELS = ["small_claims", "county", "circuit", "superior", "justice", "district"] as const;

/** Debt-collection lawsuit page: the client's court cases with the complaint facts, deadline estimate and video script. */
export const lawsuitRouter = createRouter({
  /** Client portal ("My lawsuit") and back office (client picked): same view of the client's own cases. */
  list: authedQuery.query(async ({ ctx }) => {
    const db = getDb();
    const userId = ctx.user.id;
    const [cases, profile, user] = await Promise.all([
      db.select().from(courtCases).where(eq(courtCases.userId, userId)).orderBy(desc(courtCases.createdAt)),
      db.query.clientProfiles.findFirst({ where: eq(clientProfiles.userId, userId) }),
      db.query.users.findFirst({ where: eq(users.id, userId), columns: { name: true } }),
    ]);
    const ids = cases.map((c) => c.id);
    const papers = ids.length
      ? await db.select({ id: documents.id, caseId: documents.caseId, name: documents.fileName, category: documents.category, createdAt: documents.createdAt })
        .from(documents).where(and(eq(documents.userId, userId), inArray(documents.caseId, ids))).orderBy(desc(documents.createdAt))
      : [];
    const firstName = (profile?.fullName || user?.name || "").trim().split(/\s+/)[0] || null;
    return cases.map((c) => ({
      ...c,
      debtBuyer: isDebtBuyer(c.plaintiff),
      estimate: answerEstimate(c),
      script: breakdownScript(c, firstName),
      papers: papers.filter((p) => p.caseId === c.id),
    }));
  }),

  /** Staff enter the facts read from the complaint, summons and proof of service. */
  saveFacts: officeQuery
    .input(z.object({
      id: z.number().int().positive(),
      plaintiff: z.string().trim().min(2).max(255),
      court: short(255),
      caseNumber: short(120),
      filedOn: day,
      servedOn: day,
      originalCreditor: short(255),
      accountType: short(80),
      chargeOffDate: day,
      lastPaymentDate: day,
      allegedBalance: z.number().int().min(0).max(100_000_000).nullish(),
      courtLevel: z.enum(COURT_LEVELS).or(z.literal("")).nullish(),
      nextDeadline: day,
      deadlineLabel: short(120),
    }))
    .mutation(async ({ ctx, input }) => {
      const { id, ...facts } = input;
      const set = Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, blank(v)]));
      const db = getDb();
      const [row] = await db.select({ id: courtCases.id }).from(courtCases).where(and(eq(courtCases.id, id), eq(courtCases.userId, ctx.user.id)));
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That case is not on this client's file." });
      await db.update(courtCases).set({ ...set, plaintiff: facts.plaintiff, updatedAt: new Date() }).where(eq(courtCases.id, id));
      return { ok: true };
    }),
});
