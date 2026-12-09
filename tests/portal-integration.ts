/**
 * End-to-end integration check against a real MySQL database.
 *   DATABASE_URL=… npm run test:integration
 * Uses an in-memory blob driver and AI_DISABLED, so it needs no external services.
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
process.env.AI_DISABLED = "true";
const { appRouter } = await import("../api/router");
const { getDb } = await import("../api/queries/connection");
const { MemoryDriver, setBlobDriver } = await import("../api/lib/blob");
const schema = await import("../db/schema");
const { CUEVAS_AUGUST, samplePdf } = await import("./unit/fixtures");

const memory = new MemoryDriver();
setBlobDriver(memory);
const db = getDb();
const stamp = Date.now();
const created: number[] = [];

async function makeUser(role: "user" | "admin") {
  const unionId = `it:${role}:${stamp}:${created.length}`;
  await db.insert(schema.users).values({ unionId, name: `IT ${role}`, email: `${role}-${stamp}-${created.length}@example.test`, role });
  const user = (await db.select().from(schema.users).where(eq(schema.users.unionId, unionId)))[0];
  created.push(user.id);
  return user;
}
const caller = (user: Awaited<ReturnType<typeof makeUser>>) =>
  appRouter.createCaller({ req: new Request("http://localhost/api/trpc"), resHeaders: new Headers(), user });

let passed = false;
try {
  const client = await makeUser("user");
  const other = await makeUser("user");
  const admin = await makeUser("admin");
  const c = caller(client);

  await c.portal.saveIntake({ state: "FL", county: "Broward", serviceInterest: "Credit-card billing error", contactPreference: "Email", intakeCompleted: true });
  const kase = await c.portal.createCase({ title: "IT case", plaintiff: "Plaintiff LLC", defendant: "IT user", state: "FL", county: "Broward", caseType: "Debt collection" });
  await assert.rejects(caller(other).portal.createCall({ caseId: kase.id, collectorName: "Collector", calledAt: "2026-01-01 10:00", direction: "incoming", summary: "call", consentAcknowledged: true }), /not found/i);
  const doc = await c.portal.uploadDocument({ name: "summons.pdf", contentBase64: Buffer.from(await samplePdf()).toString("base64"), contentType: "application/pdf", category: "court", caseId: kase.id });
  assert.ok(memory.files.has(doc.key));
  await assert.rejects(c.portal.adminOverview(), /permission/i);
  await caller(admin).portal.adminReviewDocument({ id: doc.id, staffSummary: "Reviewed in integration test." });

  // FCBA: upload → (AI disabled) analyze reports failure → manual facts → engine → letter
  const up = await c.fcba.uploadStatement({ name: "aug.pdf", contentBase64: Buffer.from(await samplePdf()).toString("base64"), contentType: "application/pdf", category: "statements", isFirstStatement: true });
  assert.equal(up.exhibitLabel, "Exhibit A");
  const analysis = await c.fcba.analyzeStatement({ id: up.id });
  assert.ok("error" in analysis && analysis.error);
  const run = await c.fcba.saveFacts({ id: up.id, facts: CUEVAS_AUGUST });
  assert.ok(run.hits.length >= 7);
  assert.equal(run.located["FCBA-001"], 1);
  const dispute = await c.fcba.createDispute({ creditorName: "Card Bank", accountLast4: "6109", noticeType: "billing_error", creditorReceivedDate: "2025-12-01" });
  const letter = await c.fcba.generateDisputeLetter({ disputeId: dispute.id, useAi: true });
  assert.equal(letter.source, "template");
  assert.match(letter.letter, /2025-12-31/);
  await assert.rejects(caller(other).fcba.statement({ id: up.id }), /not found/i);

  // Repossession
  const repo = await c.repo.openCase({ creditorName: "Lender", vehicle: "2022 Sedan", state: "FL" });
  const screen = await c.repo.saveFacts({ caseId: repo.id, facts: { ...(await import("../contracts/repo-engine")).EMPTY_REPO_FACTS, noticeOfSaleReceived: "no" } });
  assert.deepEqual(screen.hits.map((h) => h.ruleId), ["REPO-003"]);
  const draft = await c.repo.generateDraft({ caseId: repo.id, draftType: "document_demand", useAi: false });
  assert.match(draft.body, /Retail installment contract|retail installment contract/i);

  // Sign-up with a username; sign in by username and by email; Google account linking
  const anon = () => appRouter.createCaller({ req: new Request("http://localhost/api/trpc", { headers: { "x-forwarded-for": `10.0.0.${created.length}` } }), resHeaders: new Headers() });
  const uname = `it_user_${stamp % 100000}`;
  const signupEmail = `signup-${stamp}@example.test`;
  const reg = await anon().auth.register({ name: "Sign Up", username: uname, email: signupEmail, password: "Sign-Up-Pass-9" }).catch((e) => e);
  if (reg instanceof Error) {
    assert.match(reg.message, /invitation/i); // registration closed in this environment
  } else {
    const signed = (await db.select().from(schema.users).where(eq(schema.users.username, uname)))[0];
    created.push(signed.id);
    await assert.rejects(anon().auth.register({ name: "Dup", username: uname, email: `x${signupEmail}`, password: "Sign-Up-Pass-9" }), /username is taken/i);
    assert.deepEqual(await anon().auth.login({ identifier: uname.toUpperCase(), password: "Sign-Up-Pass-9" }), { ok: true, twoFactor: false });
    assert.deepEqual(await anon().auth.login({ identifier: signupEmail, password: "Sign-Up-Pass-9" }), { ok: true, twoFactor: false });
    await assert.rejects(anon().auth.login({ identifier: uname, password: "wrong-Pass-99" }), /incorrect/i);
    const { resolveGoogleUser } = await import("../api/auth/google");
    assert.equal(await resolveGoogleUser({ sub: `g${stamp}`, email: signupEmail, name: "Sign Up", picture: null }), `local:${signupEmail}`);
  }
  assert.equal((await anon().auth.usernameAvailable({ username: "a" })).valid, false);

  // Mobile scanner API: sign in, upload a scanned PDF, list exhibits, isolation
  const { default: httpApp } = await import("../api/boot");
  const { hashPassword } = await import("../api/lib/password");
  const mobileEmail = `mobile-${stamp}@example.test`;
  await db.insert(schema.users).values({ unionId: `local:${mobileEmail}`, name: "Mobile Client", username: `mob_${stamp % 100000}`, email: mobileEmail, passwordHash: await hashPassword("Mobile-Pass-77") });
  const mobileUser = (await db.select().from(schema.users).where(eq(schema.users.email, mobileEmail)))[0];
  created.push(mobileUser.id);
  const bad = await httpApp.request("/api/mobile/login", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.9" }, body: JSON.stringify({ identifier: mobileEmail, password: "nope-nope-1" }) });
  assert.equal(bad.status, 401);
  const loginRes = await httpApp.request("/api/mobile/login", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.9" }, body: JSON.stringify({ identifier: `mob_${stamp % 100000}`, password: "Mobile-Pass-77" }) });
  assert.equal(loginRes.status, 200);
  const { token } = (await loginRes.json()) as { token: string };
  const auth = { authorization: `Bearer ${token}` };
  assert.equal((await httpApp.request("/api/mobile/fcba/exhibits")).status, 401);
  const form = new FormData();
  form.set("file", new File([await samplePdf()], "Scan-Aug.pdf", { type: "application/pdf" }));
  form.set("category", "statements");
  form.set("cycle", "07/15/25-08/05/25");
  form.set("isFirstStatement", "true");
  const mobileUp = await httpApp.request("/api/mobile/fcba/exhibits", { method: "POST", headers: auth, body: form });
  assert.equal(mobileUp.status, 201);
  const filed = (await mobileUp.json()) as { exhibitLabel: string; message: string };
  assert.equal(filed.exhibitLabel, "Exhibit A");
  const form2 = new FormData();
  form2.set("file", new File([await samplePdf()], "Scan-Sep.pdf", { type: "application/pdf" }));
  form2.set("category", "statements");
  assert.equal(((await (await httpApp.request("/api/mobile/fcba/exhibits", { method: "POST", headers: auth, body: form2 })).json()) as { exhibitLabel: string }).exhibitLabel, "Exhibit B");
  const list = (await (await httpApp.request("/api/mobile/fcba/exhibits", { headers: auth })).json()) as { exhibits: Array<{ exhibitLabel: string; folder: string }> };
  assert.deepEqual(list.exhibits.map((e) => e.exhibitLabel), ["Exhibit B", "Exhibit A"]);
  const otherLogin = await caller(other).fcba.listStatements();
  assert.equal(otherLogin.length, 0);
  const webView = await appRouter.createCaller({ req: new Request("http://localhost"), resHeaders: new Headers(), user: mobileUser }).fcba.listStatements();
  assert.equal(webView.length, 2); // same exhibits appear in the website's billing-error page

  // Call log from the app: create, edit name/number/time, isolation, delete; same rows as the website.
  const json = { ...auth, "content-type": "application/json" };
  assert.equal((await httpApp.request("/api/mobile/calls", { method: "POST", headers: json, body: JSON.stringify({ collectorName: "Acme Recovery", calledAt: "2026-11-02T09:15", direction: "incoming", summary: "Demanded payment" }) })).status, 400); // consent required
  const made = await httpApp.request("/api/mobile/calls", { method: "POST", headers: json, body: JSON.stringify({ collectorName: "Acme Recovery", phoneNumber: "800-555-0100", calledAt: "2026-11-02T09:15", direction: "incoming", summary: "Demanded payment, threatened to sue", consentAcknowledged: true }) });
  assert.equal(made.status, 201);
  const callId = ((await made.json()) as { call: { id: number } }).call.id;
  const edited = await httpApp.request(`/api/mobile/calls/${callId}`, { method: "PATCH", headers: json, body: JSON.stringify({ collectorName: "Acme Recovery LLC", phoneNumber: "", calledAt: "2026-11-02T10:40" }) });
  assert.equal(edited.status, 200);
  const editedCall = ((await edited.json()) as { call: { collectorName: string; phoneNumber: string | null; calledAt: string } }).call;
  assert.deepEqual([editedCall.collectorName, editedCall.phoneNumber, editedCall.calledAt], ["Acme Recovery LLC", null, "2026-11-02T10:40"]);
  const webCalls = await appRouter.createCaller({ req: new Request("http://localhost"), resHeaders: new Headers(), user: mobileUser }).portal.listCalls();
  assert.equal(webCalls[0].collectorName, "Acme Recovery LLC");
  assert.equal((await caller(other).portal.listCalls()).length, 0);
  assert.equal((await httpApp.request("/api/mobile/calls", { headers: auth }).then((r) => r.json()) as { calls: unknown[] }).calls.length, 1);
  assert.equal((await httpApp.request(`/api/mobile/calls/${callId}`, { method: "DELETE", headers: auth })).status, 200);
  assert.equal((await httpApp.request(`/api/mobile/calls/${callId}`, { method: "DELETE", headers: auth })).status, 404);

  // Website call log: edit + delete, owner only.
  const webCaller = appRouter.createCaller({ req: new Request("http://localhost"), resHeaders: new Headers(), user: mobileUser });
  const { id: webCallId } = await webCaller.portal.createCall({ collectorName: "Beta Collections", calledAt: "2026-11-05T14:00", direction: "outgoing", summary: "Asked for written validation", consentAcknowledged: true });
  await assert.rejects(caller(other).portal.updateCall({ id: webCallId, collectorName: "Hijack", calledAt: "2026-11-05T14:00", direction: "incoming", summary: "nope nope" }), /not found/i);
  await assert.rejects(caller(other).portal.deleteCall({ id: webCallId }), /not found/i);
  await webCaller.portal.updateCall({ id: webCallId, collectorName: "Beta Collections Inc", phoneNumber: "", calledAt: "2026-11-05T15:30", direction: "incoming", summary: "Asked for written validation again" });
  const editedWeb = (await webCaller.portal.listCalls()).find((c) => c.id === webCallId)!;
  assert.deepEqual([editedWeb.collectorName, editedWeb.phoneNumber, editedWeb.calledAt, editedWeb.direction], ["Beta Collections Inc", null, "2026-11-05T15:30", "incoming"]);
  await webCaller.portal.deleteCall({ id: webCallId });
  assert.equal((await webCaller.portal.listCalls()).some((c) => c.id === webCallId), false);

  // Google sign-in handed back to the app: one-time code + verifier → bearer token.
  const { challengeFor, issueAppCode } = await import("../api/auth/app-handoff");
  const appVerifier = "v".repeat(20) + String(stamp).padEnd(43, "0");
  const appCode = await issueAppCode(mobileUser.unionId, challengeFor(appVerifier));
  const exchange = (body: unknown) => httpApp.request("/api/mobile/google/exchange", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.10" }, body: JSON.stringify(body) });
  assert.equal((await exchange({ code: appCode, verifier: "w".repeat(43) })).status, 401);
  const exchanged = await exchange({ code: appCode, verifier: appVerifier });
  assert.equal(exchanged.status, 200);
  const googleToken = ((await exchanged.json()) as { token: string }).token;
  assert.equal((await httpApp.request("/api/mobile/me", { headers: { authorization: `Bearer ${googleToken}` } })).status, 200);
  assert.equal((await exchange({ code: appCode, verifier: appVerifier })).status, 401); // single use
  assert.equal((await httpApp.request("/api/oauth/google/start?app_challenge=bad")).status, 400);

  // Two-factor sign-in: set up, password alone no longer signs in, code finishes it (web + app),
  // codes can't be replayed, recovery codes work once, secrets never reach the browser.
  const { codeForStep, stepAt } = await import("../api/lib/totp");
  const fresh = async () => (await db.select().from(schema.users).where(eq(schema.users.id, mobileUser.id)))[0];
  const tfHeaders = { "x-forwarded-for": "10.7.7.7" };
  const tf = async () => appRouter.createCaller({ req: new Request("http://localhost/api/trpc", { headers: tfHeaders }), resHeaders: new Headers(), user: await fresh() });
  const { secret } = await (await tf()).auth.twoFactorSetup();
  const nowStep = stepAt(Date.now());
  await assert.rejects((await tf()).auth.twoFactorEnable({ code: "000000" === codeForStep(secret, nowStep) ? "111111" : "000000" }), /doesn't match/i);
  const { recoveryCodes } = await (await tf()).auth.twoFactorEnable({ code: codeForStep(secret, nowStep) });
  assert.equal(recoveryCodes.length, 10);
  const meTf = await (await tf()).auth.me();
  assert.equal(meTf?.twoFactor, true);
  assert.ok(meTf && !("totpSecret" in meTf) && !("totpRecoveryCodes" in meTf));
  // Website: password → challenge cookie only, no session cookie.
  const loginHeaders = new Headers();
  const webLogin = await appRouter.createCaller({ req: new Request("http://localhost/api/trpc", { headers: tfHeaders }), resHeaders: loginHeaders }).auth.login({ identifier: `mob_${stamp % 100000}`, password: "Mobile-Pass-77" });
  assert.deepEqual(webLogin, { ok: true, twoFactor: true });
  const loginCookies = loginHeaders.getSetCookie().join("\n");
  assert.match(loginCookies, /rt_2fa=/);
  assert.doesNotMatch(loginCookies, /rt_sid=/);
  const challenge = /rt_2fa=([^;]+)/.exec(loginCookies)![1];
  const verifyWith = (code: string, resHeaders = new Headers(), cookieValue = challenge) =>
    appRouter.createCaller({ req: new Request("http://localhost/api/trpc", { headers: { ...tfHeaders, cookie: `rt_2fa=${cookieValue}` } }), resHeaders }).auth.verifyTwoFactor({ code });
  await assert.rejects(verifyWith(codeForStep(secret, nowStep)), /incorrect or has already been used/i); // replay of the enabling code
  await assert.rejects(verifyWith(codeForStep(secret, nowStep + 1), new Headers(), "forged"), /timed out/i);
  const verifiedHeaders = new Headers();
  const verified = await verifyWith(codeForStep(secret, nowStep + 1), verifiedHeaders);
  assert.equal(verified.via, "app");
  assert.match(verifiedHeaders.getSetCookie().join("\n"), /rt_sid=/);
  // App: password → 401 with a challenge; recovery code → token; same recovery code again → refused.
  const mobileTf = (path: string, body: unknown) => httpApp.request(path, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.7.7.8" }, body: JSON.stringify(body) });
  const appLogin = await mobileTf("/api/mobile/login", { identifier: mobileEmail, password: "Mobile-Pass-77" });
  assert.equal(appLogin.status, 401);
  const appLoginBody = (await appLogin.json()) as { twoFactorRequired?: boolean; challenge?: string; token?: string };
  assert.equal(appLoginBody.twoFactorRequired, true);
  assert.equal(appLoginBody.token, undefined);
  const appDone = await mobileTf("/api/mobile/login/2fa", { challenge: appLoginBody.challenge, code: recoveryCodes[0] });
  assert.equal(appDone.status, 200);
  assert.ok(((await appDone.json()) as { token?: string }).token);
  assert.equal((await mobileTf("/api/mobile/login/2fa", { challenge: appLoginBody.challenge, code: recoveryCodes[0] })).status, 401);
  // Staff reset turns it off.
  await caller(admin).auth.resetClientTwoFactor({ userId: mobileUser.id });
  assert.equal((await fresh()).totpSecret, null);
  assert.deepEqual(await appRouter.createCaller({ req: new Request("http://localhost/api/trpc", { headers: tfHeaders }), resHeaders: new Headers() }).auth.login({ identifier: mobileEmail, password: "Mobile-Pass-77" }), { ok: true, twoFactor: false });

  passed = true;
  console.log(JSON.stringify({ status: "passed", checks: ["intake", "case + cross-account rejection", "private upload", "admin boundary", "FCBA engine + annotation + template letter", "repo screening + draft", "username sign-up + sign-in, Google account linking", "mobile API: login, scan upload as Exhibit A/B, website sees them, isolation", "app Google handoff exchange", "app call log CRUD + isolation", "web call log edit/delete + isolation", "two-factor: setup, web + app code step, replay, recovery code, staff reset"] }, null, 2));
} catch (error) {
  console.error("Integration test failed:", error);
} finally {
  if (created.length) {
    for (const table of [schema.fcbaViolations, schema.fcbaStatements, schema.fcbaDisputes, schema.fcbaEvents, schema.repoViolations, schema.repoDrafts, schema.repoEvents, schema.repoDocuments, schema.repoCases, schema.documents, schema.callLogs, schema.courtCases, schema.clientProfiles]) {
      await db.delete(table).where(inArray(table.userId, created)).catch(() => undefined);
    }
    await db.delete(schema.users).where(inArray(schema.users.id, created)).catch(() => undefined);
  }
  process.exit(passed ? 0 : 1);
}
