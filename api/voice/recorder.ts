/**
 * recorder.ts — RT Call Recorder data layer, shared by the website (tRPC),
 * the app (/api/mobile/recorder) and the Twilio webhooks.
 *
 * Privacy: audio is copied into our private storage and then deleted from Twilio
 * (after the transcript, if any, is finished). Only the owner (or staff) can play it.
 */
import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { callLogs, callRecordings, recorderPhones } from "@db/schema";
import type { CallRecording } from "@db/schema";
import { getDb } from "../queries/connection";
import { blob, makeKey } from "../lib/blob";
import { env, recorderEnabled } from "../lib/env";
import { log } from "../lib/logger";
import { createTwilioClient, toE164, transcriptsConfigured, type TwilioClient } from "./twilio";

/** A refusal to show the person. `status` 404 means the record isn't theirs or doesn't exist. */
export class RecorderError extends Error {
  readonly status: 400 | 404;
  constructor(message: string, status: 400 | 404 = 400) { super(message); this.status = status; }
}

let clientOverride: TwilioClient | null = null;
/** Tests inject a fake Twilio client here. */
export function setTwilioClientForTests(client: TwilioClient | null) { clientOverride = client; }
export function twilio(): TwilioClient {
  return clientOverride ?? createTwilioClient({
    accountSid: env.twilioAccountSid, authToken: env.twilioAuthToken, intelligenceServiceSid: env.twilioIntelligenceServiceSid || undefined,
  });
}

/** What the app and website show, without internal storage fields. */
export function publicRecording(r: CallRecording) {
  const stale = r.status === "waiting" && Date.now() - new Date(r.createdAt).getTime() > 60 * 60 * 1000;
  return {
    id: r.id, callLogId: r.callLogId, fromNumber: r.fromNumber, title: r.title,
    status: stale ? "not_recorded" : r.status,
    durationSec: r.durationSec, announced: Boolean(r.announcedAt),
    transcriptStatus: r.transcriptStatus, transcript: r.transcript,
    createdAt: r.createdAt, hasAudio: Boolean(r.fileKey),
  };
}

export async function recorderState(userId: number) {
  await refreshTranscripts(userId).catch((e) => log.warn("transcript refresh failed", { error: String(e) }));
  const db = getDb();
  const [phones, recordings] = await Promise.all([
    db.select({ id: recorderPhones.id, phone: recorderPhones.phone }).from(recorderPhones).where(eq(recorderPhones.userId, userId)),
    db.select().from(callRecordings).where(eq(callRecordings.userId, userId)).orderBy(desc(callRecordings.createdAt)).limit(200),
  ]);
  return {
    enabled: recorderEnabled,
    lineNumber: recorderEnabled ? env.twilioRecordingNumber : null,
    transcripts: transcriptsConfigured(env.twilioIntelligenceServiceSid),
    phones,
    recordings: recordings.filter((r) => r.status !== "not_recorded").map(publicRecording),
  };
}

export async function addPhone(userId: number, raw: string) {
  const phone = toE164(raw);
  if (!phone) throw new RecorderError("Enter your mobile number with area code, for example (305) 555-0123.");
  const db = getDb();
  const [existing] = await db.select().from(recorderPhones).where(eq(recorderPhones.phone, phone));
  if (existing && existing.userId !== userId) throw new RecorderError("That number is already set up on another account.");
  if (!existing) {
    const count = (await db.select({ id: recorderPhones.id }).from(recorderPhones).where(eq(recorderPhones.userId, userId))).length;
    if (count >= 3) throw new RecorderError("You can register up to 3 phone numbers.");
    await db.insert(recorderPhones).values({ userId, phone });
  }
  return { phone };
}

export async function removePhone(userId: number, id: number) {
  await getDb().delete(recorderPhones).where(and(eq(recorderPhones.id, id), eq(recorderPhones.userId, userId)));
}

async function ownRecording(userId: number, id: number, staff = false) {
  const [r] = await getDb().select().from(callRecordings)
    .where(staff ? eq(callRecordings.id, id) : and(eq(callRecordings.id, id), eq(callRecordings.userId, userId)));
  if (!r) throw new RecorderError("Recording not found.", 404);
  return r;
}

export async function updateRecording(userId: number, id: number, patch: { title?: string | null; callLogId?: number | null }) {
  await ownRecording(userId, id);
  if (patch.callLogId) {
    const [call] = await getDb().select({ id: callLogs.id }).from(callLogs).where(and(eq(callLogs.id, patch.callLogId), eq(callLogs.userId, userId)));
    if (!call) throw new RecorderError("That call log entry was not found.", 404);
  }
  const set: Partial<CallRecording> = {};
  if (patch.title !== undefined) set.title = patch.title?.trim().slice(0, 255) || null;
  if (patch.callLogId !== undefined) set.callLogId = patch.callLogId;
  if (Object.keys(set).length) await getDb().update(callRecordings).set(set).where(eq(callRecordings.id, id));
  return publicRecording(await ownRecording(userId, id));
}

