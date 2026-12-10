/**
 * Retention (data classification policy v1.1, G-016): files closed 90+ days ago are deleted with all their
 * records; open files, recently closed files, files on legal hold and staff accounts are never touched;
 * each deletion is written to the staff audit log. Closing, reopening and holds are staff-only.
 *   RT_INTEGRATION_DB=1 npx vitest run --config vitest.integration.config.ts tests/integration/retention.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const DAY = 86_400_000;

describe.skipIf(!run)("file retention (integration)", () => {
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let inArray: typeof import("drizzle-orm")["inArray"];
  const stamp = Date.now();
  const ids: Record<string, number> = {};
  const make = async (key: string, role: "user" | "admin", fileClosedAt: Date | null, legalHold = false) => {
    const unionId = `local:ret-${key}-${stamp}@example.test`;
    await db.insert(schema.users).values({ unionId, name: `Ret ${key}`, username: `ret${key}${stamp}`.slice(0, 40), email: `ret-${key}-${stamp}@example.test`, role, fileClosedAt, legalHold });
    ids[key] = (await db.query.users.findFirst({ where: eq(schema.users.unionId, unionId) }))!.id;
    await db.insert(schema.intakeParams).values({ userId: ids[key], data: "{}" });
  };
  const exists = async (key: string) => !!(await db.query.users.findFirst({ where: eq(schema.users.id, ids[key]) }));

  beforeAll(async () => {
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    ({ eq, inArray } = await import("drizzle-orm"));
    const now = Date.now();
    await make("expired", "user", new Date(now - 91 * DAY));
    await make("recent", "user", new Date(now - 30 * DAY));
    await make("open", "user", null);
    await make("held", "user", new Date(now - 200 * DAY), true);
    await make("staff", "admin", new Date(now - 200 * DAY));
  });
  afterAll(async () => {
    const all = Object.values(ids);
    await db.delete(schema.intakeParams).where(inArray(schema.intakeParams.userId, all));
    await db.delete(schema.staffAuditLog).where(inArray(schema.staffAuditLog.clientId, all));
    await db.delete(schema.users).where(inArray(schema.users.id, all));
  });

  it("deletes only files closed 90+ days ago and not on hold, and logs each deletion", async () => {
    const { runRetention } = await import("../../api/lib/retention");
    const { deleted } = await runRetention();
    expect(deleted).toContain(ids.expired);
    for (const k of ["recent", "open", "held", "staff"]) expect(deleted).not.toContain(ids[k]);
    expect(await exists("expired")).toBe(false);
    expect(await db.select().from(schema.intakeParams).where(eq(schema.intakeParams.userId, ids.expired))).toHaveLength(0);
    for (const k of ["recent", "open", "held", "staff"]) expect(await exists(k)).toBe(true);
    const [entry] = await db.select().from(schema.staffAuditLog).where(eq(schema.staffAuditLog.clientId, ids.expired));
    expect(entry.action).toBe("retention.delete");
    expect(entry.staffId).toBe(0);
    expect(entry.detail).toMatch(/deleted after 90 days/);
  });

  it("lets staff close, reopen and hold files, and refuses clients", async () => {
    const { appRouter } = await import("../../api/router");
    const { createContext } = await import("../../api/context");
    const { signSessionToken } = await import("../../api/kimi/session");
    const caller = async (unionId: string) => {
      const cookie = `rt_sid=${await signSessionToken({ unionId, clientId: "test", name: "x" } as never)}`;
      return appRouter.createCaller(await createContext({ req: new Request("http://localhost/api/trpc", { headers: { cookie, host: "localhost" } }), resHeaders: new Headers(), info: {} as never }));
    };
    const staff = await caller(`local:ret-staff-${stamp}@example.test`);
    const closed = await staff.office.closeFile({ clientId: ids.open });
    expect(closed.deletionDue.getTime() - closed.closedAt.getTime()).toBe(90 * DAY);
    await expect(staff.office.closeFile({ clientId: ids.open })).rejects.toThrow(/already closed/);
    await staff.office.reopenFile({ clientId: ids.open });
    expect((await db.query.users.findFirst({ where: eq(schema.users.id, ids.open) }))!.fileClosedAt).toBeNull();
    await staff.office.setLegalHold({ clientId: ids.recent, on: true });
    expect((await db.query.users.findFirst({ where: eq(schema.users.id, ids.recent) }))!.legalHold).toBe(true);
    await expect(staff.office.closeFile({ clientId: ids.staff })).rejects.toThrow(/not found/);
    const client = await caller(`local:ret-recent-${stamp}@example.test`);
    await expect(client.office.closeFile({ clientId: ids.open })).rejects.toThrow();
    await expect(client.office.setLegalHold({ clientId: ids.recent, on: false })).rejects.toThrow();
  });
});
