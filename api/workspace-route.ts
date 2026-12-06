/**
 * workspace-route.ts — the ICM workspace document (The Litigation Counsel v1.5, build ICM-RT-003),
 * split into its files by scripts/import-workspace.py and served to the website and the app.
 *
 *   GET /api/workspace            → {build, title, compiled, pages, knownGaps, sections: [{id, path, group, title, module, text}]}
 *   GET /api/workspace/pdf        → the original PDF (attachment)
 *
 * Signed-in clients only: website session cookie or the app's "Authorization: Bearer <token>".
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Context, Hono } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { authenticateRequest } from "./kimi/auth";
import { resolveActing } from "./lib/acting";

type App = Hono<{ Bindings: HttpBindings }>;

export type WorkspaceSection = { id: string; path: string; group: string; title: string; module: string | null; text: string };
export type WorkspaceDoc = { build: string; title: string; compiled: string; pages: number; knownGaps: string[]; sections: WorkspaceSection[] };

const DIR = path.resolve(process.cwd(), "content/workspace");
let cached: { json: string; doc: WorkspaceDoc } | null = null;

export function loadWorkspace(dir = DIR): WorkspaceDoc {
  if (!cached) {
    const json = readFileSync(path.join(dir, "workspace.json"), "utf8");
    cached = { json, doc: JSON.parse(json) as WorkspaceDoc };
  }
  return cached.doc;
}

async function signedIn(c: Context) {
  try {
    const user = await authenticateRequest(c.req.raw.headers);
    return user ? (await resolveActing(user, c.req.raw.headers)).user : null;
  } catch {
    return null;
  }
}

export function registerWorkspaceRoutes(app: App) {
  app.get("/api/workspace", async (c) => {
    if (!(await signedIn(c))) return c.json({ error: "Sign in to read the workspace." }, 401);
    loadWorkspace();
    return c.body(cached!.json, 200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=300" });
  });

  app.get("/api/workspace/pdf", async (c) => {
    if (!(await signedIn(c))) return c.json({ error: "Sign in to download the workspace." }, 401);
    const bytes = readFileSync(path.join(DIR, "workspace.pdf"));
    return c.body(bytes as unknown as ArrayBuffer, 200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="ICM-RT-003_Reputation-Tenability-Workspace.pdf"',
      "Cache-Control": "private, no-store",
    });
  });
}
