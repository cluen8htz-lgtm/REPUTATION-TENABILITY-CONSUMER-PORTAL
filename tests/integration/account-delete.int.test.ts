/**
 * "Delete my account" against a real MySQL/MariaDB database: a throwaway client with rows in several modules is
 * removed completely (every userId table and the user row); wrong passwords and staff accounts are refused.
 *   RT_INTEGRATION_DB=1 npx vitest run --config vitest.integration.config.ts tests/integration/account-delete.int.test.ts
 */
import { describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";

describe.skipIf(!run)("delete my account (integration)", () => {
  it("removes every record and the account, and refuses bad confirmations", async () => {
    const { appRouter } = await import("../../api/router");
    const { getDb } = await import("../../api/queries/connection");
    const { hashPassword } = await import("../../api/lib/password");
    const { userTables } = await import("../../api/account-delete");
    const { eq } = await import("drizzle-orm");
    const { getTableColumns } = await import("drizzle-orm");
    const schema = await import("../../db/schema");
    const db = getDb();
    const stamp = Date.now();
    const pw = `Del-Test-${stamp}-x`;
    await db.insert(schema.users).values({ unionId: `local:del-${stamp}@example.test`, name: "Delete Test", username: `del${stamp}`, email: `del-${stamp}@example.test`, passwordHash: await hashPassword(pw), role: "user" });
    const user = (await db.query.users.findFirst({ where: eq(schema.users.username, `del${stamp}`) }))!;
    const uid = user.id;
    await db.insert(schema.fcbaStatements).values({ userId: uid, fileKey: `del-test-${stamp}`, fileName: "a.pdf", exhibitLabel: "Exhibit A", category: "statements", folder: "x" });
    await db.insert(schema.fcbaViolationLog).values({ userId: uid, violationDate: "2026-01-01", defendant: "X", statute: "§ 1", basis: "b", solRule: "r" });
    await db.insert(schema.callLogs).values({ userId: uid, collectorName: "C", calledAt: "2026-01-01 10:00", summary: "s" });
    await db.insert(schema.caselawEntries).values({ userId: uid, data: "{}" });
    await db.insert(schema.intakeParams).values({ userId: uid, data: "{}" });
    await db.insert(schema.operatorState).values({ userId: uid, lastBackupAt: new Date() });
    const api = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user });

    await expect(api.auth.deleteAccount({ password: "wrong-password-1" })).rejects.toThrow(/incorrect/);
    const res = await api.auth.deleteAccount({ password: pw });
    expect(res.ok).toBe(true);
    expect(res.files).toBe(1);
    expect(await db.query.users.findFirst({ where: eq(schema.users.id, uid) })).toBeUndefined();
    const tables = userTables();
    expect(tables.length).toBeGreaterThan(20);
    for (const t of tables) {
      const cols = getTableColumns(t) as unknown as Record<string, typeof schema.users.id>;
      expect(await db.select().from(t).where(eq(cols.userId, uid))).toHaveLength(0);
    }

    const admin = { ...user, id: 999999998, role: "admin" as const };
    const adminApi = appRouter.createCaller({ req: new Request("http://localhost/"), resHeaders: new Headers(), user: admin });
    await expect(adminApi.auth.deleteAccount({ password: pw })).rejects.toThrow(/Staff accounts/);
  });
});
