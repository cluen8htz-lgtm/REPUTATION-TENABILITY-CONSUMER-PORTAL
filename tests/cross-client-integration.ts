/**
 * Cross-client isolation sweep against a real MySQL database (risk R-003).
 *   DATABASE_URL=… npm run test:integration
 *
 * How it works:
 *  1. Client A gets one row in EVERY per-client table (every table with a userId column), all with the
 *     same id, 777777, and every text field carrying a random marker. A's uploaded files carry it too.
 *     Client B gets its own ordinary file.
 *  2. Signed in as client B over real HTTP (session cookie + bearer token + a forged back-office
 *     "acting" cookie naming A), call EVERY tRPC procedure and EVERY /api HTTP route, with every
 *     id-like field and path parameter set to 777777.
 *  3. Then repeat for staff working on client B's file (back office), skipping the staff-only
 *     procedures that legitimately see every client.
 *
 * The sweep fails if, for any call:
 *  - A's marker appears anywhere in the response (body or headers), or
 *  - any of A's rows (or A's account) changed, was deleted, or gained a new row, or
 *  - any row not owned by A now points at one of A's records (id 777777).
 *
 * New procedures and routes are swept automatically. Inputs are generated from each procedure's
 * own zod schema; the run prints which procedures it could not build a valid input for.
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import superjson from "superjson";
import { eq, getTableColumns, inArray, is, ne, or } from "drizzle-orm";
import { MySqlTable } from "drizzle-orm/mysql-core";
import type { z } from "zod";

process.env.AI_DISABLED = "true";
// It writes rows with fixed ids (removed again at the end): never point it at the live database.
if (process.env.NODE_ENV === "production" || /railway|rlwy|planetscale|psdb/i.test(process.env.DATABASE_URL ?? "")) {
  console.error("Refusing to run the cross-client sweep against what looks like a production database.");
  process.exit(1);
}
const { appRouter } = await import("../api/router");
const { default: httpApp } = await import("../api/boot");
const { getDb } = await import("../api/queries/connection");
const { MemoryDriver, setBlobDriver } = await import("../api/lib/blob");
const { signSessionToken } = await import("../api/kimi/session");
const { env } = await import("../api/lib/env");
const { ACTING_COOKIE } = await import("../api/lib/acting");
const { Session } = await import("../contracts/constants");
const schema = await import("../db/schema");
const { samplePdf } = await import("./unit/fixtures");

const A = 777777; // client A's user id, and the id of every one of A's records
const B = 777000; // client B
const STAFF = 776000;
const MARK = `XLEAK${randomBytes(6).toString("hex")}`;
const memory = new MemoryDriver();
setBlobDriver(memory);
const db = getDb();

type Table = MySqlTable;
type Col = { columnType: string; dataType: string; notNull: boolean; hasDefault: boolean; enumValues?: string[]; getSQLType(): string };
const maxLen = (col: Col) => Number(/\((\d+)\)/.exec(col.getSQLType())?.[1] ?? Infinity);
const tables = Object.values(schema).filter((t): t is Table => is(t, MySqlTable));
const owned = tables.filter((t) => "userId" in getTableColumns(t));
const users = schema.users;
const nameOf = (t: Table) => (t as unknown as Record<symbol, string>)[Symbol.for("drizzle:Name")];
const isRef = (key: string, col: Col) => key !== "id" && /Id$/.test(key) && col.dataType === "number";
/** Text columns the app stores JSON in. */
const JSON_TEXT = new Set(["payload", "extractedFacts", "facts"]);
const isFileKey = (key: string) => /fileKey$/i.test(key);

/** A row for `table` owned by `owner`, with every column filled (text = marker). */
function rowFor(table: Table, owner: number, id: number, marker: string) {
  const row: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(getTableColumns(table))) {
    const col = raw as unknown as Col;
    if (key === "id") row[key] = id;
    else if (key === "userId") row[key] = owner;
    else if (isRef(key, col)) row[key] = id;
    else if (isFileKey(key)) row[key] = `${marker}/${nameOf(table)}/${key}.pdf`;
    else if (col.columnType === "MySqlEnumColumn") row[key] = col.enumValues![0];
    else if (col.columnType === "MySqlBoolean") row[key] = false;
    else if (col.dataType === "number") row[key] = 1;
    else if (col.dataType === "date") row[key] = new Date("2026-01-15T10:00:00Z");
    else if (col.dataType === "string") {
      if (/(date|At|dofd|dob|deadline)$/i.test(key)) row[key] = "2026-01-15";
      else if (JSON_TEXT.has(key)) row[key] = JSON.stringify({ note: `${marker} ${key}` });
      else row[key] = `${marker} ${key}`.slice(0, maxLen(col));
    }
  }
  return row;
}

