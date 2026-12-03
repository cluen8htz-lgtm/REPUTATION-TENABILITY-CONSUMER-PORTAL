/**
 * app-download.ts — serves the RT Scanner Android app from our own domain.
 *
 * GET /app/RT-Scanner.apk fetches the latest signed release on the server and
 * streams it to the phone, so the phone never has to reach GitHub (some phones,
 * browsers and in-app link viewers block that download). The file is kept in
 * memory for a few minutes so repeated downloads don't refetch it.
 */
import type { Env, Hono } from "hono";
import { log } from "./lib/logger";

export const APP_PATH = "/app/RT-Scanner.apk";
const CACHE_MS = 10 * 60 * 1000;
const MAX_BYTES = 80 * 1024 * 1024;

type Cached = { bytes: Uint8Array; at: number };

export function createApkSource(sourceUrl: string, fetcher: typeof fetch = fetch, now: () => number = Date.now) {
  let cached: Cached | null = null;
  let pending: Promise<Uint8Array> | null = null;
  return async function getApk(): Promise<Uint8Array> {
    if (cached && now() - cached.at < CACHE_MS) return cached.bytes;
    if (pending) return pending;
    pending = (async () => {
      const res = await fetcher(sourceUrl, { redirect: "follow" });
      if (!res.ok) throw new Error(`app download source returned ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      // An APK is a zip: it starts with "PK". Anything else (an HTML error page) is not served.
      if (buf.length < 1024 || buf.length > MAX_BYTES || buf[0] !== 0x50 || buf[1] !== 0x4b) {
        throw new Error(`app download source returned an unexpected file (${buf.length} bytes)`);
      }
      cached = { bytes: buf, at: now() };
      return buf;
    })();
    try {
      return await pending;
    } finally {
      pending = null;
    }
  };
}

export function registerAppDownload<E extends Env>(app: Hono<E>, sourceUrl: string, fetcher: typeof fetch = fetch) {
  const getApk = createApkSource(sourceUrl, fetcher);
  app.get("/app", (c) => c.redirect(APP_PATH, 302));
  app.get(APP_PATH, async (c) => {
    try {
      const bytes = await getApk();
      return c.body(bytes as unknown as ArrayBuffer, 200, {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="RT-Scanner.apk"',
        "Content-Length": String(bytes.length),
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      });
    } catch (err) {
      log.error("app download failed", { error: err instanceof Error ? err.message : String(err) });
      return c.text("The app download is temporarily unavailable. Please try again in a minute.", 503);
    }
  });
}
