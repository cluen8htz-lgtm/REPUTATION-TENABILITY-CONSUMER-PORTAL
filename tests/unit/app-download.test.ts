import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { APP_PATH, createApkSource, registerAppDownload } from "../../api/app-download";

const apk = () => { const b = new Uint8Array(4096); b[0] = 0x50; b[1] = 0x4b; return b; };
const fakeFetch = (body: Uint8Array | string, status = 200) => {
  let calls = 0;
  const f = (async () => { calls++; return new Response(body, { status }); }) as unknown as typeof fetch;
  return { f, calls: () => calls };
};

describe("app download from our own domain", () => {
  it("serves the APK with download headers and /app redirects to it", async () => {
    const app = new Hono();
    registerAppDownload(app, "https://example.test/RT-Scanner.apk", fakeFetch(apk()).f);
    const res = await app.request(APP_PATH);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(res.headers.get("content-disposition")).toContain('filename="RT-Scanner.apk"');
    expect((await res.arrayBuffer()).byteLength).toBe(4096);
    const short = await app.request("/app");
    expect(short.status).toBe(302);
    expect(short.headers.get("location")).toBe(APP_PATH);
  });

  it("caches the file instead of refetching it every time", async () => {
    const src = fakeFetch(apk());
    const get = createApkSource("https://example.test/a.apk", src.f);
    await get(); await get();
    expect(src.calls()).toBe(1);
  });

  it("refuses to serve an error page as the app", async () => {
    const app = new Hono();
    registerAppDownload(app, "https://example.test/a.apk", fakeFetch("<html>Not Found</html>".repeat(100)).f);
    expect((await app.request(APP_PATH)).status).toBe(503);
    const app2 = new Hono();
    registerAppDownload(app2, "https://example.test/a.apk", fakeFetch(apk(), 404).f);
    expect((await app2.request(APP_PATH)).status).toBe(503);
  });
});
