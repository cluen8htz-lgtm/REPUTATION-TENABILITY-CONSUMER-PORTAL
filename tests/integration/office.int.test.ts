/**
 * Back office: staff pick a client and client-scoped procedures run on that client's records; staff-only and
 * account procedures keep the real staff user; clients can't use the picker.
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts tests/integration/office.int.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");

describe.skipIf(!run)("back office client picker (integration)", () => {
  let db: ReturnType<typeof import("../../api/queries/connection")["getDb"]>;
  let schema: typeof import("../../db/schema");
  let eq: typeof import("drizzle-orm")["eq"];
  let appRouter: typeof import("../../api/router")["appRouter"];
  let createContext: typeof import("../../api/context")["createContext"];
  let staffCookie = "";
  let clientCookie = "";
  const stamp = Date.now();
  const staffUnion = `local:office-${stamp}@example.test`;

  const caller = async (cookie: string) => {
    const req = new Request("http://localhost/api/trpc", { headers: { cookie, host: "localhost" } });
    const ctx = await createContext({ req, resHeaders: new Headers(), info: {} as never });
    return { api: appRouter.createCaller(ctx), ctx };
  };

  beforeAll(async () => {
    ({ appRouter } = await import("../../api/router"));
    ({ createContext } = await import("../../api/context"));
    db = (await import("../../api/queries/connection")).getDb();
    schema = await import("../../db/schema");
    eq = (await import("drizzle-orm")).eq;
    const { signSessionToken } = await import("../../api/kimi/session");
    const client = await db.query.users.findFirst({ where: eq(schema.users.id, USER) });
    if (!client) throw new Error(`test user ${USER} not found`);
    await db.insert(schema.users).values({ unionId: staffUnion, name: "Office Test", username: `office${stamp}`, email: `office-${stamp}@example.test`, role: "admin" });
    staffCookie = `rt_sid=${await signSessionToken({ unionId: staffUnion, clientId: "test", name: "Office Test" } as never)}`;
    clientCookie = `rt_sid=${await signSessionToken({ unionId: client.unionId, clientId: "test", name: client.name ?? "" } as never)}`;
  });
  afterAll(async () => { await db.delete(schema.users).where(eq(schema.users.unionId, staffUnion)); });

  it("staff without a picked client act as themselves", async () => {
    const { api, ctx } = await caller(staffCookie);
    expect(ctx.staff).toBeUndefined();
    const me = await api.auth.me();
    expect(me?.role).toBe("admin");
    expect(me?.officeClient).toBeNull();
  });

  it("picking a client sets the cookie and scopes client procedures to that client", async () => {
    const { api, ctx } = await caller(staffCookie);
    await api.office.setClient({ clientId: USER });
    expect(ctx.resHeaders.get("set-cookie")).toMatch(new RegExp(`rt_office_client=${USER};`));

    const picked = await caller(`${staffCookie}; rt_office_client=${USER}`);
    expect(picked.ctx.user?.id).toBe(USER);
    expect(picked.ctx.staff?.unionId).toBe(staffUnion);
    const me = await picked.api.auth.me();
    expect(me?.role).toBe("admin"); // the signed-in person is still staff
    expect(me?.officeClient?.id).toBe(USER);
    const dash = await picked.api.portal.dashboard();
    expect(dash.profile?.userId ?? USER).toBe(USER);
    // Staff-only procedures still work while a client is picked.
    expect((await picked.api.office.clients()).some((c) => c.id === USER)).toBe(true);
  });

  it("a staff account can't be picked as a client", async () => {
    const staff = await db.query.users.findFirst({ where: eq(schema.users.unionId, staffUnion) });
    const { api } = await caller(staffCookie);
    await expect(api.office.setClient({ clientId: staff!.id })).rejects.toThrow(/not found/);
    const forged = await caller(`${staffCookie}; rt_office_client=${staff!.id}`);
    expect(forged.ctx.staff).toBeUndefined();
  });

  it("clients can't use the picker, and a forged cookie is ignored", async () => {
    const { api } = await caller(clientCookie);
    await expect(api.office.clients()).rejects.toThrow();
    await expect(api.office.setClient({ clientId: USER })).rejects.toThrow();
    const forged = await caller(`${clientCookie}; rt_office_client=1`);
    expect(forged.ctx.user?.id).toBe(USER);
    expect(forged.ctx.staff).toBeUndefined();
  });

  it("sign-out clears the picked client", async () => {
    const { api, ctx } = await caller(`${staffCookie}; rt_office_client=${USER}`);
    await api.auth.logout();
    expect(ctx.resHeaders.get("set-cookie")).toMatch(/rt_office_client=;/);
  });

  it("New client creates the client's own account and file and opens it", async () => {
    const { api, ctx } = await caller(staffCookie);
    const email = `newclient-${stamp}@example.test`;
    const r = await api.office.newClient({ fullName: "New Client Test", email, phone: "305-555-0101", state: "FL", county: "Miami-Dade" });
    expect(r.temporaryPassword.length).toBeGreaterThan(8);
    expect(ctx.resHeaders.get("set-cookie")).toMatch(new RegExp(`rt_office_client=${r.clientId};`));
    const u = await db.query.users.findFirst({ where: eq(schema.users.id, r.clientId) });
    expect(u).toMatchObject({ role: "user", email, name: "New Client Test" });
    const p = await db.query.clientProfiles.findFirst({ where: eq(schema.clientProfiles.userId, r.clientId) });
    expect(p).toMatchObject({ fullName: "New Client Test", state: "FL", county: "Miami-Dade", address: null });
    await expect(api.office.newClient({ fullName: "Again", email, state: "FL", county: "Miami-Dade" })).rejects.toThrow(/already exists/);
    // Staff can send the file to the agent with just name and service area.
    const opened = await caller(`${staffCookie}; rt_office_client=${r.clientId}`);
    expect(await opened.api.agent.submit()).toMatchObject({ unread: 0 });
    const client = await caller(clientCookie);
    await expect(client.api.office.newClient({ fullName: "Nope", email: `x-${email}`, state: "FL", county: "Miami-Dade" })).rejects.toThrow();
    await (await import("../../api/account-delete")).deleteAccountData(r.clientId);
  });

  it("Delete client erases a client account and its file, never staff", async () => {
    const { api } = await caller(staffCookie);
    const made = await api.office.newClient({ fullName: "Delete Me Test", email: `deleteme-${stamp}@example.test`, state: "FL", county: "Miami-Dade" });
    const opened = await caller(`${staffCookie}; rt_office_client=${made.clientId}`);
    await expect(opened.api.office.deleteClient({ clientId: made.clientId, confirm: "nope" as "DELETE" })).rejects.toThrow();
    const r = await opened.api.office.deleteClient({ clientId: made.clientId, confirm: "DELETE" });
    expect(r.rows).toBeGreaterThan(0);
    expect(opened.ctx.resHeaders.get("set-cookie")).toMatch(/rt_office_client=;/);
    expect(await db.query.users.findFirst({ where: eq(schema.users.id, made.clientId) })).toBeUndefined();
    expect(await db.query.clientProfiles.findFirst({ where: eq(schema.clientProfiles.userId, made.clientId) })).toBeUndefined();
    const staff = await db.query.users.findFirst({ where: eq(schema.users.role, "admin") });
    await expect(api.office.deleteClient({ clientId: staff!.id, confirm: "DELETE" })).rejects.toThrow(/not found/);
    const client = await caller(clientCookie);
    await expect(client.api.office.deleteClient({ clientId: made.clientId, confirm: "DELETE" })).rejects.toThrow();
  });
});
