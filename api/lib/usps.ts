/**
 * usps.ts — USPS APIs v3 (developers.usps.com) tracking client. Needs USPS_CLIENT_ID and USPS_CLIENT_SECRET
 * (the app's Consumer Key and Consumer Secret). OAuth 2.0 client credentials with the "tracking" scope.
 */
import { env } from "./env";
import type { UspsEvent, UspsReading } from "@contracts/service";

export const uspsConfigured = () => Boolean(env.uspsClientId && env.uspsClientSecret);

let token: { value: string; until: number } | null = null;

async function getToken(fetcher: typeof fetch, fresh = false): Promise<string> {
  if (!fresh && token && token.until > Date.now()) return token.value;
  const body = { grant_type: "client_credentials", client_id: env.uspsClientId, client_secret: env.uspsClientSecret, scope: "tracking" };
  let res = await fetcher(`${env.uspsApiBase}/oauth2/v3/token`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    // Some USPS gateways only take form posts.
    res = await fetcher(`${env.uspsApiBase}/oauth2/v3/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(body).toString() });
  }
  if (!res.ok) throw new Error(`USPS sign-in failed (HTTP ${res.status}). Check USPS_CLIENT_ID and USPS_CLIENT_SECRET.`);
  const json = (await res.json()) as { access_token?: string; expires_in?: number | string };
  if (!json.access_token) throw new Error("USPS sign-in returned no access token.");
  // Refresh well before the stated expiry: USPS can end a token early.
  const life = Math.min(Number(json.expires_in) || 3600, 4 * 3600);
  token = { value: json.access_token, until: Date.now() + (life - 300) * 1000 };
  return token.value;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** "2026-12-05T10:23:00" / "2026-12-05 10:23" / {eventDate, eventTime} → "2026-12-05 10:23". */
function stamp(e: Record<string, unknown>): string | null {
  const ts = str(e.eventTimestamp ?? e.eventDateTime ?? e.timestamp);
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(ts) ?? /^(\d{4}-\d{2}-\d{2})$/.exec(ts);
  if (m) return m[2] ? `${m[1]} ${m[2]}` : m[1];
  const d = str(e.eventDate), t = str(e.eventTime);
  const dm = /^(\d{4}-\d{2}-\d{2})/.exec(d);
  if (dm) {
    const tm = /^(\d{1,2}):(\d{2})\s*(am|pm)?/i.exec(t);
    if (!tm) return dm[1];
    let h = Number(tm[1]);
    if (tm[3]?.toLowerCase() === "pm" && h < 12) h += 12;
    if (tm[3]?.toLowerCase() === "am" && h === 12) h = 0;
    return `${dm[1]} ${String(h).padStart(2, "0")}:${tm[2]}`;
  }
  return null;
}

/** Turns a USPS tracking response into a reading. Tolerates the field-name differences between API versions. */
export function parseUspsTracking(json: unknown): UspsReading {
  const root = (Array.isArray(json) ? json[0] : json) as Record<string, unknown> | undefined ?? {};
  const raw = (root.trackingEvents ?? root.events ?? root.trackingHistory ?? []) as Record<string, unknown>[];
  const events: UspsEvent[] = (Array.isArray(raw) ? raw : []).map((e) => ({
    at: stamp(e),
    text: str(e.eventType ?? e.event ?? e.description ?? e.status),
    place: [str(e.eventCity), str(e.eventState), str(e.eventZIP ?? e.eventZIPCode)].filter(Boolean).join(" "),
    code: str(e.eventCode) || null,
  })).filter((e) => e.text);
  return { status: str(root.statusCategory) || str(root.status), summary: str(root.statusSummary ?? root.status), events };
}

export class UspsNotFound extends Error {}

/** Current USPS tracking for one number. Throws UspsNotFound when USPS has no record of it (yet). */
export async function trackUsps(trackingNumber: string, fetcher: typeof fetch = fetch): Promise<UspsReading> {
  const url = `${env.uspsApiBase}/tracking/v3/tracking/${encodeURIComponent(trackingNumber)}?expand=DETAIL`;
  let res = await fetcher(url, { headers: { Authorization: `Bearer ${await getToken(fetcher)}`, Accept: "application/json" } });
  if (res.status === 401) res = await fetcher(url, { headers: { Authorization: `Bearer ${await getToken(fetcher, true)}`, Accept: "application/json" } });
  if (res.status === 404) throw new UspsNotFound(`USPS has no record of ${trackingNumber} yet.`);
  if (res.status === 429) throw new Error("USPS rate limit reached; tracking resumes on the next run.");
  if (!res.ok) throw new Error(`USPS tracking failed (HTTP ${res.status}).`);
  return parseUspsTracking(await res.json());
}

/** For tests. */
export const resetUspsToken = () => { token = null; };
