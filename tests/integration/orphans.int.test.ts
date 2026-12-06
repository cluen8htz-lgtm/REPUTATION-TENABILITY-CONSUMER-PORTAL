/**
 * Back-office maintenance: records whose account was deleted are found and removed; live accounts' records and
 * shared rows are untouched.
 *   RT_INTEGRATION_DB=1 npx vitest run --config vitest.integration.config.ts tests/integration/orphans.int.test.ts
 */
import { afterAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";

describe.skipIf(!run)("leftover records cleanup (integration)", () => {
  const stamp = Date.now();
  let liveId = 0;
  afterAll(async () => {
    if (liveId) await (await import("../../api/account-delete")).deleteAccountData(liveId);
  });

  it("finds only records of deleted accounts, and deletes them with their files", async () => {
    const db = (await import("../../api/queries/connection")).getDb();
    const schema = await import("../../db/schema");
    const { eq } = await import("drizzle-orm");
    const { blob } = await import("../../api/lib/blob");
    const { orphanRecords } = await import("../../api/account-delete");
    const before = await orphanRecords(false);
    await db.insert(schema.users).values({ unionId: `local:live-${stamp}@example.test`, name: "Live", username: `live${stamp}`, email: `live-${stamp}@example.test`, role: "user" });
    liveId = (await db.query.users.findFirst({ where: eq(schema.users.unionId, `local:live-${stamp}@example.test`) }))!.id;
    const ghost = 2_000_000_000 + (stamp % 1000);
    const key = `test/orphan-${stamp}.txt`;
    await blob().put(key, new TextEncoder().encode("x"), "text/plain");
    await db.insert(schema.documents).values({ userId: ghost, fileKey: key, fileName: "ghost.txt", contentType: "text/plain", size: 1, category: "other", folder: "Other" });
    await db.insert(schema.agentProposals).values({ userId: ghost, kind: "note", status: "info", summary: "ghost", payload: "{}" });
    await db.insert(schema.agentProposals).values({ userId: liveId, kind: "note", status: "info", summary: "live", payload: "{}" });
    const found = await orphanRecords(false);
    expect(found.total - before.total).toBe(2);
    const removed = await orphanRecords(true);
    expect(removed.total).toBe(found.total);
    expect(removed.files).toBeGreaterThanOrEqual(1);
    expect((await orphanRecords(false)).total).toBe(0);
    expect(await db.select().from(schema.agentProposals).where(eq(schema.agentProposals.userId, liveId))).toHaveLength(1);
    await expect(blob().get(key)).rejects.toThrow();
  });

  it("only staff can see or run it", async () => {
    const { appRouter } = await import("../../api/router");
    const client = { id: liveId, role: "user" } as never;
    const api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: client });
    await expect(api.office.orphans()).rejects.toThrow();
    await expect(api.office.removeOrphans()).rejects.toThrow();
  });
});
