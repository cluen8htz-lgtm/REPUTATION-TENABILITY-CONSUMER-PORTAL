import { APP_PATH } from "./app-download";
import * as cookie from "cookie";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { Session } from "@contracts/constants";
import { users, type User } from "@db/schema";
import { getSessionCookieOptions } from "./lib/cookies";
import { createRouter, adminQuery, publicQuery, selfQuery } from "./middleware";
import { actingCookie } from "./lib/acting";
import { env, googleSignInEnabled, kimiOAuthEnabled } from "./lib/env";
import { sessionSetCookie } from "./auth/session-cookie";
import { deleteOwnAccount } from "./account-delete";
import { generateTemporaryPassword, hashPassword, passwordProblem, verifyPassword } from "./lib/password";
import { clientIp, rateLimit } from "./lib/ratelimit";
import { getDb } from "./queries/connection";
import { findUserByUnionId } from "./queries/users";
import { aiConfigured } from "./ai/llm";
import { challengeCookie, challengeFromCookie, checkSecondFactor, codeError, issueChallenge, parseHashes, readChallenge, twoFactorOn } from "./auth/two-factor";
import { encryptSecret, decryptSecret, generateRecoveryCodes, generateSecret, hashRecoveryCode, otpauthUri, verifyTotp } from "./lib/totp";

const email = z.string().trim().toLowerCase().email().max(320);

async function issueSession(headers: Headers, resHeaders: Headers, unionId: string) {
  resHeaders.append("set-cookie", await sessionSetCookie(headers, unionId));
}

/** Last step of every website sign-in: record it, promote configured owner emails, set the session cookie. */
async function finishSignIn(headers: Headers, resHeaders: Headers, user: User) {
  const promote = Boolean(user.email && env.ownerEmails.includes(user.email)) && user.role !== "admin";
  await getDb().update(users).set({ lastSignInAt: new Date(), ...(promote ? { role: "admin" as const } : {}) }).where(eq(users.id, user.id));
  await issueSession(headers, resHeaders, user.unionId);
}

const TWO_FACTOR_ISSUER = "Reputation Tenability";
const twoFactorCode = z.string().trim().min(6).max(20);

export const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._]{1,28}[a-z0-9])$/;
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_RE, "Usernames are 3–30 characters: letters, numbers, dots or underscores, starting and ending with a letter or number.");

async function findByUsername(name: string) {
  return (await getDb().select().from(users).where(eq(users.username, name)).limit(1))[0];
}

async function throttle(headers: Headers, bucket: string) {
  const result = await rateLimit(`${bucket}:${clientIp(headers)}`, 10, 15 * 60 * 1000);
  if (!result.ok) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: `Too many attempts. Try again in ${Math.ceil(result.retryAfterSec / 60)} minute(s).` });
  }
}

