import { ErrorMessages } from "@contracts/constants";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { log } from "./lib/logger";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  // G9: a procedure that throws never reaches app.onError — the tRPC fetch
  // adapter catches it and returns its own 500 JSON, so the Hono error handler
  // is bypassed entirely. That left the most common real failure (a mutation
  // 500ing) with NO structured record in app.log on the server side; it only
  // appeared if the caller happened to log it in its own catch. This hook is the
  // missing server-side safety net. INTERNAL_SERVER_ERROR only: the TRPCErrors
  // thrown below (UNAUTHORIZED / FORBIDDEN) are deliberate business answers, not
  // crashes, and logging those would drown the file.
  errorFormatter({ shape, error }) {
    if (error.code === "INTERNAL_SERVER_ERROR") {
      log.error("trpc procedure failed", {
        path: shape.data?.path,
        code: error.code,
        error: error.message,
        stack: error.stack,
      });
    }
    return shape;
  },
});

export const createRouter = t.router;
export const publicQuery = t.procedure;

const requireAuth = t.middleware(async (opts) => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: ErrorMessages.unauthenticated,
    });
  }

  return next({ ctx: { ...ctx, user: ctx.user } });
});

function requireRole(role: string) {
  return t.middleware(async (opts) => {
    const { ctx, next } = opts;

    // Role checks use the real signed-in user, never the client picked in the back office.
    const self = ctx.staff ?? ctx.user;
    if (!self || self.role !== role) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: ErrorMessages.insufficientRole,
      });
    }

    return next({ ctx: { ...ctx, user: self } });
  });
}

export const authedQuery = t.procedure.use(requireAuth);
/** The signed-in person themselves (staff stay staff even with a client picked): account settings, sign-out. */
export const selfQuery = authedQuery.use(t.middleware(({ ctx, next }) => next({ ctx: { ...ctx, user: ctx.staff ?? ctx.user! } })));
export const adminQuery = authedQuery.use(requireRole("admin"));
/** Back office with a client picked: `ctx.user` is the client, `ctx.staff` the staff member. */
export const officeQuery = authedQuery.use(t.middleware(({ ctx, next }) => {
  if (!ctx.staff || ctx.staff.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Choose a client in the back office first." });
  return next({ ctx: { ...ctx, user: ctx.user!, staff: ctx.staff } });
}));