async function seedFile(owner: number, marker: string) {
  for (const table of owned) {
    const row = rowFor(table, owner, owner, marker);
    await db.insert(table).values(row as never);
    for (const [key, value] of Object.entries(row)) if (isFileKey(key)) await memory.put(String(value), new TextEncoder().encode(`%PDF-1.4 ${marker}`));
  }
}

async function cleanup() {
  const ids = [A, B, STAFF];
  for (const table of owned) {
    const cols = getTableColumns(table) as unknown as Record<string, unknown>;
    await db.delete(table).where(or(inArray(cols.userId as never, ids), eq(cols.id as never, A))).catch(() => undefined);
  }
  await db.delete(users).where(inArray(users.id, ids));
}

/** A's whole file as text (to detect any change), plus rows not owned by A that point at A's records. */
async function aState() {
  const parts: string[] = [JSON.stringify(await db.select().from(users).where(eq(users.id, A)))];
  const strays: string[] = [];
  for (const table of owned) {
    const cols = getTableColumns(table) as unknown as Record<string, Col>;
    parts.push(JSON.stringify(await db.select().from(table).where(eq(cols.userId as never, A)).orderBy(cols.id as never)));
    const refs = Object.entries(cols).filter(([k, c]) => isRef(k, c) && k !== "userId").map(([k]) => k);
    if (!refs.length) continue;
    const pointing = await db.select().from(table).where(and2(ne(cols.userId as never, A), or(...refs.map((k) => eq(cols[k] as never, A)))!));
    for (const r of pointing) strays.push(`${nameOf(table)}#${(r as { id: number }).id}`);
  }
  return { file: parts.join("\n"), strays };
}
const { and } = await import("drizzle-orm");
const and2 = (...c: Parameters<typeof and>) => and(...c)!;

// ---------------------------------------------------------------------------------------------
// Inputs from zod schemas: every id-like field is A's id; everything else the first value that passes.

type Def = { type: string; [k: string]: unknown };
const defOf = (s: z.ZodType) => (s as unknown as { _zod: { def: Def } })._zod.def;
const ok = (s: z.ZodType, v: unknown) => s.safeParse(v).success;
const idLike = (name: string) => name === "id" || /Ids?$/.test(name);
const STRINGS = ["2026-01-15", "2026-01-15 10:00", "2026-01-15T10:00", "Sample text for the sweep", "b@example.test", "https://example.test/x", "FL", "1234", "07/15/25-08/05/25", "ABC", "x", "DELETE-NOT", "Aa1!aaaaaaaa", "9407111899223397523812", "70201234567890123456", "9589071052701234567890"];

function sample(s: z.ZodType, name = ""): unknown {
  const def = defOf(s);
  switch (def.type) {
    case "object": {
      const shape = def.shape as Record<string, z.ZodType>;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(shape)) { const x = sample(v, k); if (x !== undefined) out[k] = x; }
      if (ok(s, out)) return out;
      // Drop optional fields one at a time if the full object doesn't pass.
      for (const k of Object.keys(out)) { const t = { ...out }; delete t[k]; if (ok(s, t)) return t; }
      return out;
    }
    case "optional": case "nullable": case "default": case "prefault": case "nonoptional": case "readonly": case "catch": case "success":
      return sample(def.innerType as z.ZodType, name);
    case "pipe": {
      // e.g. string → transform → refine: test candidates against the whole pipe, not just its first stage.
      const first = sample(def.in as z.ZodType, name);
      if (ok(s, first)) return first;
      for (const v of [...STRINGS, A, 1]) if (ok(s, v)) return v;
      return first;
    }
    case "lazy": return sample((def.getter as () => z.ZodType)(), name);
    case "number": case "int": case "bigint": {
      for (const v of idLike(name) ? [A] : [1, 0, 2026, 50, 10, 100]) if (ok(s, v)) return v;
      return 1;
    }
    case "string": {
      if (idLike(name) || /key$/i.test(name)) for (const v of [String(A), `${MARK}/fcbaStatements/fileKey.pdf`]) if (ok(s, v)) return v;
      const checks = (def.checks as { _zod: { def: { prefix?: string } } }[] | undefined) ?? [];
      const prefix = checks.map((c) => c._zod.def.prefix).find((x) => typeof x === "string") ?? "";
      for (const v of STRINGS) if (ok(s, prefix + v)) return prefix + v;
      const min = (s as unknown as { minLength?: number }).minLength ?? 1;
      return "y".repeat(Math.max(min, 1));
    }
    case "boolean": return true;
    case "date": return new Date("2026-01-15T10:00:00Z");
    case "enum": return Object.values(def.entries as Record<string, unknown>)[0];
    case "literal": return (def.values as unknown[])[0];
    case "array": { const el = sample(def.element as z.ZodType, name.replace(/s$/, "")); return [el]; }
    case "tuple": return (def.items as z.ZodType[]).map((i) => sample(i, name));
    case "union": {
      for (const o of def.options as z.ZodType[]) { const v = sample(o, name); if (ok(o, v)) return v; }
      return sample((def.options as z.ZodType[])[0], name);
    }
    case "intersection": return { ...(sample(def.left as z.ZodType, name) as object), ...(sample(def.right as z.ZodType, name) as object) };
    case "record": return {};
    case "null": return null;
    case "undefined": case "void": return undefined;
    default: return {};
  }
}

