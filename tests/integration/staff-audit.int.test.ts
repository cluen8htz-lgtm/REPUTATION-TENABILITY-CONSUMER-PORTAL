/**
 * Staff audit log (CC7.1): staff changes and staff file downloads are recorded with who, what,
 * which client and when; clients' own actions and failed attempts are not; the log is staff-only.
 *   RT_INTEGRATION_DB=1 npx vitest run --config vitest.integration.config.ts tests/integration/staff-audit.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";

describe.skipIf(!run)("staff audit log (integration)", () => {
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let appRouter: typeof import("../../api/router")["appRouter"];
  let createContext: typeof import("../../api/context")["createContext"];
  let staffId = 0;
  let clientId = 0;
  let staffCookie = "";
  let clientCookie = "";
  const stamp = Date.now();
  const staffUnion = `local:audit-staff-${stamp}@example.test`;
  const clientUnion = `local:audit-client-${stamp}@example.test`;

  const caller = async (cookie: string) => {
    const req = new Request("http://localhost/api/trpc", { headers: { cookie, host: "localhost", "x-forwarded-for": "203.0.113.7" } });
    const ctx = await createContext({ req, resHeaders: new Headers(), info: {} as never });
    return { api: appRouter.createCaller(ctx), ctx };
  };
  const entries = async () => db.select().from(schema.staffAuditLog).where(eq(schema.staffAuditLog.staffId, staffId));

  beforeAll(async () => {
    ({ appRouter } = await import("../../api/router"));
    ({ createContext } = await import("../../api/context"));
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    eq = (await import("drizzle-orm")).eq;
    const { signSessionToken } = await import("../../api/kimi/session");
    const { hashPassword } = await import("../../api/lib/password");
    await db.insert(schema.users).values({ unionId: staffUnion, name: "Audit Staff", username: `astaff${stamp}`, email: `audit-staff-${stamp}@example.test`, role: "admin" });
    await db.insert(schema.users).values({ unionId: clientUnion, name: "Audit Client", username: `aclient${stamp}`, email: `audit-client-${stamp}@example.test`, role: "user", passwordHash: await hashPassword("Audit-Client-Pass-1") });
    staffId = (await db.query.users.findFirst({ where: eq(schema.users.unionId, staffUnion) }))!.id;
    clientId = (await db.query.users.findFirst({ where: eq(schema.users.unionId, clientUnion) }))!.id;
    staffCookie = `rt_sid=${await signSessionToken({ unionId: staffUnion, clientId: "test", name: "Audit Staff" } as never)}`;
    clientCookie = `rt_sid=${await signSessionToken({ unionId: clientUnion, clientId: "test", name: "Audit Client" } as never)}`;
  });
  afterAll(async () => {
    await db.delete(schema.staffAuditLog).where(eq(schema.staffAuditLog.staffId, staffId));
    await db.delete(schema.users).where(eq(schema.users.unionId, staffUnion));
    await db.delete(schema.users).where(eq(schema.users.unionId, clientUnion));
  });

  it("records opening a client's file, password and two-factor resets, with client and IP", async () => {
    const { api } = await caller(staffCookie);
    await api.office.setClient({ clientId });
    const reset = await api.auth.resetClientPassword({ userId: clientId });
    await api.auth.resetClientTwoFactor({ userId: clientId });
    const rows = await entries();
    expect(rows.map((r) => r.action).sort()).toEqual(["auth.resetClientPassword", "auth.resetClientTwoFactor", "office.setClient"]);
    for (const r of rows) {
      expect(r.clientId).toBe(clientId);
      expect(r.ip).toBe("203.0.113.7");
      expect(r.createdAt).toBeInstanceOf(Date);
    }
    // The temporary password itself is never written to the log.
    expect(JSON.stringify(rows)).not.toContain(reset.temporaryPassword);
  });

  it("records changes staff make inside an open client file, and closing it", async () => {
    const { api } = await caller(`${staffCookie}; rt_office_client=${clientId}`);
    await api.office.setClient({ clientId: null });
    const close = (await entries()).find((r) => r.detail === "closed the open file");
    expect(close?.clientId).toBe(clientId);
  });

  it("skips failed attempts and clients' own actions", async () => {
    const before = (await entries()).length;
    const { api } = await caller(staffCookie);
    await expect(api.office.setClient({ clientId: 999_999_999 })).rejects.toThrow();
    expect((await entries()).length).toBe(before);
    const client = await caller(clientCookie);
    await client.api.auth.setUsername({ username: `aclient${stamp}x` });
    const byClient = await db.select().from(schema.staffAuditLog).where(eq(schema.staffAuditLog.staffId, clientId));
    expect(byClient).toHaveLength(0);
  });

  it("records staff downloads", async () => {
    const { default: app } = await import("../../api/boot");
    const res = await app.request("/api/bundles/fcba.zip", { headers: { cookie: `${staffCookie}; rt_office_client=${clientId}`, host: "localhost" } });
    expect(res.status).toBe(200);
    await res.arrayBuffer();
    const dl = (await entries()).filter((r) => r.action === "file.download");
    expect(dl).toHaveLength(1);
    expect(dl[0].clientId).toBe(clientId);
    expect(dl[0].detail).toBe("/api/bundles/fcba.zip");
  });

  it("shows the log to staff only, with names and labels", async () => {
    const { api } = await caller(staffCookie);
    const log = await api.office.auditLog({ clientId });
    expect(log.some((e) => e.label === "Reset a password" && e.staffName === "Audit Staff" && e.clientName === "Audit Client")).toBe(true);
    const client = await caller(clientCookie);
    await expect(client.api.office.auditLog({})).rejects.toThrow();
  });
});
