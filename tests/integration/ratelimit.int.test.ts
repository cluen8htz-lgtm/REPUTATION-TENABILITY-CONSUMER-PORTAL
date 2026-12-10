/**
 * The database-backed rate limiter (gap G-023): counts live in the `rateLimits` table, so they
 * survive a restart and are shared across instances; windows reset; parallel attempts all count.
 *   RT_INTEGRATION_DB=1 npx vitest run --config vitest.integration.config.ts tests/integration/ratelimit.int.test.ts
 */
import { describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";

describe.skipIf(!run)("rate limiter (integration)", () => {
  it("stores counts in the database, blocks over the limit and resets after the window", async () => {
    const { rateLimit } = await import("../../api/lib/ratelimit");
    const { getDb } = await import("../../api/queries/connection");
    const { rateLimits } = await import("../../db/schema");
    const { eq } = await import("drizzle-orm");
    const db = getDb();
    const key = `test-limit:${Date.now()}:${Math.random()}`;

    for (let i = 1; i <= 3; i++) expect((await rateLimit(key, 3, 60_000)).ok).toBe(true);
    const blocked = await rateLimit(key, 3, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(60);

    // The count is in the table, not in this process: a restarted server would see it.
    const [row] = await db.select().from(rateLimits).where(eq(rateLimits.bucket, key));
    expect(row.count).toBe(4);

    // An expired window starts again at 1.
    await db.update(rateLimits).set({ resetAt: Date.now() - 1 }).where(eq(rateLimits.bucket, key));
    expect((await rateLimit(key, 3, 60_000)).ok).toBe(true);
    const [fresh] = await db.select().from(rateLimits).where(eq(rateLimits.bucket, key));
    expect(fresh.count).toBe(1);
    expect(fresh.resetAt).toBeGreaterThan(Date.now());
    await db.delete(rateLimits).where(eq(rateLimits.bucket, key));
  });

  it("counts every attempt made at the same time", async () => {
    const { rateLimit } = await import("../../api/lib/ratelimit");
    const { getDb } = await import("../../api/queries/connection");
    const { rateLimits } = await import("../../db/schema");
    const { eq } = await import("drizzle-orm");
    const key = `test-parallel:${Date.now()}:${Math.random()}`;
    const results = await Promise.all(Array.from({ length: 20 }, () => rateLimit(key, 5, 60_000)));
    const [row] = await getDb().select().from(rateLimits).where(eq(rateLimits.bucket, key));
    expect(row.count).toBe(20);
    expect(results.filter((r) => !r.ok).length).toBeGreaterThanOrEqual(15);
    await getDb().delete(rateLimits).where(eq(rateLimits.bucket, key));
  });
});