// ---------------------------------------------------------------------------------------------

type Proc = { _def: { type: "query" | "mutation" | "subscription"; inputs: z.ZodType[] } };
const procedures = Object.entries((appRouter as unknown as { _def: { procedures: Record<string, Proc> } })._def.procedures);
/** Only act on the caller themselves; running them would end the session the sweep is using. */
const SKIP = new Set(["auth.deleteAccount", "auth.logout"]);

let ipSeq = 0;
const nextIp = () => { ipSeq++; return `10.${(ipSeq >> 16) & 255}.${(ipSeq >> 8) & 255}.${ipSeq & 255}`; };

async function callTrpc(path: string, type: string, input: unknown, cookieHeader: string, bearer: string) {
  const headers: Record<string, string> = { cookie: cookieHeader, authorization: `Bearer ${bearer}`, "x-forwarded-for": nextIp(), "content-type": "application/json" };
  const payload = input === undefined ? undefined : JSON.stringify(superjson.serialize(input));
  const res = type === "query"
    ? await httpApp.request(`/api/trpc/${path}${payload ? `?input=${encodeURIComponent(payload)}` : ""}`, { headers })
    : await httpApp.request(`/api/trpc/${path}`, { method: "POST", headers, body: payload ?? "{}" });
  return { res, text: await res.text() };
}

const findings: string[] = [];
const strayReported = new Set<string>();
function checkLeak(label: string, res: Response, text: string) {
  const headerText = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join("\n");
  if (text.includes(MARK) || headerText.includes(MARK)) findings.push(`${label}: response contains client A's data`);
}
async function checkWrites(label: string, before: string) {
  const after = await aState();
  if (after.file !== before) findings.push(`${label}: changed client A's records`);
  const fresh = after.strays.filter((s) => !strayReported.has(s));
  fresh.forEach((s) => strayReported.add(s));
  if (fresh.length) findings.push(`${label}: left records pointing at client A's (${fresh.join(", ")})`);
  return after.file;
}
function outcome(status: number, text: string) {
  if (status === 200) return "ok";
  try {
    const e = (JSON.parse(text) as { error?: { json?: { data?: { code?: string }; message?: string } } }).error?.json;
    return `${e?.data?.code ?? status}${e?.message?.startsWith("[") ? " (input)" : ""}`;
  } catch { return String(status); }
}

