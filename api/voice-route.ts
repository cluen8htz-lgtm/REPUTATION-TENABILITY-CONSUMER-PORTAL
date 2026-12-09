/**
 * voice-route.ts — RT Call Recorder HTTP routes.
 *
 * Twilio webhooks (signature-checked; configure the recording number's Voice URL as
 *   POST https://<site>/api/voice/incoming):
 *   POST /api/voice/incoming     caller ID must be a registered number → wait for merge
 *   POST /api/voice/wait?n=      keep waiting (up to 10 minutes) for "press 1"
 *   POST /api/voice/begin        1 pressed → start recording, then announce to everyone
 *   POST /api/voice/hold         keep the line open while recording
 *   POST /api/voice/recording    Twilio recording status callback → store privately
 *
 * Owner routes (session cookie or app Bearer token):
 *   GET    /api/recordings/:id/audio          MP3 (Range supported, for seeking)
 *   GET    /api/mobile/recorder               {enabled, lineNumber, transcripts, phones, recordings}
 *   POST   /api/mobile/recorder/phones        {phone, consentAcknowledged: true}
 *   DELETE /api/mobile/recorder/phones/:id
 *   PATCH  /api/mobile/recordings/:id         {title?, callLogId?}
 *   DELETE /api/mobile/recordings/:id
 */
import type { Context, Env, Hono } from "hono";
import { z } from "zod";
import type { User } from "@db/schema";
import { authenticateRequest } from "./kimi/auth";
import { env, recorderEnabled } from "./lib/env";
import { log } from "./lib/logger";
import { MAX_WAITS, twiml, validSignature } from "./voice/twilio";
import {
  RecorderError, addPhone, deleteRecording, markRecording, markStatus, ownerOfNumber, recorderState,
  recordingAudio, removePhone, sessionByCall, startSession, storeRecording, twilio, updateRecording,
} from "./voice/recorder";

/** The public URL Twilio called (what it signed). */
function publicUrl(c: Context): string {
  const req = new URL(c.req.url);
  const base = env.publicUrl
    ? new URL(env.publicUrl).origin
    : `${c.req.header("x-forwarded-proto")?.split(",")[0] ?? "https"}://${c.req.header("x-forwarded-host")?.split(",")[0] ?? req.host}`;
  return `${base}${req.pathname}${req.search}`;
}

const xml = (c: Context, body: string) => c.body(body, 200, { "Content-Type": "text/xml; charset=utf-8" });

async function twilioParams(c: Context): Promise<Record<string, string> | null> {
  const body = await c.req.parseBody().catch(() => ({}));
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(body)) if (typeof v === "string") params[k] = v;
  if (!validSignature(env.twilioAuthToken, c.req.header("x-twilio-signature"), publicUrl(c), params)) return null;
  return params;
}

async function requireUser(c: Context): Promise<User | Response> {
  try { return await authenticateRequest(c.req.raw.headers); } catch { return c.json({ error: "Please sign in again." }, 401); }
}

const errorJson = (c: Context, e: unknown) => {
  if (e instanceof RecorderError) return c.json({ error: e.message }, e.status);
  log.error("recorder request failed", { error: e instanceof Error ? e.message : String(e) });
  return c.json({ error: "Something went wrong. Please try again." }, 500);
};

const PhoneBody = z.object({ phone: z.string().min(7).max(30), consentAcknowledged: z.literal(true) });
const RecordingPatch = z.object({ title: z.string().max(255).nullable().optional(), callLogId: z.number().int().positive().nullable().optional() });