export const authRouter = createRouter({
  me: publicQuery.query((opts) => {
    const user = opts.ctx.staff ?? opts.ctx.user;
    if (!user) return null;
    // Never send credentials or two-factor secrets to the browser.
    const { passwordHash: _p, totpSecret: _s, totpRecoveryCodes: _r, totpLastStep: _l, ...safe } = user;
    void _p; void _s; void _r; void _l;
    const client = opts.ctx.staff ? opts.ctx.user : undefined;
    return { ...safe, twoFactor: twoFactorOn(user), officeClient: client ? { id: client.id, name: client.name, email: client.email } : null };
  }),

  /** Public capability flags so the UI only offers what the server supports. */
  config: publicQuery.query(() => ({
    registration: env.allowRegistration,
    kimiOAuth: kimiOAuthEnabled,
    google: googleSignInEnabled,
    ai: aiConfigured(),
    // Served from our own domain so phones never have to reach GitHub.
    scannerAppUrl: APP_PATH,
  })),

  register: publicQuery
    .input(z.object({ name: z.string().trim().min(2).max(120), username, email, password: z.string().max(200) }))
    .mutation(async ({ ctx, input }) => {
      // Invitation-only portals still let the configured owner emails create the first staff accounts.
      if (!env.allowRegistration && !env.ownerEmails.includes(input.email)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Accounts are by invitation only. Contact Reputation Tenability staff for access." });
      }
      await throttle(ctx.req.headers, "register");
      const problem = passwordProblem(input.password);
      if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: problem });
      const unionId = `local:${input.email}`;
      if (await findUserByUnionId(unionId)) {
        throw new TRPCError({ code: "CONFLICT", message: "An account with that email already exists. Sign in instead." });
      }
      if (await findByUsername(input.username)) {
        throw new TRPCError({ code: "CONFLICT", message: "That username is taken. Try another." });
      }
      const role = env.ownerEmails.includes(input.email) ? "admin" : "user";
      await getDb().insert(users).values({
        unionId,
        name: input.name,
        username: input.username,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        role,
        lastSignInAt: new Date(),
      });
      await issueSession(ctx.req.headers, ctx.resHeaders, unionId);
      return { ok: true };
    }),

  login: publicQuery
    .input(z.object({ identifier: z.string().trim().toLowerCase().min(1).max(320), password: z.string().max(200) }))
    .mutation(async ({ ctx, input }) => {
      await throttle(ctx.req.headers, "login");
      const user = input.identifier.includes("@")
        ? await findUserByUnionId(`local:${input.identifier}`)
        : await findByUsername(input.identifier);
      // Always run a hash comparison so response timing doesn't reveal accounts.
      const valid = await verifyPassword(input.password, user?.passwordHash ?? "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
      if (!user || !valid) throw new TRPCError({ code: "UNAUTHORIZED", message: "Username/email or password is incorrect." });
      if (twoFactorOn(user)) {
        // Password was right; no session until the authenticator code is checked too.
        ctx.resHeaders.append("set-cookie", challengeCookie(ctx.req.headers, await issueChallenge(user)));
        return { ok: true, twoFactor: true as const };
      }
      await finishSignIn(ctx.req.headers, ctx.resHeaders, user);
      return { ok: true, twoFactor: false as const };
    }),

  /** Second sign-in step: the code from the authenticator app (or a recovery code) for the pending challenge. */
  verifyTwoFactor: publicQuery
    .input(z.object({ code: twoFactorCode }))
    .mutation(async ({ ctx, input }) => {
      await throttle(ctx.req.headers, "two-factor");
      const unionId = await readChallenge(challengeFromCookie(ctx.req.headers));
      const user = unionId ? await findUserByUnionId(unionId) : undefined;
      if (!user || !twoFactorOn(user)) {
        ctx.resHeaders.append("set-cookie", challengeCookie(ctx.req.headers, null));
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Your sign-in timed out. Sign in again." });
      }
      const check = await checkSecondFactor(user, input.code, ctx.req.headers);
      if (!check.ok) throw new TRPCError({ code: check.reason === "throttled" ? "TOO_MANY_REQUESTS" : "UNAUTHORIZED", message: codeError(check) });
      ctx.resHeaders.append("set-cookie", challengeCookie(ctx.req.headers, null));
      await finishSignIn(ctx.req.headers, ctx.resHeaders, user);
      return { ok: true, via: check.via, recoveryLeft: check.recoveryLeft };
    }),

  twoFactorStatus: selfQuery.query(({ ctx }) => ({
    enabled: twoFactorOn(ctx.user),
    enabledAt: ctx.user.totpEnabledAt,
    recoveryCodesLeft: twoFactorOn(ctx.user) ? parseHashes(ctx.user.totpRecoveryCodes).length : 0,
  })),

  /** Step 1 of turning two-factor on: a new secret to add to the authenticator app. Not active until confirmed. */
  twoFactorSetup: selfQuery.mutation(async ({ ctx }) => {
    if (twoFactorOn(ctx.user)) throw new TRPCError({ code: "CONFLICT", message: "Two-factor sign-in is already on." });
    const secret = generateSecret();
    await getDb().update(users).set({ totpSecret: encryptSecret(secret, env.appSecret), totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: null }).where(eq(users.id, ctx.user.id));
    const account = ctx.user.email ?? ctx.user.username ?? `account-${ctx.user.id}`;
    return { secret, uri: otpauthUri(TWO_FACTOR_ISSUER, account, secret) };
  }),

  /** Step 2: confirm with a code from the app. Turns two-factor on and returns the recovery codes, shown once. */
  twoFactorEnable: selfQuery
    .input(z.object({ code: twoFactorCode }))
    .mutation(async ({ ctx, input }) => {
      await throttle(ctx.req.headers, "two-factor");
      if (twoFactorOn(ctx.user)) throw new TRPCError({ code: "CONFLICT", message: "Two-factor sign-in is already on." });
      const secret = ctx.user.totpSecret ? decryptSecret(ctx.user.totpSecret, env.appSecret) : null;
      if (!secret) throw new TRPCError({ code: "BAD_REQUEST", message: "Start setup again: no authenticator key is waiting to be confirmed." });
      const step = verifyTotp(secret, input.code);
      if (step === null) throw new TRPCError({ code: "BAD_REQUEST", message: "That code doesn't match. Check the app shows Reputation Tenability and enter the current 6-digit code." });
      const recoveryCodes = generateRecoveryCodes();
      await getDb().update(users).set({
        totpEnabledAt: new Date(), totpLastStep: step,
        totpRecoveryCodes: JSON.stringify(recoveryCodes.map((c) => hashRecoveryCode(c, env.appSecret))),
      }).where(eq(users.id, ctx.user.id));
      return { recoveryCodes };
    }),

  /** Turn two-factor off: needs a current code, and the password for email/password accounts. */
  twoFactorDisable: selfQuery
    .input(z.object({ code: twoFactorCode, password: z.string().max(200).nullish() }))
    .mutation(async ({ ctx, input }) => {
      await throttle(ctx.req.headers, "two-factor");
      if (!twoFactorOn(ctx.user)) throw new TRPCError({ code: "BAD_REQUEST", message: "Two-factor sign-in is already off." });
      if (ctx.user.unionId.startsWith("local:") && !(await verifyPassword(input.password ?? "", ctx.user.passwordHash))) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Your password is incorrect." });
      }
      const check = await checkSecondFactor(ctx.user, input.code, ctx.req.headers);
      if (!check.ok) throw new TRPCError({ code: check.reason === "throttled" ? "TOO_MANY_REQUESTS" : "UNAUTHORIZED", message: codeError(check) });
      await getDb().update(users).set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: null }).where(eq(users.id, ctx.user.id));
      return { ok: true };
    }),

  /** Replace all recovery codes (the old ones stop working). Needs a current code. */
  twoFactorNewRecoveryCodes: selfQuery
    .input(z.object({ code: twoFactorCode }))
    .mutation(async ({ ctx, input }) => {
      await throttle(ctx.req.headers, "two-factor");
      if (!twoFactorOn(ctx.user)) throw new TRPCError({ code: "BAD_REQUEST", message: "Turn on two-factor sign-in first." });
      const check = await checkSecondFactor(ctx.user, input.code, ctx.req.headers);
      if (!check.ok) throw new TRPCError({ code: check.reason === "throttled" ? "TOO_MANY_REQUESTS" : "UNAUTHORIZED", message: codeError(check) });
      const recoveryCodes = generateRecoveryCodes();
      await getDb().update(users).set({ totpRecoveryCodes: JSON.stringify(recoveryCodes.map((c) => hashRecoveryCode(c, env.appSecret))) }).where(eq(users.id, ctx.user.id));
      return { recoveryCodes };
    }),

  /** Staff: turn off two-factor for someone who lost their phone and recovery codes (after confirming who they are). */
  resetClientTwoFactor: adminQuery
    .input(z.object({ userId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      if (input.userId === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "Turn off your own two-factor sign-in from the Account page." });
      const user = (await getDb().select().from(users).where(eq(users.id, input.userId)).limit(1))[0];
      if (!user) throw new TRPCError({ code: "NOT_FOUND", message: "Account not found." });
      await getDb().update(users).set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: null }).where(eq(users.id, user.id));
      return { ok: true, email: user.email };
    }),

  usernameAvailable: publicQuery
    .input(z.object({ username: z.string().trim().toLowerCase().max(40) }))
    .query(async ({ input }) => {
      if (!USERNAME_RE.test(input.username)) return { available: false, valid: false };
      return { available: !(await findByUsername(input.username)), valid: true };
    }),

  /** Let accounts created before usernames existed (or via Google) pick one. */
  setUsername: selfQuery
    .input(z.object({ username }))
    .mutation(async ({ ctx, input }) => {
      const taken = await findByUsername(input.username);
      if (taken && taken.id !== ctx.user.id) throw new TRPCError({ code: "CONFLICT", message: "That username is taken. Try another." });
      await getDb().update(users).set({ username: input.username }).where(eq(users.id, ctx.user.id));
      return { ok: true };
    }),

  changePassword: selfQuery
    .input(z.object({ current: z.string().max(200), next: z.string().max(200) }))
    .mutation(async ({ ctx, input }) => {
      if (!ctx.user.passwordHash || !(await verifyPassword(input.current, ctx.user.passwordHash))) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Current password is incorrect." });
      }
      const problem = passwordProblem(input.next);
      if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: problem });
      await getDb().update(users).set({ passwordHash: await hashPassword(input.next) }).where(eq(users.id, ctx.user.id));
      return { ok: true };
    }),

  /** Staff: create a client account (invitation-only portals). Returns a one-time temporary password. */
  inviteClient: adminQuery
    .input(z.object({ name: z.string().trim().min(2).max(120), email, role: z.enum(["user", "admin"]).default("user") }))
    .mutation(async ({ input }) => {
      const unionId = `local:${input.email}`;
      if (await findUserByUnionId(unionId)) throw new TRPCError({ code: "CONFLICT", message: "An account with that email already exists." });
      const temporaryPassword = generateTemporaryPassword();
      await getDb().insert(users).values({ unionId, name: input.name, email: input.email, role: input.role, passwordHash: await hashPassword(temporaryPassword) });
      return { email: input.email, temporaryPassword };
    }),

  /** Staff: issue a new temporary password for an existing email/password account. */
  resetClientPassword: adminQuery
    .input(z.object({ userId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const user = (await getDb().select().from(users).where(eq(users.id, input.userId)).limit(1))[0];
      if (!user || !user.unionId.startsWith("local:")) throw new TRPCError({ code: "BAD_REQUEST", message: "Only email/password accounts can be reset here." });
      const temporaryPassword = generateTemporaryPassword();
      await getDb().update(users).set({ passwordHash: await hashPassword(temporaryPassword) }).where(eq(users.id, user.id));
      return { email: user.email, temporaryPassword };
    }),

  /** Permanently delete the signed-in client's account, records and files, then sign out. */
  deleteAccount: selfQuery
    .input(z.object({ password: z.string().max(200).nullish(), typed: z.string().max(20).nullish() }))
    .mutation(async ({ ctx, input }) => {
      await throttle(ctx.req.headers, "login");
      const result = await deleteOwnAccount(ctx.user, input);
      const opts = getSessionCookieOptions(ctx.req.headers);
      ctx.resHeaders.append("set-cookie", cookie.serialize(Session.cookieName, "", {
        httpOnly: opts.httpOnly, path: opts.path, sameSite: opts.sameSite?.toLowerCase() as "lax" | "none", secure: opts.secure, maxAge: 0,
      }));
      return { ok: true, ...result };
    }),

  logout: selfQuery.mutation(async ({ ctx }) => {
    const opts = getSessionCookieOptions(ctx.req.headers);
    ctx.resHeaders.append("set-cookie", actingCookie(ctx.req.headers, null));
    ctx.resHeaders.append(
      "set-cookie",
      cookie.serialize(Session.cookieName, "", {
        httpOnly: opts.httpOnly,
        path: opts.path,
        sameSite: opts.sameSite?.toLowerCase() as "lax" | "none",
        secure: opts.secure,
        maxAge: 0,
      }),
    );
    return { success: true };
  }),
});