export async function deleteRecording(userId: number, id: number) {
  const r = await ownRecording(userId, id);
  if (r.fileKey) await blob().remove(r.fileKey).catch(() => undefined);
  if (recorderEnabled) {
    if (r.recordingSid) await twilio().deleteRecording(r.recordingSid).catch(() => undefined);
    if (r.transcriptSid) await twilio().deleteTranscript(r.transcriptSid).catch(() => undefined);
  }
  await getDb().delete(callRecordings).where(eq(callRecordings.id, id));
}

export async function recordingAudio(userId: number, id: number, staff: boolean) {
  const r = await ownRecording(userId, id, staff);
  if (!r.fileKey) throw new RecorderError("This recording has no audio yet.");
  return { bytes: await blob().get(r.fileKey), recording: r };
}

// ── Twilio webhook side ─────────────────────────────────────────────────────

export async function ownerOfNumber(from: string) {
  const phone = toE164(from);
  if (!phone) return null;
  const [row] = await getDb().select().from(recorderPhones).where(eq(recorderPhones.phone, phone));
  return row ?? null;
}

export async function startSession(callSid: string, userId: number, from: string) {
  const db = getDb();
  const [existing] = await db.select().from(callRecordings).where(eq(callRecordings.callSid, callSid));
  if (existing) return existing;
  await db.insert(callRecordings).values({ callSid, userId, fromNumber: toE164(from) ?? from.slice(0, 20), title: `Call on ${new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}` });
  const [row] = await db.select().from(callRecordings).where(eq(callRecordings.callSid, callSid));
  return row;
}

export async function sessionByCall(callSid: string) {
  const [row] = await getDb().select().from(callRecordings).where(eq(callRecordings.callSid, callSid));
  return row ?? null;
}

export async function markRecording(callSid: string, recordingSid: string) {
  await getDb().update(callRecordings).set({ status: "recording", recordingSid, announcedAt: new Date() }).where(eq(callRecordings.callSid, callSid));
}

export async function markStatus(callSid: string, status: CallRecording["status"]) {
  await getDb().update(callRecordings).set({ status }).where(eq(callRecordings.callSid, callSid));
}

/** Recording finished on Twilio: copy the MP3 into private storage, start the transcript, tidy up Twilio. */
export async function storeRecording(callSid: string, recordingSid: string, durationSec: number) {
  const db = getDb();
  const row = await sessionByCall(callSid);
  if (!row) throw new Error("recording callback for unknown call");
  await db.update(callRecordings).set({ status: "processing", recordingSid, durationSec }).where(eq(callRecordings.id, row.id));
  const client = twilio();
  try {
    const mp3 = await client.downloadMp3(recordingSid);
    const key = makeKey(`recordings/${row.userId}`, `call-${row.id}.mp3`);
    const { size } = await blob().put(key, mp3, "audio/mpeg");
    let transcriptSid: string | null = null;
    if (client.transcriptsEnabled) {
      transcriptSid = await client.createTranscript(recordingSid).catch((e) => { log.warn("transcript request failed", { error: String(e) }); return null; });
    }
    await db.update(callRecordings).set({
      status: "ready", fileKey: key, size,
      transcriptStatus: transcriptSid ? "pending" : client.transcriptsEnabled ? "failed" : "none",
      transcriptSid,
    }).where(eq(callRecordings.id, row.id));
    // Twilio keeps its copy only while the transcript is being made.
    if (!transcriptSid) await client.deleteRecording(recordingSid).catch((e) => log.warn("twilio delete failed", { error: String(e) }));
  } catch (error) {
    await db.update(callRecordings).set({ status: "failed" }).where(eq(callRecordings.id, row.id));
    throw error;
  }
}

/** Check unfinished transcripts (at most once a minute each). Called when the owner opens their recordings. */
export async function refreshTranscripts(userId: number) {
  if (!recorderEnabled) return;
  const db = getDb();
  const due = await db.select().from(callRecordings).where(and(
    eq(callRecordings.userId, userId),
    eq(callRecordings.transcriptStatus, "pending"),
    or(isNull(callRecordings.transcriptCheckedAt), lt(callRecordings.transcriptCheckedAt, new Date(Date.now() - 60_000))),
  ));
  if (!due.length) return;
  const client = twilio();
  await Promise.all(due.map(async (r) => {
    try {
      if (!r.transcriptSid) throw new Error("no transcript id");
      const text = await client.fetchTranscript(r.transcriptSid);
      if (text === null) {
        await db.update(callRecordings).set({ transcriptCheckedAt: new Date() }).where(eq(callRecordings.id, r.id));
        return;
      }
      await db.update(callRecordings).set({ transcriptStatus: "ready", transcript: text || "(No speech was recognised.)", transcriptCheckedAt: new Date() }).where(eq(callRecordings.id, r.id));
    } catch {
      await db.update(callRecordings).set({ transcriptStatus: "failed", transcriptCheckedAt: new Date() }).where(eq(callRecordings.id, r.id));
    }
    if (r.recordingSid) await client.deleteRecording(r.recordingSid).catch(() => undefined);
    if (r.transcriptSid) await client.deleteTranscript(r.transcriptSid).catch(() => undefined);
  }));
}

