import { registerAppDownload } from "./app-download";
import { registerVoiceRoutes } from "./voice-route";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import type { HttpBindings } from "@hono/node-server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import { createContext } from "./context";
import { env } from "./lib/env";
import { createOAuthCallbackHandler } from "./kimi/auth";
import { Paths } from "@contracts/constants";
import { log } from "./lib/logger";
import { handleClientLog } from "./lib/clientlog";
import { REQUEST_ID_HEADER, runWithRequestId } from "./lib/requestcontext";
import { registerFileRoutes } from "./files-route";
import { registerGoogleRoutes } from "./auth/google";
import { registerMobileRoutes } from "./mobile-route";
import { registerWorkspaceRoutes } from "./workspace-route";
import { usingDevSecret } from "./lib/env";

const app = new Hono<{ Bindings: HttpBindings }>();

if (usingDevSecret) log.warn("APP_SECRET is not set — using an insecure development secret. Never deploy like this.");

app.use(
  "*",
  secureHeaders({
    strictTransportSecurity: env.isProduction ? "max-age=63072000; includeSubDomains" : false,
    referrerPolicy: "strict-origin-when-cross-origin",
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: env.isProduction
      ? {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "blob:"],
          fontSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          frameSrc: ["'self'", "https://www.youtube-nocookie.com", "https://player.vimeo.com"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        }
      : undefined,
    permissionsPolicy: { camera: ["self"], microphone: [], geolocation: [] },
  }),
);

// One middleware for both halves of request observability, because they need the
// same scope and the same id:
//   - G3 correlation: mint a request id, echo it on the response header (what the
//     browser logger reads), and run the rest of the request inside it so every
//     server log line carries it.
//   - G4 access log: one line per request with method/path/status/duration, so
//     "who called what and how long did it take" is answerable. Until now only
//     failures were logged at all, and success left no trace.
// /api/log is skipped: it is the browser's log sink, and an access line per
// POSTed batch would be self-amplifying noise in the very file it writes.
app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  if (c.req.path === "/api/log") {
    await next();
    return;
  }
  const start = Date.now();
  await runWithRequestId(requestId, async () => {
    await next();
    // Set the header AFTER next(): the tRPC route hands Hono a raw Response
    // built by fetchRequestHandler, which carries its own headers, so a
    // c.header() called before dispatch is dropped on that path. Setting it on
    // the resolved c.res covers every route, including the tRPC one.
    c.res.headers.set(REQUEST_ID_HEADER, requestId);
    // Only /api/* is logged. In production serveStaticFiles() registers a
    // catch-all AFTER this middleware, so a page load pulls in every asset as
    // its own request — logging those would bury the API calls the agent reads
    // this file for, and inflate the log for no diagnostic gain.
    if (!c.req.path.startsWith("/api/")) return;
    log.info("request", {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - start,
    });
  });
});

// Scoped to the tRPC route, NOT global: on the dev server (@hono/vite-dev-server)
// a global bodyLimit breaks bodyless requests. Hono's bodyLimit reads any truthy
// request stream to the end and then rebuilds the Request with `new Request(raw,
// { body, duplex: "half" })`; the dev server's Response/Request class makes that
// rebuild throw `TypeError: Cannot read private member #state ...`, so every
// bodyless request (DELETE/PATCH on the app's own REST routes) 500s at dispatch.
// /api/log keeps its own 64KB caps in lib/clientlog.ts, so it needs no middleware.
// One canonical address. When PUBLIC_URL names the custom domain, page loads
// and sign-in starts on any other host (e.g. the old *.up.railway.app address)
// get a permanent redirect there, so the Google sign-in cookie and callback stay
// on one domain. API calls are never redirected: older app installs keep working.
const canonical = (() => {
  try {
    return env.publicUrl ? new URL(env.publicUrl) : null;
  } catch {
    return null;
  }
})();
app.use("*", async (c, next) => {
  const host = (c.req.header("x-forwarded-host") ?? c.req.header("host") ?? "").split(",")[0].trim().toLowerCase();
  const path = c.req.path;
  const redirectable = (c.req.method === "GET" || c.req.method === "HEAD") && (!path.startsWith("/api/") || path === "/api/oauth/google/start");
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  if (canonical && host && !local && host !== canonical.host && redirectable) {
    const target = new URL(c.req.url);
    return c.redirect(`${canonical.origin}${path}${target.search}`, 301);
  }
  await next();
});

/** RT Scanner Android app, served from our own domain (/app → /app/RT-Scanner.apk). */
registerAppDownload(app, env.scannerAppUrl);

app.use("/api/trpc/*", bodyLimit({ maxSize: 25 * 1024 * 1024 }));
app.get(Paths.oauthCallback, createOAuthCallbackHandler());
app.get("/api/health", (c) => c.json({ ok: true, ts: Date.now() }));
registerFileRoutes(app);
registerGoogleRoutes(app);
registerMobileRoutes(app);
registerWorkspaceRoutes(app);
registerVoiceRoutes(app);
app.use("/api/trpc/*", async (c) => {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: c.req.raw,
    router: appRouter,
    createContext,
  });
});
// Browser-side log sink (see lib/clientlog.ts). Must be registered before the
// /api/* 404 catch-all below. bodyLimit guards it too: lib/clientlog.ts caps the
// body itself, but only AFTER Hono has read it into memory, and this route sits
// on the public preview URL — the cap has to bite before the read.
app.post(
  "/api/log",
  bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.body(null, 413) }),
  handleClientLog,
);
app.all("/api/*", (c) => c.json({ error: "Not Found" }, 404));

// Unhandled request errors must reach the app log, not just stdout:
// that file is what the building agent reads when a preview 500s, and without
// this the log looks clean while the request actually failed. Response stays a
// generic 500 (no stack leaked to the caller); the detail goes to the log only.
app.onError((err, c) => {
  log.error("unhandled request error", {
    method: c.req.method,
    path: c.req.path,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  return c.json({ error: "Internal Server Error" }, 500);
});

export default app;

if (env.isProduction) {
  const { runMigrations } = await import("./lib/migrate");
  await runMigrations();
  const { serve } = await import("@hono/node-server");
  const { serveStaticFiles } = await import("./lib/vite");
  serveStaticFiles(app);

  const port = parseInt(process.env.PORT || "3000");
  serve({ fetch: app.fetch, port }, () => {
    log.info(`Server running on http://localhost:${port}/`);
  });
  const { startTrackingPoller } = await import("./fcba/tracking");
  startTrackingPoller();
  const { startRetentionJob } = await import("./lib/retention");
  startRetentionJob();
  // Receipts filed before letters could be matched: one background pass after each deploy.
  setTimeout(() => void import("./agent-router").then((m) => m.matchAllReceipts()).catch((error) => log.warn("agent: receipt matching pass failed", { error: String(error) })), 90_000);
}