export function registerVoiceRoutes<E extends Env>(app: Hono<E>) {
  // ── Twilio webhooks ──
  app.post("/api/voice/:step", async (c) => {
    if (!recorderEnabled) return xml(c, twiml.disabled());
    const p = await twilioParams(c);
    if (!p) return c.text("Forbidden", 403);
    const base = (env.publicUrl ? new URL(env.publicUrl).origin : new URL(publicUrl(c)).origin) + "/api/voice";
    const callSid = p.CallSid ?? "";
    try {
      switch (c.req.param("step")) {
        case "incoming": {
          const owner = await ownerOfNumber(p.From ?? "");
          if (!owner) return xml(c, twiml.notRegistered());
          await startSession(callSid, owner.userId, p.From ?? "");
          return xml(c, twiml.waitForMerge(`${base}/begin`, `${base}/wait?n=1`, true));
        }
        case "wait": {
          const n = Number(c.req.query("n") ?? "1");
          if (!(n < MAX_WAITS)) { await markStatus(callSid, "not_recorded"); return xml(c, twiml.gaveUp()); }
          return xml(c, twiml.waitForMerge(`${base}/begin`, `${base}/wait?n=${n + 1}`, false));
        }
        case "begin": {
          const session = await sessionByCall(callSid);
          if (!session) return xml(c, twiml.notRegistered());
          if (p.Digits !== "1") return xml(c, twiml.waitForMerge(`${base}/begin`, `${base}/wait?n=1`, false));
          if (session.status === "recording") return xml(c, twiml.hold(`${base}/hold`));
          // Start recording first, so the announcement below is part of the recording as proof of notice.
          const recordingSid = await twilio().startRecording(callSid, `${base}/recording`);
          await markRecording(callSid, recordingSid);
          return xml(c, twiml.announceAndHold(`${base}/hold`));
        }
        case "hold":
          return xml(c, twiml.hold(`${base}/hold`));
        case "recording": {
          if (p.RecordingStatus === "completed" && p.RecordingSid) {
            // Answer Twilio right away; the copy runs in the background.
            void storeRecording(callSid, p.RecordingSid, Number(p.RecordingDuration ?? 0) || 0)
              .catch((e) => log.error("storing call recording failed", { error: e instanceof Error ? e.message : String(e) }));
          } else if (p.RecordingStatus === "absent") {
            await markStatus(callSid, "failed");
          }
          return c.body(null, 204);
        }
      }
    } catch (e) {
      log.error("voice webhook failed", { step: c.req.param("step"), error: e instanceof Error ? e.message : String(e) });
      return xml(c, twiml.failed());
    }
    return c.text("Not Found", 404);
  });

  // ── Owner: audio ──
  app.get("/api/recordings/:id/audio", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    try {
      const { bytes, recording } = await recordingAudio(user.id, Number(c.req.param("id")), user.role === "admin");
      const total = bytes.byteLength;
      const headers: Record<string, string> = {
        "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "private, no-store",
        "Content-Disposition": `${c.req.query("download") === "1" ? "attachment" : "inline"}; filename="RT-call-${recording.id}.mp3"`,
      };
      const range = c.req.header("range")?.match(/^bytes=(\d*)-(\d*)$/);
      if (range && (range[1] || range[2])) {
        let start = range[1] ? Number(range[1]) : total - Number(range[2]);
        let end = range[1] && range[2] ? Number(range[2]) : total - 1;
        start = Math.max(0, start); end = Math.min(end, total - 1);
        if (start > end) return c.body(null, 416, { "Content-Range": `bytes */${total}` });
        return c.body(bytes.slice(start, end + 1) as unknown as ArrayBuffer, 206, { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) });
      }
      return c.body(bytes as unknown as ArrayBuffer, 200, { ...headers, "Content-Length": String(total) });
    } catch (e) {
      if (e instanceof RecorderError) return c.json({ error: e.message }, 404);
      return errorJson(c, e);
    }
  });

  // ── App (Bearer token) ──
  app.get("/api/mobile/recorder", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    try { return c.json(await recorderState(user.id)); } catch (e) { return errorJson(c, e); }
  });
  app.post("/api/mobile/recorder/phones", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = PhoneBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Enter your number and confirm you'll tell everyone the call is recorded." }, 400);
    try { await addPhone(user.id, parsed.data.phone); return c.json(await recorderState(user.id), 201); } catch (e) { return errorJson(c, e); }
  });
  app.delete("/api/mobile/recorder/phones/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    try { await removePhone(user.id, Number(c.req.param("id"))); return c.json(await recorderState(user.id)); } catch (e) { return errorJson(c, e); }
  });
  app.patch("/api/mobile/recordings/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = RecordingPatch.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Nothing to update." }, 400);
    try { return c.json({ recording: await updateRecording(user.id, Number(c.req.param("id")), parsed.data) }); } catch (e) { return errorJson(c, e); }
  });
  app.delete("/api/mobile/recordings/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    try { await deleteRecording(user.id, Number(c.req.param("id"))); return c.json({ ok: true }); } catch (e) { return errorJson(c, e); }
  });
}