let passed = false;
const report: Record<string, unknown> = {};
try {
  await cleanup();
  const stamp = Date.now();
  await db.insert(users).values([
    { id: A, unionId: `xc:A:${stamp}`, name: `${MARK} Client A`, email: `${MARK.toLowerCase()}@example.test`, username: `xa${stamp % 1e8}`, role: "user" },
    { id: B, unionId: `xc:B:${stamp}`, name: "Client B", email: `xc-b-${stamp}@example.test`, username: `xb${stamp % 1e8}`, role: "user" },
    { id: STAFF, unionId: `xc:S:${stamp}`, name: "Staff", email: `xc-s-${stamp}@example.test`, username: `xs${stamp % 1e8}`, role: "admin" },
  ]);
  await seedFile(A, MARK);
  await seedFile(B, "own-file");
  let snapshot = (await aState()).file;
  assert.ok(snapshot.includes(MARK), "seeding failed");
  assert.equal((await aState()).strays.length, 0);

  const session = async (unionId: string) => signSessionToken({ unionId, clientId: env.appId });
  const bToken = await session(`xc:B:${stamp}`);
  const sToken = await session(`xc:S:${stamp}`);

  // Pass 1: client B, with a forged back-office cookie naming client A.
  const asB = `${Session.cookieName}=${bToken}; ${ACTING_COOKIE}=${A}`;
  const outcomes: Record<string, string> = {};
  const officeOnly = new Set<string>();
  const noInput: string[] = [];
  for (const [path, proc] of procedures) {
    if (SKIP.has(path) || proc._def.type === "subscription") continue;
    const schemaIn = proc._def.inputs[0];
    const input = schemaIn ? sample(schemaIn) : undefined;
    if (schemaIn && !ok(schemaIn, input)) noInput.push(path);
    const { res, text } = await callTrpc(path, proc._def.type, input, asB, bToken);
    outcomes[path] = outcome(res.status, text);
    if (/Choose a client/i.test(text)) officeOnly.add(path);
    checkLeak(`client B → ${path}`, res, text);
    snapshot = await checkWrites(`client B → ${path}`, snapshot);
  }

  // HTTP routes (scanner app API, file downloads, …): every :param set to A's id.
  const routes = [...new Map((httpApp as unknown as { routes: { method: string; path: string }[] }).routes
    .filter((r) => r.path.startsWith("/api/") && !r.path.startsWith("/api/trpc") && !r.path.startsWith("/api/oauth") && r.method !== "ALL")
    .map((r) => [`${r.method} ${r.path}`, r])).values()];
  const idBody = JSON.stringify(Object.fromEntries(["id", "userId", "clientId", "caseId", "statementId", "exhibitId", "letterExhibitId", "deliveryExhibitId", "receiptExhibitId", "disputeId", "roundId", "serviceEntryId", "entryId", "outputId", "documentId", "callLogId", "parentId"].map((k) => [k, A])));
  // Bodies to try, in order, until a route gets past its own input check: the generic id body, then every
  // procedure's sample input (the app routes call the same functions), closest-named procedures first.
  const samples = procedures.map(([path, proc]) => ({ path, body: proc._def.inputs[0] ? sample(proc._def.inputs[0]) : undefined }))
    .filter((s): s is { path: string; body: Record<string, unknown> } => typeof s.body === "object" && s.body !== null && !Array.isArray(s.body))
    .map((s) => ({ ...s, body: JSON.stringify(s.body) }));
  // Routes with their own schemas or file uploads: explicit requests, still aimed at client A's ids.
  const pdf = await samplePdf();
  const upload = (fields: Record<string, string>) => () => { const f = new FormData(); f.set("file", new File([pdf], "scan.pdf", { type: "application/pdf" })); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
  const json = (o: unknown) => () => JSON.stringify(o);
  const explicit: Record<string, { query?: string; body: () => BodyInit }> = {
    "POST /api/mobile/fcba/violations": { body: json({ violationDate: "2026-01-15", defendant: "Card Bank", statute: "15 U.S.C. § 1666", basis: "Sweep", exhibitId: A }) },
    "POST /api/mobile/fcba/exhibits": { body: upload({ category: "statements", cycle: "07/15/25-08/05/25", isFirstStatement: "false", parentId: String(A) }) },
    "POST /api/mobile/service/:id/proof": { body: upload({ kind: "delivery", docDate: "2026-01-15" }) },
    "GET /api/mobile/caselaw/retrieve": { query: "?statute=fcba", body: () => "" },
    "POST /api/mobile/calls": { body: json({ collectorName: "Collector", calledAt: "2026-01-15T10:00", direction: "incoming", summary: "Sweep call", consentAcknowledged: true, caseId: A }) },
    "POST /api/mobile/recorder/phones": { body: json({ phone: "+15555550100", consentAcknowledged: true }) },
  };
  const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3).map((w) => w.replace(/s$/, "")));
  const httpOutcomes: Record<string, number> = {};
  const httpNoValidBody: string[] = [];
  for (const r of routes) {
    const label = `client B → ${r.method} ${r.path}`;
    const url = r.path.replace(/:[A-Za-z]+(\{[^}]*\})?/g, String(A));
    const hasBody = !["GET", "HEAD"].includes(r.method);
    const routeWords = words(r.path);
    const special = explicit[`${r.method} ${r.path}`];
    const bodies = special ? [special.body()] : hasBody ? [idBody, ...samples.sort((x, y) => [...words(y.path)].filter((w) => routeWords.has(w)).length - [...words(x.path)].filter((w) => routeWords.has(w)).length).map((s) => s.body)] : [undefined];
    let status = 0;
    let lastText = "";
    for (const body of bodies) {
      const headers: Record<string, string> = { cookie: asB, authorization: `Bearer ${bToken}`, "x-forwarded-for": nextIp() };
      if (typeof body === "string" && body) headers["content-type"] = "application/json";
      const res = await httpApp.request(url + (special?.query ?? ""), { method: r.method, headers, body: hasBody ? body : undefined });
      const text = await res.text();
      status = res.status;
      lastText = text;
      checkLeak(label, res, text);
      if (status !== 400) { snapshot = await checkWrites(label, snapshot); break; }
    }
    httpOutcomes[`${r.method} ${r.path}`] = status;
    if (status === 400 && !/not found|unknown/i.test(lastText)) httpNoValidBody.push(`${r.method} ${r.path}: ${lastText.slice(0, 120)}`);
  }
  snapshot = await checkWrites("client B → HTTP routes (rejected bodies)", snapshot);

  // File downloads, one request per kind (read from the route itself, so new kinds are swept too).
  const fileKinds = [...readFileSync(new URL("../api/files-route.ts", import.meta.url), "utf8").matchAll(/case "([a-z][a-z-]*)":/g)].map((m) => m[1]);
  assert.ok(fileKinds.length >= 5, "file kinds not found in api/files-route.ts");
  const fileOutcomes: Record<string, number> = {};
  for (const kind of fileKinds) {
    const res = await httpApp.request(`/api/files/${kind}/${A}`, { headers: { cookie: asB, authorization: `Bearer ${bToken}`, "x-forwarded-for": nextIp() } });
    const text = new TextDecoder().decode(await res.arrayBuffer());
    fileOutcomes[kind] = res.status;
    checkLeak(`client B → GET /api/files/${kind}/:id`, res, text);
  }

  // Pass 2: staff working on client B's file. Staff-only procedures (which by design see every client)
  // are left out: they are the ones client B was refused as "insufficient role".
  const staffOnly = new Set(Object.entries(outcomes).filter(([, o]) => o === "FORBIDDEN").map(([p]) => p));
  const asStaffOnB = `${Session.cookieName}=${sToken}; ${ACTING_COOKIE}=${B}`;
  let staffCalls = 0;
  for (const [path, proc] of procedures) {
    if (SKIP.has(path) || proc._def.type === "subscription") continue;
    if (staffOnly.has(path) && !officeOnly.has(path)) continue;
    const schemaIn = proc._def.inputs[0];
    const { res, text } = await callTrpc(path, proc._def.type, schemaIn ? sample(schemaIn) : undefined, asStaffOnB, sToken);
    staffCalls++;
    checkLeak(`staff on client B → ${path}`, res, text);
    snapshot = await checkWrites(`staff on client B → ${path}`, snapshot);
  }

  const tally = (o: Record<string, string | number>) => Object.values(o).reduce<Record<string, number>>((acc, v) => { acc[String(v)] = (acc[String(v)] ?? 0) + 1; return acc; }, {});
  Object.assign(report, {
    tablesSeeded: owned.length,
    procedures: Object.keys(outcomes).length,
    procedureOutcomes: tally(outcomes),
    noValidInputGenerated: noInput,
    httpRoutes: routes.length,
    httpOutcomes: tally(httpOutcomes),
    httpNoValidBody,
    fileDownloads: fileOutcomes,
    staffPassCalls: staffCalls,
    serverErrors: Object.entries(outcomes).filter(([, o]) => o.startsWith("INTERNAL")).map(([p]) => p),
  });
  assert.deepEqual(findings, [], `Cross-client findings:\n${findings.join("\n")}`);
  passed = true;
  console.log(JSON.stringify({ status: "passed", ...report }, null, 2));
} catch (error) {
  console.error("Cross-client sweep failed:", error);
  console.error(JSON.stringify(report, null, 2));
} finally {
  await cleanup().catch(() => undefined);
  process.exit(passed ? 0 : 1);
}

