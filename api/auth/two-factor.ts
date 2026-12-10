/**
 * two-factor.ts — the second sign-in step, shared by every way of signing in (password, Google,
 * Kimi, the RT Scanner app). After the first factor succeeds, an account with two-factor on gets a
 * short-lived signed challenge instead of a session; only a valid authenticator or recovery code
 * turns that challenge into a session.
 *
 * Website: the challenge rides in an HttpOnly cookie. App: it is returned in the JSON body.
 */
import * as cookie from "cookie";
import * as jose from "jose";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { users, type User } from "@db/schema";
import { env } from "../lib/env";
import { getSessionCookieOptions } from "../lib/cookies";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { getDb } from "../queries/connection";
import { consumeRecoveryCode, decryptSecret, verifyTotp } from "../lib/totp";

export const CHALLENGE_COOKIE = "rt_2fa";
const CHALLENGE_TTL_SEC = 5 * 60;
const AUDIENCE = "rt-two-factor";
// Own key (derived from APP_SECRET), so a challenge can never be passed off as a session token or vice versa.
const key = () => new TextEncoder().encode(`rt-two-factor-challenge:${env.appSecret}`);

export const twoFactorOn = (user: Pick<User, "totpEnabledAt" | "totpSecret">) => Boolean(user.totpEnabledAt && user.totpSecret);

export async function issueChallenge(user: Pick<User, "id" | "unionId">): Promise<string> {
  return new jose.SignJWT({ uid: user.unionId })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(AUDIENCE)
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime(`${CHALLENGE_TTL_SEC}s`)
    .sign(key());
}

/** The unionId a valid, unexpired challenge was issued for, else null. */
export async function readChallenge(token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jose.jwtVerify(token, key(), { algorithms: ["HS256"], audience: AUDIENCE });
    return typeof payload.uid === "string" ? payload.uid : null;
  } catch {
    return null;
  }
}

export function challengeCookie(requestHeaders: Headers, token: string | null): string {
  const opts = getSessionCookieOptions(requestHeaders);
  return cookie.serialize(CHALLENGE_COOKIE, token ?? "", {
    httpOnly: true, path: "/", sameSite: "lax", secure: opts.secure, maxAge: token ? CHALLENGE_TTL_SEC : 0,
  });
}

export const challengeFromCookie = (requestHeaders: Headers) => cookie.parse(requestHeaders.get("cookie") || "")[CHALLENGE_COOKIE];

export type CodeCheck = { ok: true; via: "app" | "recovery"; recoveryLeft: number } | { ok: false; reason: "invalid" | "throttled"; retryAfterSec?: number };

/**
 * Checks an authenticator code (6 digits) or a recovery code for a user with two-factor on and
 * records its use: the time step for app codes, removal for recovery codes. Limited to 5 tries per
 * account and 10 per IP address every 15 minutes, so codes can't be guessed.
 */
export async function checkSecondFactor(user: User, code: string, requestHeaders: Headers): Promise<CodeCheck> {
  for (const [bucket, limit] of [[`2fa-user:${user.id}`, 5], [`2fa-ip:${clientIp(requestHeaders)}`, 10]] as const) {
    const r = await rateLimit(bucket, limit, 15 * 60 * 1000);
    if (!r.ok) return { ok: false, reason: "throttled", retryAfterSec: r.retryAfterSec };
  }
  const secret = user.totpSecret ? decryptSecret(user.totpSecret, env.appSecret) : null;
  if (!secret || !user.totpEnabledAt) return { ok: false, reason: "invalid" };
  const db = getDb();
  const recoveryHashes = parseHashes(user.totpRecoveryCodes);

  const step = verifyTotp(secret, code, { lastStep: user.totpLastStep });
  if (step !== null) {
    // Conditional update: if two requests race with the same code, only one wins.
    const [result] = await db.update(users).set({ totpLastStep: step })
      .where(and(eq(users.id, user.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))));
    if (affected(result) === 1) return { ok: true, via: "app", recoveryLeft: recoveryHashes.length };
    return { ok: false, reason: "invalid" };
  }

  const remaining = consumeRecoveryCode(code, recoveryHashes, env.appSecret);
  if (remaining) {
    const [result] = await db.update(users).set({ totpRecoveryCodes: JSON.stringify(remaining) })
      .where(and(eq(users.id, user.id), eq(users.totpRecoveryCodes, user.totpRecoveryCodes ?? "")));
    if (affected(result) === 1) return { ok: true, via: "recovery", recoveryLeft: remaining.length };
  }
  return { ok: false, reason: "invalid" };
}

export function parseHashes(stored: string | null | undefined): string[] {
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter((h): h is string => typeof h === "string") : [];
  } catch {
    return [];
  }
}

const affected = (result: unknown) => (result as { affectedRows?: number } | undefined)?.affectedRows ?? 0;

export const codeError = (check: Extract<CodeCheck, { ok: false }>) =>
  check.reason === "throttled"
    ? `Too many code attempts. Try again in ${Math.ceil((check.retryAfterSec ?? 900) / 60)} minute(s).`
    : "That code is incorrect or has already been used. Check your authenticator app and try again.";
