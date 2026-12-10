import { eq, lt, sql } from "drizzle-orm";
import { rateLimits } from "@db/schema";
import { getDb } from "../queries/connection";

export type RateLimitResult = { ok: boolean; retryAfterSec: number };

/**
 * Fixed-window limiter stored in the `rateLimits` table, so counts survive restarts and
 * deploys and are shared by every app instance (gap G-023). Each call counts one attempt.
 * If the database can't be reached, it falls back to a per-process counter rather than
 * letting sign-in fail or go unlimited.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const bucket = key.slice(0, 191);
  try {
    return await dbRateLimit(bucket, limit, windowMs);
  } catch (e) {
    console.error("[ratelimit] database unavailable, using in-memory limiter:", (e as Error).message);
    return memoryRateLimit(bucket, limit, windowMs);
  }
}

async function dbRateLimit(bucket: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const db = getDb();
  const now = Date.now();
  const resetAt = now + windowMs;
  // One atomic upsert. MySQL applies the assignments left to right, so `count` is decided
  // while `resetAt` still holds the old window end.
  await db.execute(sql`
    INSERT INTO ${rateLimits} (${rateLimits.bucket}, ${rateLimits.count}, ${rateLimits.resetAt})
    VALUES (${bucket}, 1, ${resetAt})
    ON DUPLICATE KEY UPDATE
      ${rateLimits.count} = IF(${rateLimits.resetAt} <= ${now}, 1, ${rateLimits.count} + 1),
      ${rateLimits.resetAt} = IF(${rateLimits.resetAt} <= ${now}, ${resetAt}, ${rateLimits.resetAt})`);
  const [row] = await db.select().from(rateLimits).where(eq(rateLimits.bucket, bucket)).limit(1);
  // About 1 call in 200 clears windows that ended over a day ago, so the table stays small.
  if (Math.random() < 0.005) await db.delete(rateLimits).where(lt(rateLimits.resetAt, now - 86_400_000));
  if (!row) return { ok: true, retryAfterSec: 0 };
  return { ok: row.count <= limit, retryAfterSec: row.count <= limit ? 0 : Math.max(1, Math.ceil((row.resetAt - now) / 1000)) };
}

const buckets = new Map<string, { count: number; resetAt: number }>();

export function memoryRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    return { ok: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  return { ok: bucket.count <= limit, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
}

export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "local";
}
