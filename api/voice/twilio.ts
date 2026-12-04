/**
 * twilio.ts — small, dependency-free helpers for the RT recording line.
 *
 * - Webhook signature check (X-Twilio-Signature, HMAC-SHA1 per Twilio's spec)
 * - TwiML builders for each step of a recorded call
 * - A minimal REST client (start recording, download, delete, transcripts)
 *
 * Pure functions take everything they need as arguments so they can be unit-tested.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** What every party hears before recording begins. Recorded too, as proof of notice. */
export const CONSENT_ANNOUNCEMENT =
  "This call is being recorded. If you do not agree to be recorded, please hang up now.";

/** US-first phone normaliser → E.164 (+1XXXXXXXXXX), or null when it can't be a phone number. */
export function toE164(raw: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

/** Twilio's signature: base64(HMAC-SHA1(authToken, url + each POST param name+value, sorted by name)). */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params).sort().reduce((acc, key) => acc + key + params[key], url);
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

export function validSignature(authToken: string, signature: string | undefined, url: string, params: Record<string, string>): boolean {
  if (!authToken || !signature) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const doc = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
const say = (text: string) => `<Say voice="Polly.Joanna">${xml(text)}</Say>`;

export const twiml = {
  notRegistered: () =>
    doc(say("This phone number is not set up for R T call recording. Add your number in the Reputation Tenability app, then try again.") + "<Hangup/>"),
  disabled: () => doc(say("R T call recording is not available right now. Please try again later.") + "<Hangup/>"),
  /** Wait for the merge; the caller presses 1 once everyone is on the line. */
  waitForMerge: (beginUrl: string, waitUrl: string, firstTime: boolean) =>
    doc(
      `<Gather numDigits="1" action="${xml(beginUrl)}" method="POST" timeout="5">` +
        (firstTime ? say("R T recording line. Merge your call now. When everyone is on the line, press 1 to start recording.") : "") +
        `<Pause length="25"/>` +
        say("Press 1 to start recording.") +
      `</Gather><Redirect method="POST">${xml(waitUrl)}</Redirect>`,
    ),
  gaveUp: () => doc(say("No recording was started. Goodbye.") + "<Hangup/>"),
  /** Recording has just started: announce to everyone, then hold the line open. */
  announceAndHold: (holdUrl: string) => doc(say(CONSENT_ANNOUNCEMENT) + `<Redirect method="POST">${xml(holdUrl)}</Redirect>`),
  hold: (holdUrl: string) => doc(`<Pause length="600"/><Redirect method="POST">${xml(holdUrl)}</Redirect>`),
  failed: () => doc(say("Sorry, recording could not start. Please hang up the recording line and try again.") + "<Hangup/>"),
};

/** How many 30-second waits before giving up on a merge (10 minutes). */
export const MAX_WAITS = 20;

/**
 * intelligenceServiceSid: a Voice Intelligence service SID ("GA…"), or "auto" to find/create one named
 * rt-recorder in the account (so the owner never has to dig it out of the Console). Anything else = no transcripts.
 */
export type TwilioConfig = { accountSid: string; authToken: string; intelligenceServiceSid?: string };

export const TRANSCRIPT_SERVICE_NAME = "rt-recorder";
const SERVICE_SID = /^GA[0-9a-f]{32}$/;
export function transcriptsConfigured(sid: string | undefined): boolean {
  return sid === "auto" || SERVICE_SID.test(sid ?? "");
}
/** Resolved "auto" service per account, so it is looked up once per server start. */
const autoServices = new Map<string, Promise<string>>();
export function resetAutoServiceCacheForTests() { autoServices.clear(); }

export function createTwilioClient(cfg: TwilioConfig, fetcher: typeof fetch = fetch) {
  const auth = "Basic " + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64");
  const api = `https://api.twilio.com/2010-04-01/Accounts/${cfg.accountSid}`;
  const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
  async function call(url: string, init: RequestInit = {}) {
    const res = await fetcher(url, { ...init, headers: { Authorization: auth, ...(init.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`Twilio ${init.method ?? "GET"} ${new URL(url).pathname} failed: ${res.status}`);
    return res;
  }
  /** The service transcripts are made with; for "auto", finds or creates the rt-recorder service. */
  async function transcriptService(): Promise<string> {
    const sid = cfg.intelligenceServiceSid ?? "";
    if (SERVICE_SID.test(sid)) return sid;
    if (sid !== "auto") throw new Error("transcripts are not configured");
    let found = autoServices.get(cfg.accountSid);
    if (!found) {
      found = (async () => {
        const list = (await (await call("https://intelligence.twilio.com/v2/Services?PageSize=50")).json()) as { services?: { sid: string; unique_name: string }[] };
        const existing = list.services?.find((s) => s.unique_name === TRANSCRIPT_SERVICE_NAME);
        if (existing) return existing.sid;
        const res = await call("https://intelligence.twilio.com/v2/Services", {
          method: "POST",
          // AutoTranscribe off: we ask for each transcript ourselves, so nothing is transcribed twice.
          body: form({ UniqueName: TRANSCRIPT_SERVICE_NAME, FriendlyName: "RT Call Recorder", LanguageCode: "en-US", AutoTranscribe: "false", DataLogging: "false" }),
        });
        return ((await res.json()) as { sid: string }).sid;
      })();
      autoServices.set(cfg.accountSid, found);
      found.catch(() => autoServices.delete(cfg.accountSid)); // try again next time
    }
    return found;
  }
  return {
    /** Start recording the live call (everyone on the merged line). */
    async startRecording(callSid: string, statusCallback: string): Promise<string> {
      const res = await call(`${api}/Calls/${callSid}/Recordings.json`, {
        method: "POST",
        body: form({ RecordingStatusCallback: statusCallback, RecordingStatusCallbackEvent: "completed absent", RecordingChannels: "mono", Trim: "trim-silence" }),
      });
      return ((await res.json()) as { sid: string }).sid;
    },
    async downloadMp3(recordingSid: string): Promise<Uint8Array> {
      const res = await call(`${api}/Recordings/${recordingSid}.mp3`);
      return new Uint8Array(await res.arrayBuffer());
    },
    async deleteRecording(recordingSid: string): Promise<void> {
      await call(`${api}/Recordings/${recordingSid}.json`, { method: "DELETE" });
    },
    transcriptsEnabled: transcriptsConfigured(cfg.intelligenceServiceSid),
    transcriptService,
    async createTranscript(recordingSid: string): Promise<string> {
      const serviceSid = await transcriptService();
      const res = await call("https://intelligence.twilio.com/v2/Transcripts", {
        method: "POST",
        body: form({
          ServiceSid: serviceSid,
          Channel: JSON.stringify({ media_properties: { source_sid: recordingSid } }),
        }),
      });
      return ((await res.json()) as { sid: string }).sid;
    },
    /** null while still processing; the text when done; throws if Twilio reports failure. */
    async fetchTranscript(transcriptSid: string): Promise<string | null> {
      const meta = (await (await call(`https://intelligence.twilio.com/v2/Transcripts/${transcriptSid}`)).json()) as { status: string };
      if (meta.status === "failed" || meta.status === "error" || meta.status === "canceled") throw new Error(`transcript ${meta.status}`);
      if (meta.status !== "completed") return null;
      const lines: string[] = [];
      let url: string | null = `https://intelligence.twilio.com/v2/Transcripts/${transcriptSid}/Sentences?PageSize=1000`;
      while (url) {
        const page = (await (await call(url)).json()) as { sentences?: { transcript: string; media_channel?: number }[]; meta?: { next_page_url?: string | null } };
        for (const s of page.sentences ?? []) lines.push(s.transcript);
        url = page.meta?.next_page_url ?? null;
      }
      return lines.join("\n");
    },
    async deleteTranscript(transcriptSid: string): Promise<void> {
      await call(`https://intelligence.twilio.com/v2/Transcripts/${transcriptSid}`, { method: "DELETE" });
    },
  };
}
export type TwilioClient = ReturnType<typeof createTwilioClient>;
