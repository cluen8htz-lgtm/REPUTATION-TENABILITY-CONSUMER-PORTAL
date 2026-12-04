/**
 * End-to-end check of the RT recording line against a real MySQL/MariaDB database,
 * with Twilio played by signed fake webhooks and a fake REST client.
 * Runs only when RT_INTEGRATION_DB=1 (needs DATABASE_URL with the recorder tables and user id RT_TEST_USER).
 *   RT_INTEGRATION_DB=1 RT_TEST_USER=46 npx vitest run --config vitest.integration.config.ts
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { Hono } from "hono";

const run = process.env.RT_INTEGRATION_DB === "1";
const USER = Number(process.env.RT_TEST_USER ?? "0");
const TOKEN = "test-auth-token";
const SITE = "https://rt.test";
const FROM = "+13055550199";

describe.skipIf(!run)("RT recording line (integration)", () => {
  let app: Hono;
  let sign: (url: string, p: Record<string, string>) => string;
  let recorder: typeof import("../../api/voice/recorder");
  let bearer = "";
  const calls: string[] = [];
  let transcriptText: string | null = null;

  beforeAll(async () => {
    Object.assign(process.env, {
      TWILIO_ACCOUNT_SID: "ACtest", TWILIO_AUTH_TOKEN: TOKEN, TWILIO_RECORDING_NUMBER: "+13055550100",
      TWILIO_INTELLIGENCE_SERVICE_SID: "GAtest", PUBLIC_URL: SITE,
    });
    const { Hono } = await import("hono");
    const { registerVoiceRoutes } = await import("../../api/voice-route");
    sign = (await import("../../api/voice/twilio")).twilioSignature.bind(null, TOKEN);
    recorder = await import("../../api/voice/recorder");
    recorder.setTwilioClientForTests({
      startRecording: async (callSid, cb) => { calls.push(`start ${callSid} ${cb}`); return "RE1"; },
      downloadMp3: async () => { calls.push("download"); return new TextEncoder().encode("ID3-fake-mp3-bytes-0123456789"); },
      deleteRecording: async (sid) => { calls.push(`deleteRecording ${sid}`); },
      transcriptsEnabled: true,
      createTranscript: async () => { calls.push("createTranscript"); return "GT1"; },
      fetchTranscript: async () => transcriptText,
      deleteTranscript: async (sid) => { calls.push(`deleteTranscript ${sid}`); },
    });
    const { getDb } = await import("../../api/queries/connection");
    const { users, callRecordings, recorderPhones } = await import("@db/schema");
    const { eq } = await import("drizzle-orm");
    await getDb().delete(callRecordings).where(eq(callRecordings.callSid, "CAint1"));
    await getDb().delete(recorderPhones).where(eq(recorderPhones.phone, FROM));
    const [u] = await getDb().select().from(users).where(eq(users.id, USER));
    const { signSessionToken } = await import("../../api/kimi/session");
    bearer = await signSessionToken({ unionId: u.unionId, clientId: "test" });
    app = new Hono();
    registerVoiceRoutes(app);
  });

  afterAll(async () => {
    if (!run) return;
    const { getDb } = await import("../../api/queries/connection");
    const { recorderPhones } = await import("@db/schema");
    const { eq } = await import("drizzle-orm");
    await getDb().delete(recorderPhones).where(eq(recorderPhones.phone, FROM));
  });

  const hook = (step: string, params: Record<string, string>, badSig = false) => {
    const url = `${SITE}/api/voice/${step}`;
    return app.request(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": badSig ? "nope" : sign(url, params) },
      body: new URLSearchParams(params).toString(),
    });
  };

  it("runs a full recorded call", async () => {
    // Forged webhook → refused.
    expect((await hook("incoming", { CallSid: "CAint1", From: FROM }, true)).status).toBe(403);
    // Unregistered caller → told to register, no session.
    expect(await (await hook("incoming", { CallSid: "CAint1", From: FROM })).text()).toContain("not set up for R T call recording");

    await recorder.addPhone(USER, "(305) 555-0199");
    const wait = await (await hook("incoming", { CallSid: "CAint1", From: FROM })).text();
    expect(wait).toContain("press 1 to start recording");
    expect(wait).toContain(`${SITE}/api/voice/begin`);

    // Wrong key keeps waiting; 1 starts recording, then everyone hears the announcement.
    expect(await (await hook("begin", { CallSid: "CAint1", Digits: "2" })).text()).toContain("<Gather");
    const begin = await (await hook("begin", { CallSid: "CAint1", Digits: "1" })).text();
    expect(begin).toContain("This call is being recorded");
    expect(calls).toContain(`start CAint1 ${SITE}/api/voice/recording`);
    expect(await (await hook("hold", { CallSid: "CAint1" })).text()).toContain("<Pause");

    // Twilio says the recording is done → stored privately, transcript started.
    expect((await hook("recording", { CallSid: "CAint1", RecordingSid: "RE1", RecordingStatus: "completed", RecordingDuration: "42" })).status).toBe(204);
    let state = await recorder.recorderState(USER);
    for (let i = 0; i < 50 && state.recordings.find((r) => r.fromNumber === FROM)?.status !== "ready"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      state = await recorder.recorderState(USER);
    }
    const rec = state.recordings.find((r) => r.fromNumber === FROM)!;
    expect(rec).toMatchObject({ status: "ready", durationSec: 42, announced: true, transcriptStatus: "pending", hasAudio: true });
    expect(calls).not.toContain("deleteRecording RE1"); // kept until the transcript is done

    // Owner can play it (with seeking); someone without a session can't.
    const audio = await app.request(`/api/recordings/${rec.id}/audio`, { headers: { Authorization: `Bearer ${bearer}`, Range: "bytes=0-2" } });
    expect(audio.status).toBe(206);
    expect(await audio.text()).toBe("ID3");
    expect((await app.request(`/api/recordings/${rec.id}/audio`)).status).toBe(401);

    // Transcript finishes → saved, and Twilio's copies are deleted.
    transcriptText = "This call is being recorded.\nHello, this is the collector.";
    const { getDb } = await import("../../api/queries/connection");
    const { callRecordings } = await import("@db/schema");
    const { eq } = await import("drizzle-orm");
    await getDb().update(callRecordings).set({ transcriptCheckedAt: new Date(Date.now() - 120_000) }).where(eq(callRecordings.id, rec.id));
    state = await recorder.recorderState(USER);
    expect(state.recordings.find((r) => r.id === rec.id)).toMatchObject({ transcriptStatus: "ready", transcript: transcriptText });
    expect(calls).toEqual(expect.arrayContaining(["deleteRecording RE1", "deleteTranscript GT1"]));

    // Delete removes it for good.
    const del = await app.request(`/api/mobile/recordings/${rec.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${bearer}` } });
    expect(del.status).toBe(200);
    expect((await recorder.recorderState(USER)).recordings.find((r) => r.id === rec.id)).toBeUndefined();
  });
});
