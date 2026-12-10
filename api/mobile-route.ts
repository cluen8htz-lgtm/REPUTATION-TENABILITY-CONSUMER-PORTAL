/**
 * mobile-route.ts — JSON API for the Reputation Tenability scanner app.
 *
 *   POST /api/mobile/login            {identifier, password} → {token, user}
 *   POST /api/mobile/google/exchange  {code, verifier} → {token, user}
 *                                     (finishes "Continue with Google"; see auth/app-handoff.ts)
 *     Either one answers 401 {error, twoFactorRequired: true, challenge} for an account with
 *     two-factor sign-in on; the app then sends:
 *   POST /api/mobile/login/2fa        {challenge, code} → {token, user}
 *   GET  /api/mobile/me               → {user}
 *   GET  /api/mobile/categories       → exhibit categories for the billing-error file
 *   POST /api/mobile/fcba/exhibits    multipart: file, category, cycle?, isFirstStatement?
 *                                     → files the scan as the next exhibit (A, B, C…)
 *   GET  /api/mobile/fcba/exhibits    → the client's exhibits, newest first (with evidence-log columns)
 *   PATCH /api/mobile/fcba/exhibits/:id {docDate?, source?, proves?, statute?, filingStatus?}
 *   GET  /api/mobile/fcba/list-of-exhibits → {text, defendant, matter}
 *   PUT  /api/mobile/fcba/case        {defendant, matter} → same as list-of-exhibits
 *   GET  /api/mobile/fcba/violations  → {violations}
 *   POST /api/mobile/fcba/violations  {violationDate, discoveryDate?, defendant, statute, basis, solDeadline?, exhibitId?}
 *                                     → 201 {solDeadline, solRule, violations}
 *   DELETE /api/mobile/fcba/violations/:id → {violations}
 *   GET  /api/mobile/service          → Proof of Service register {entries, untracked, registerText, registerCsv}
 *   POST /api/mobile/service          {letter, letterType, addressee, trackingNumber, mailedDate?, addons?, letterExhibitId?, notes?}
 *                                     → 201 {warning, ...register}
 *   PATCH  /api/mobile/service/:id    any of the above, plus status and statusAt ("YYYY-MM-DD" or "YYYY-MM-DD HH:MM")
 *   DELETE /api/mobile/service/:id
 *   POST /api/mobile/service/:id/proof multipart: file, kind=delivery|receipt, docDate?
 *                                     → files the delivery confirmation (addendum) or return receipt (sub-exhibit)
 *   GET  /api/mobile/audit            → Metro 2 audit {tradelines, identities, findings, verdicts, letters, qc, defectTable}
 *   POST /api/mobile/audit/tradelines         tradeline fields → the audit
 *   PUT  /api/mobile/audit/tradelines/:id     tradeline fields → the audit
 *   DELETE /api/mobile/audit/tradelines/:id   → the audit
 *   POST /api/mobile/audit/tradelines/:id/leave-out {leftOut} → {updated, audit}; leaves that account (on every
 *                                     bureau) out of the furnisher and bureau letters, or puts it back
 *   GET  /api/mobile/disputes         → Dispute Center {disputes (rounds, letters, gate, suggestions), fields, playbooks, results, exhibits, service}
 *   POST /api/mobile/disputes                 dispute fields → the Dispute Center (201; creates the three bureau packets)
 *   PUT  /api/mobile/disputes/:id             dispute fields → the Dispute Center
 *   DELETE /api/mobile/disputes/:id           → the Dispute Center
 *   POST /api/mobile/disputes/:id/rounds      {kind: furnisher_direct|escalation} → the Dispute Center (201; bureau-first enforced)
 *   PATCH /api/mobile/disputes/rounds/:id     {approved, serviceEntryId, mailedDate, deliveredDate, extended, result, …} → the Dispute Center
 *   DELETE /api/mobile/disputes/rounds/:id    → the Dispute Center
 *   POST /api/mobile/disputes/:id/violations  {key} → the Dispute Center (adds the row to the violation log)
 *   GET  /api/mobile/templates        → Template revision {revisions (changes by lock, need, warnings, clocks, text, log), exhibits, violations, disputes, kinds}
 *   POST /api/mobile/templates        {title, kind, original, selections{exhibitIds, priorExhibitIds, filedAsId?, disputeId?, violationIds, startDate?}} → templates (201)
 *   PUT  /api/mobile/templates/:id    same body → templates (drafts only)
 *   DELETE /api/mobile/templates/:id  → templates (drafts only)
 *   POST /api/mobile/templates/:id/changes {changeId, accept} → templates (logged)
 *   POST /api/mobile/templates/:id/approve → templates (review gate; freezes the text)
 *   POST /api/mobile/templates/:id/output  → templates (sends the approved revision to the Output contract)
 *   POST /api/mobile/templates/:id/again   → templates (201; new draft revision from this one)
 *   GET  /api/mobile/output           → Output contract {deliverables (gates, status, Section 13 block, full text), exhibits, violations, precedents, importable, kinds}
 *   POST /api/mobile/output           {title, kind, body, exhibitId?, violationIds, precedentIds, nextStep?, nextDate?, clockBasis?, risk?, truthAttested} → output (201)
 *   PUT  /api/mobile/output/:id       same body → output (drafts only; shipped documents are locked)
 *   DELETE /api/mobile/output/:id     → output (drafts only)
 *   POST /api/mobile/output/import    {roundId} → output (201; brings a Dispute Center letter in)
 *   POST /api/mobile/output/:id/ship  → output (THE CHIEF: every gate must pass; freezes the text)
 *   GET  /api/mobile/operator         → The Operator {rules (10 Blueprint checks), files (output contract + pipeline), folders, listOfExhibits, backupDue}
 *   PUT  /api/mobile/operator/exhibits/:id/injury {injury: yes|no|unsure, injuryNote?} → the Operator
 *   POST /api/mobile/operator/exhibits/:id/violation {basis, violationDate?} → the Operator (201; logs the suggested row)
 *   POST /api/mobile/operator/backup  → {fileName, json, exportedAt} (Rule 8 JSON backup)
 *   GET  /api/mobile/caselaw          → Case-law bank {entries (8-part, weight, bankLine, text), uses (PRECEDENT ATTACHED blocks), retrieval, coverage, exhibits, options}
 *   POST /api/mobile/caselaw/entries          entry fields (+ supersedesId for a correction) → the bank (201)
 *   PUT  /api/mobile/caselaw/entries/:id      entry fields → the bank (drafts only; reviewed entries are locked)
 *   DELETE /api/mobile/caselaw/entries/:id    → the bank (drafts only)
 *   POST /api/mobile/caselaw/entries/:id/review → the bank (review gate; locks the entry)
 *   GET  /api/mobile/caselaw/retrieve?statute=&topic= → {binding, persuasive, defense, gaps}
 *   POST /api/mobile/caselaw/uses             {entryId, quoteIndex, exhibitId, because} → the bank (201)
 *   DELETE /api/mobile/caselaw/uses/:id       → the bank
 *   GET  /api/mobile/intake           → Intake module {questionnaire, sheetSections, params, sheets, flags, timeline, clocks, routes, …}
 *   PUT  /api/mobile/intake/params            questionnaire values → the intake
 *   POST /api/mobile/intake/sheets            {exhibitId?, title?, values} → the intake (201)
 *   PUT  /api/mobile/intake/sheets/:id        {exhibitId?, title?, values} → the intake (clears the confirmation)
 *   POST /api/mobile/intake/sheets/:id/confirm {confirmed} → the intake
 *   DELETE /api/mobile/intake/sheets/:id      → the intake
 *   POST /api/mobile/intake/events            {date, event, source?, statute?, exhibitId?} → the intake (201)
 *   DELETE /api/mobile/intake/events/:id      → the intake
 *   POST /api/mobile/audit/certified          {mailLabel, trackingNumber, mailedDate?} → {warning, audit}; prints the number on that
 *                                     letter and logs it in Proof of service (or corrects the logged number)
 *   POST /api/mobile/audit/use-receipt        {mailLabel, entryId} → {warning, audit}; a number already in Proof of service
 *                                     (listed in the audit's receipts) prints on that letter
 *   PUT  /api/mobile/audit/identity           {bureau: consumer|experian|equifax|transunion, names, ssnLast4, dob, addresses} → the audit
 *   GET  /api/mobile/calls            → the client's collection-call log, newest first
 *   POST /api/mobile/calls            {collectorName, phoneNumber?, calledAt, direction, summary, notes?, consentAcknowledged: true}
 *   PATCH  /api/mobile/calls/:id      edit name / number / date & time / summary / notes
 *   DELETE /api/mobile/calls/:id
 *                                     Same records as the website's Call log page. Notes only, never audio.
 *
 * Auth: "Authorization: Bearer <token>". The token is the same signed session
 * token the website uses in its cookie, so every portal ownership check applies.
 */
import type { Context, Hono } from "hono";
import { checkSecondFactor, codeError, issueChallenge, readChallenge, twoFactorOn } from "./auth/two-factor";
import type { HttpBindings } from "@hono/node-server";
import { bodyLimit } from "hono/body-limit";
import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { callLogs, fcbaStatements, users } from "@db/schema";
import type { User } from "@db/schema";
import { EXHIBIT_CATEGORIES } from "@contracts/fcba";
import { env } from "./lib/env";
import { verifyPassword } from "./lib/password";
import { clientIp, rateLimit } from "./lib/ratelimit";
import { authenticateRequest } from "./kimi/auth";
import { signSessionToken } from "./kimi/session";
import { getDb } from "./queries/connection";
import { findUserByUnionId } from "./queries/users";
import { aiConfigured } from "./ai/llm";
import { ExhibitUpdateSchema, ViolationInputSchema, addFcbaViolation, analyzeFcbaExhibit, fcbaListOfExhibits, fileFcbaExhibit, listFcbaViolations, removeFcbaViolation, updateFcbaExhibit } from "./fcba-router";
import { saveCaseInfo } from "./fcba/evidence";
import { HintInput, InjuryInput, acceptHint, answerInjury, exportBackup, loadOperator } from "./operator-router";
import { TemplateInput, approveTemplate, decideChange, loadTemplates, removeTemplate, reviseAgain, saveTemplate, sendToOutput } from "./template-router";
import { DeliverableInput, importDisputeLetter, loadOutput, removeDeliverable, saveDeliverable, shipDeliverable } from "./output-router";
import { EntryInput, UseInput, attachPrecedent, loadCaselaw, removeEntry, removeUse, retrieveCaselaw, reviewEntry, saveEntry } from "./caselaw-router";
import { STATUTES, TOPICS } from "@contracts/caselaw";
import { DisputeInput, RoundPatch, acceptViolation, addRound, loadDisputes, removeDispute, removeRound, saveDispute, updateRound } from "./dispute-router";
import { EventInput, SheetInput, addEvent, confirmSheet, loadIntake, removeEvent, removeSheet, saveParams, saveSheet } from "./intake-router";
import { IdentitySchema, LogCertifiedSchema, TradelineSchema, UseReceiptSchema, loadAudit, logCertified, removeTradeline, setLeftOut, useReceipt, saveIdentity, saveTradeline } from "./audit-router";
import { ServiceInputSchema, ServiceUpdateSchema, addServiceEntry, attachServiceProof, listServiceRegister, removeServiceEntry, updateServiceEntry } from "./fcba/service";
import { log } from "./lib/logger";
import { redeemAppCode } from "./auth/app-handoff";

type App = Hono<{ Bindings: HttpBindings }>;
const MAX_UPLOAD = 15_000_000;
const DUMMY_HASH = "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function publicUser(user: User) {
  return { id: user.id, name: user.name, username: user.username, email: user.email, role: user.role };
}

async function requireUser(c: Context): Promise<User | Response> {
  try {
    return await authenticateRequest(c.req.raw.headers);
  } catch {
    return c.json({ error: "Please sign in again." }, 401);
  }
}

const LoginBody = z.object({ identifier: z.string().trim().toLowerCase().min(1).max(320), password: z.string().min(1).max(200) });

const CalledAt = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Use YYYY-MM-DDTHH:mm");
const CallFields = {
  collectorName: z.string().trim().min(2).max(255),
  phoneNumber: z.string().trim().max(40).nullish(),
  calledAt: CalledAt,
  direction: z.enum(["incoming", "outgoing"]),
  summary: z.string().trim().min(3).max(4000),
  notes: z.string().trim().max(4000).nullish(),
};
const CallCreate = z.object({ ...CallFields, consentAcknowledged: z.literal(true) });
const CallPatch = z.object(CallFields).partial().refine((v) => Object.keys(v).length > 0, "Nothing to update.");
const callError = (error: z.ZodError) => error.issues[0]?.message ?? "Check the call details.";

const TwoFactorBody = z.object({ challenge: z.string().min(20).max(2000), code: z.string().trim().min(6).max(20) });
/** Password (or Google) was right but the account needs its authenticator code too. */
const needSecondFactor = async (user: { id: number; unionId: string }) => ({
  error: "Enter the 6-digit code from your authenticator app.",
  twoFactorRequired: true,
  challenge: await issueChallenge(user),
});

const ExchangeBody = z.object({ code: z.string().min(20).max(2000), verifier: z.string().min(43).max(128) });

export function registerMobileRoutes(app: App) {
  app.post("/api/mobile/login", async (c) => {
    const limit = await rateLimit(`mobile-login:${clientIp(c.req.raw.headers)}`, 10, 15 * 60 * 1000);
    if (!limit.ok) return c.json({ error: `Too many attempts. Try again in ${Math.ceil(limit.retryAfterSec / 60)} minute(s).` }, 429);
    const parsed = LoginBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Enter your username or email and password." }, 400);
    const { identifier, password } = parsed.data;
    const user = identifier.includes("@")
      ? await findUserByUnionId(`local:${identifier}`)
      : (await getDb().select().from(users).where(eq(users.username, identifier)).limit(1))[0];
    const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !valid) return c.json({ error: "Username/email or password is incorrect." }, 401);
    if (twoFactorOn(user)) return c.json(await needSecondFactor(user), 401);
    await getDb().update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, user.id));
    const token = await signSessionToken({ unionId: user.unionId, clientId: env.appId });
    return c.json({ token, user: publicUser(user) });
  });

  app.post("/api/mobile/google/exchange", async (c) => {
    const limit = await rateLimit(`mobile-google:${clientIp(c.req.raw.headers)}`, 20, 15 * 60 * 1000);
    if (!limit.ok) return c.json({ error: "Too many attempts. Try again shortly." }, 429);
    const parsed = ExchangeBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Google sign-in didn't finish. Try again." }, 400);
    const unionId = await redeemAppCode(parsed.data.code, parsed.data.verifier);
    const user = unionId ? await findUserByUnionId(unionId) : undefined;
    if (!user) return c.json({ error: "Google sign-in expired. Try again." }, 401);
    if (twoFactorOn(user)) return c.json(await needSecondFactor(user), 401);
    const token = await signSessionToken({ unionId: user.unionId, clientId: env.appId });
    return c.json({ token, user: publicUser(user) });
  });

  app.post("/api/mobile/login/2fa", async (c) => {
    const limit = await rateLimit(`mobile-2fa:${clientIp(c.req.raw.headers)}`, 20, 15 * 60 * 1000);
    if (!limit.ok) return c.json({ error: `Too many attempts. Try again in ${Math.ceil(limit.retryAfterSec / 60)} minute(s).` }, 429);
    const parsed = TwoFactorBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Enter the 6-digit code from your authenticator app." }, 400);
    const unionId = await readChallenge(parsed.data.challenge);
    const user = unionId ? await findUserByUnionId(unionId) : undefined;
    if (!user || !twoFactorOn(user)) return c.json({ error: "Your sign-in timed out. Sign in again." }, 401);
    const check = await checkSecondFactor(user, parsed.data.code, c.req.raw.headers);
    if (!check.ok) return c.json({ error: codeError(check) }, check.reason === "throttled" ? 429 : 401);
    await getDb().update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, user.id));
    const token = await signSessionToken({ unionId: user.unionId, clientId: env.appId });
    return c.json({ token, user: publicUser(user) });
  });

  app.get("/api/mobile/me", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    return c.json({ user: publicUser(user) });
  });

  app.get("/api/mobile/categories", (c) =>
    c.json({ categories: EXHIBIT_CATEGORIES.map(({ value, label }) => ({ value, label })), ai: aiConfigured() }));

  app.get("/api/mobile/fcba/exhibits", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const rows = await getDb().select().from(fcbaStatements).where(eq(fcbaStatements.userId, user.id)).orderBy(desc(fcbaStatements.createdAt), desc(fcbaStatements.id)).limit(200);
    return c.json({
      exhibits: rows.map((r) => ({
        id: r.id,
        exhibitLabel: r.exhibitLabel,
        fileName: r.fileName,
        folder: r.folder,
        cycle: r.cycle,
        analysisStatus: r.analysisStatus,
        complianceScore: r.complianceScore,
        createdAt: r.createdAt,
        // Evidence log (every exhibit is filed on arrival; no pending state)
        filingStatus: r.filingStatus,
        storedAs: r.storedAs,
        docDate: r.docDate,
        parentId: r.parentId,
        source: r.source,
        proves: r.proves,
        statute: r.statute,
      })),
    });
  });

  /** Evidence-log columns and Filed / Served / Received. */
  app.patch("/api/mobile/fcba/exhibits/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = ExhibitUpdateSchema.safeParse({ ...(await c.req.json().catch(() => ({}))), id: Number(c.req.param("id")) });
    if (!parsed.success) return c.json({ error: "Check the date and fields and try again." }, 400);
    try {
      await updateFcbaExhibit(user.id, parsed.data);
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
  });

  /** Case info and the complaint-ready List of Exhibits. */
  app.get("/api/mobile/fcba/list-of-exhibits", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    return c.json(await fcbaListOfExhibits(user.id));
  });

  /** Violation log: one row per violation, each with its own estimated deadline to sue. */
  app.get("/api/mobile/fcba/violations", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    return c.json({ violations: await listFcbaViolations(user.id) });
  });

  app.post("/api/mobile/fcba/violations", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = ViolationInputSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Fill in the date (YYYY-MM-DD), defendant, statute and factual basis." }, 400);
    try {
      const result = await addFcbaViolation(user.id, parsed.data);
      return c.json({ ...result, violations: await listFcbaViolations(user.id) }, 201);
    } catch (error) {
      if (error instanceof TRPCError) return c.json({ error: error.message }, 400);
      throw error;
    }
  });

  app.delete("/api/mobile/fcba/violations/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Unknown violation." }, 400);
    await removeFcbaViolation(user.id, id);
    return c.json({ violations: await listFcbaViolations(user.id) });
  });

  app.put("/api/mobile/fcba/case", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = z.object({ defendant: z.string().trim().max(255), matter: z.string().trim().max(255) }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Names must be under 255 characters." }, 400);
    await saveCaseInfo(user.id, parsed.data.defendant, parsed.data.matter);
    return c.json(await fcbaListOfExhibits(user.id));
  });

  app.post(
    "/api/mobile/fcba/exhibits",
    bodyLimit({ maxSize: MAX_UPLOAD + 512 * 1024, onError: (c) => c.json({ error: "Files must be smaller than 15 MB." }, 413) }),
    async (c) => {
      const user = await requireUser(c);
      if (user instanceof Response) return user;
      const form = await c.req.parseBody().catch(() => null);
      const file = form?.file;
      if (!form || !(file instanceof File)) return c.json({ error: "Attach the scanned PDF as 'file'." }, 400);
      if (file.size === 0) return c.json({ error: "The scan is empty." }, 400);
      if (file.size > MAX_UPLOAD) return c.json({ error: "Files must be smaller than 15 MB." }, 413);
      const category = String(form.category ?? "statements");
      const cycle = typeof form.cycle === "string" ? form.cycle.slice(0, 40) : undefined;
      const isFirstStatement = form.isFirstStatement === "true";
      const name = (file.name || `Scan-${new Date().toISOString().slice(0, 10)}.pdf`).slice(0, 240);
      try {
        const filed = await fileFcbaExhibit(user.id, {
          name,
          bytes: new Uint8Array(await file.arrayBuffer()),
          contentType: file.type || "application/pdf",
          category,
          cycle,
          isFirstStatement,
        });
        // Read the statement in the background when AI is set up; the client sees the result in the portal.
        if (filed.analyzable && aiConfigured()) {
          analyzeFcbaExhibit(user.id, filed.id).catch((error) => log.warn("mobile analysis failed", { error: error instanceof Error ? error.message : String(error) }));
        }
        return c.json({ ...filed, analysisQueued: filed.analyzable && aiConfigured() }, 201);
      } catch (error) {
        if (error instanceof TRPCError && error.code === "BAD_REQUEST") return c.json({ error: error.message }, 400);
        log.error("mobile upload failed", { error: error instanceof Error ? error.message : String(error) });
        return c.json({ error: "Upload failed. Please try again." }, 500);
      }
    },
  );

  // ── Intake module ──────────────────────────────────────────────────────
  const intakeCall = async (c: Context, work: (userId: number, body: unknown) => Promise<unknown>, created = false) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const body = c.req.method === "GET" || c.req.method === "DELETE" ? {} : await c.req.json().catch(() => ({}));
    try {
      await work(user.id, body);
    } catch (error) {
      if (error instanceof z.ZodError) return c.json({ error: error.issues[0]?.message ?? "Check the details." }, 400);
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
    return c.json(await loadIntake(user.id), created ? 201 : 200);
  };
  const idParam = (c: Context) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown item." });
    return id;
  };
  app.get("/api/mobile/intake", (c) => intakeCall(c, async () => {}));
  app.put("/api/mobile/intake/params", (c) => intakeCall(c, (u, b) => saveParams(u, z.record(z.string(), z.unknown()).parse(b))));
  app.post("/api/mobile/intake/sheets", (c) => intakeCall(c, (u, b) => saveSheet(u, null, SheetInput.parse(b)), true));
  app.put("/api/mobile/intake/sheets/:id", (c) => intakeCall(c, (u, b) => saveSheet(u, idParam(c), SheetInput.parse(b))));
  app.post("/api/mobile/intake/sheets/:id/confirm", (c) => intakeCall(c, (u, b) => confirmSheet(u, idParam(c), z.object({ confirmed: z.boolean() }).parse(b).confirmed)));
  app.delete("/api/mobile/intake/sheets/:id", (c) => intakeCall(c, (u) => removeSheet(u, idParam(c))));
  app.post("/api/mobile/intake/events", (c) => intakeCall(c, (u, b) => addEvent(u, EventInput.parse(b)), true));
  app.delete("/api/mobile/intake/events/:id", (c) => intakeCall(c, (u) => removeEvent(u, idParam(c))));

  // ── Dispute Center ─────────────────────────────────────────────────────
  const disputeCall = async (c: Context, work: (userId: number, body: unknown) => Promise<unknown>, created = false) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const body = c.req.method === "GET" || c.req.method === "DELETE" ? {} : await c.req.json().catch(() => ({}));
    try {
      await work(user.id, body);
    } catch (error) {
      if (error instanceof z.ZodError) return c.json({ error: error.issues[0]?.message ?? "Check the details." }, 400);
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
    return c.json(await loadDisputes(user.id), created ? 201 : 200);
  };
  app.get("/api/mobile/disputes", (c) => disputeCall(c, async () => {}));
  app.post("/api/mobile/disputes", (c) => disputeCall(c, (u, b) => saveDispute(u, null, DisputeInput.parse(b)), true));
  app.patch("/api/mobile/disputes/rounds/:id", (c) => disputeCall(c, (u, b) => updateRound(u, idParam(c), RoundPatch.parse(b))));
  app.delete("/api/mobile/disputes/rounds/:id", (c) => disputeCall(c, (u) => removeRound(u, idParam(c))));
  app.put("/api/mobile/disputes/:id", (c) => disputeCall(c, (u, b) => saveDispute(u, idParam(c), DisputeInput.parse(b))));
  app.delete("/api/mobile/disputes/:id", (c) => disputeCall(c, (u) => removeDispute(u, idParam(c))));
  app.post("/api/mobile/disputes/:id/rounds", (c) => disputeCall(c, (u, b) => addRound(u, idParam(c), z.object({ kind: z.enum(["furnisher_direct", "escalation"]) }).parse(b).kind), true));
  app.post("/api/mobile/disputes/:id/violations", (c) => disputeCall(c, (u, b) => acceptViolation(u, idParam(c), z.object({ key: z.string().max(80) }).parse(b).key)));

  // ── Template revision ──────────────────────────────────────────────────
  const templateCall = async (c: Context, work: (userId: number, body: unknown) => Promise<unknown>, created = false) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const body = c.req.method === "GET" || c.req.method === "DELETE" ? {} : await c.req.json().catch(() => ({}));
    try {
      await work(user.id, body);
    } catch (error) {
      if (error instanceof z.ZodError) return c.json({ error: error.issues[0]?.message ?? "Check the details." }, 400);
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
    return c.json(await loadTemplates(user.id), created ? 201 : 200);
  };
  app.get("/api/mobile/templates", (c) => templateCall(c, async () => {}));
  app.post("/api/mobile/templates", (c) => templateCall(c, (u, b) => saveTemplate(u, null, TemplateInput.parse(b)), true));
  app.put("/api/mobile/templates/:id", (c) => templateCall(c, (u, b) => saveTemplate(u, idParam(c), TemplateInput.parse(b))));
  app.delete("/api/mobile/templates/:id", (c) => templateCall(c, (u) => removeTemplate(u, idParam(c))));
  app.post("/api/mobile/templates/:id/changes", (c) => templateCall(c, (u, b) => { const x = z.object({ changeId: z.string().max(80), accept: z.boolean() }).parse(b); return decideChange(u, idParam(c), x.changeId, x.accept); }));
  app.post("/api/mobile/templates/:id/approve", (c) => templateCall(c, (u) => approveTemplate(u, idParam(c))));
  app.post("/api/mobile/templates/:id/output", (c) => templateCall(c, (u) => sendToOutput(u, idParam(c))));
  app.post("/api/mobile/templates/:id/again", (c) => templateCall(c, (u) => reviseAgain(u, idParam(c)), true));

  // ── Output contract ────────────────────────────────────────────────────
  const outputCall = async (c: Context, work: (userId: number, body: unknown) => Promise<unknown>, created = false) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const body = c.req.method === "GET" || c.req.method === "DELETE" ? {} : await c.req.json().catch(() => ({}));
    try {
      await work(user.id, body);
    } catch (error) {
      if (error instanceof z.ZodError) return c.json({ error: error.issues[0]?.message ?? "Check the details." }, 400);
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
    return c.json(await loadOutput(user.id), created ? 201 : 200);
  };
  app.get("/api/mobile/output", (c) => outputCall(c, async () => {}));
  app.post("/api/mobile/output/import", (c) => outputCall(c, (u, b) => importDisputeLetter(u, z.object({ roundId: z.number().int().positive() }).parse(b).roundId), true));
  app.post("/api/mobile/output", (c) => outputCall(c, (u, b) => saveDeliverable(u, null, DeliverableInput.parse(b)), true));
  app.put("/api/mobile/output/:id", (c) => outputCall(c, (u, b) => saveDeliverable(u, idParam(c), DeliverableInput.parse(b))));
  app.delete("/api/mobile/output/:id", (c) => outputCall(c, (u) => removeDeliverable(u, idParam(c))));
  app.post("/api/mobile/output/:id/ship", (c) => outputCall(c, (u) => shipDeliverable(u, idParam(c))));

  // ── The Operator ───────────────────────────────────────────────────────
  const operatorCall = async (c: Context, work: (userId: number, body: unknown) => Promise<unknown>, created = false) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const body = c.req.method === "GET" ? {} : await c.req.json().catch(() => ({}));
    try {
      await work(user.id, body);
    } catch (error) {
      if (error instanceof z.ZodError) return c.json({ error: error.issues[0]?.message ?? "Check the details." }, 400);
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
    return c.json(await loadOperator(user.id), created ? 201 : 200);
  };
  app.get("/api/mobile/operator", (c) => operatorCall(c, async () => {}));
  app.put("/api/mobile/operator/exhibits/:id/injury", (c) => operatorCall(c, (u, b) => answerInjury(u, idParam(c), InjuryInput.parse(b))));
  app.post("/api/mobile/operator/exhibits/:id/violation", (c) => operatorCall(c, (u, b) => acceptHint(u, idParam(c), HintInput.parse(b)), true));
  app.post("/api/mobile/operator/backup", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    return c.json(await exportBackup(user.id));
  });

  // ── Case-law bank ──────────────────────────────────────────────────────
  const caselawCall = async (c: Context, work: (userId: number, body: unknown) => Promise<unknown>, created = false) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const body = c.req.method === "GET" || c.req.method === "DELETE" ? {} : await c.req.json().catch(() => ({}));
    try {
      await work(user.id, body);
    } catch (error) {
      if (error instanceof z.ZodError) return c.json({ error: error.issues[0]?.message ?? "Check the details." }, 400);
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
    return c.json(await loadCaselaw(user.id), created ? 201 : 200);
  };
  app.get("/api/mobile/caselaw", (c) => caselawCall(c, async () => {}));
  app.get("/api/mobile/caselaw/retrieve", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const q = z.object({ statute: z.enum(STATUTES), topic: z.enum(TOPICS).nullish().or(z.literal("").transform(() => null)) })
      .safeParse({ statute: c.req.query("statute"), topic: c.req.query("topic") ?? null });
    if (!q.success) return c.json({ error: "Pick a statute." }, 400);
    return c.json(await retrieveCaselaw(user.id, q.data.statute, q.data.topic ?? null));
  });
  app.post("/api/mobile/caselaw/entries", (c) => caselawCall(c, (u, b) => saveEntry(u, null, EntryInput.parse(b)), true));
  app.put("/api/mobile/caselaw/entries/:id", (c) => caselawCall(c, (u, b) => saveEntry(u, idParam(c), EntryInput.parse(b))));
  app.delete("/api/mobile/caselaw/entries/:id", (c) => caselawCall(c, (u) => removeEntry(u, idParam(c))));
  app.post("/api/mobile/caselaw/entries/:id/review", (c) => caselawCall(c, (u) => reviewEntry(u, idParam(c))));
  app.post("/api/mobile/caselaw/uses", (c) => caselawCall(c, (u, b) => attachPrecedent(u, UseInput.parse(b)), true));
  app.delete("/api/mobile/caselaw/uses/:id", (c) => caselawCall(c, (u) => removeUse(u, idParam(c))));

  // ── Metro 2 audit ──────────────────────────────────────────────────────
  app.get("/api/mobile/audit", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    void import("./agent-router").then((m) => m.matchReceiptsSoon(user.id)).catch(() => {});
    return c.json(await loadAudit(user.id));
  });

  const writeTradeline = async (c: Context, id: number | null) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = TradelineSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Check the tradeline details." }, 400);
    try {
      await saveTradeline(user.id, id, parsed.data);
    } catch (error) {
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
    return c.json(await loadAudit(user.id), id ? 200 : 201);
  };
  app.post("/api/mobile/audit/tradelines", (c) => writeTradeline(c, null));
  app.put("/api/mobile/audit/tradelines/:id", (c) => {
    const id = Number(c.req.param("id"));
    return Number.isInteger(id) && id > 0 ? writeTradeline(c, id) : c.json({ error: "Unknown tradeline." }, 400);
  });
  app.delete("/api/mobile/audit/tradelines/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Unknown tradeline." }, 400);
    await removeTradeline(user.id, id);
    return c.json(await loadAudit(user.id));
  });
  app.post("/api/mobile/audit/tradelines/:id/leave-out", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const id = Number(c.req.param("id"));
    const parsed = z.object({ leftOut: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Unknown tradeline." }, 400);
    if (!parsed.success) return c.json({ error: "Say whether to leave it out (leftOut: true or false)." }, 400);
    try {
      const { updated } = await setLeftOut(user.id, id, parsed.data.leftOut);
      return c.json({ updated, audit: await loadAudit(user.id) });
    } catch (error) {
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
  });
  app.post("/api/mobile/audit/certified", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = LogCertifiedSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Check the certified number." }, 400);
    try {
      const { warning } = await logCertified(user.id, parsed.data);
      return c.json({ warning, audit: await loadAudit(user.id) });
    } catch (error) {
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
      throw error;
    }
  });
  app.post("/api/mobile/audit/use-receipt", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = UseReceiptSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "Pick a number and a letter." }, 400);
    try {
      const { warning } = await useReceipt(user.id, parsed.data);
      return c.json({ warning, audit: await loadAudit(user.id) });
    } catch (error) {
      if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400);
      throw error;
    }
  });
  app.put("/api/mobile/audit/identity", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = IdentitySchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Check the identifiers." }, 400);
    await saveIdentity(user.id, parsed.data);
    return c.json(await loadAudit(user.id));
  });

  // ── Proof of Service (certified-mail register) ──────────────────────────
  const serviceError = (c: Context, error: unknown) => {
    if (error instanceof TRPCError) return c.json({ error: error.message }, error.code === "NOT_FOUND" ? 404 : 400);
    throw error;
  };
  const entryId = (c: Context) => {
    const id = Number(c.req.param("id"));
    return Number.isInteger(id) && id > 0 ? id : null;
  };

  app.get("/api/mobile/service", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    return c.json(await listServiceRegister(user.id));
  });

  app.post("/api/mobile/service", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = ServiceInputSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Fill in the letter, addressee and certified number." }, 400);
    try {
      const { warning } = await addServiceEntry(user.id, parsed.data);
      return c.json({ warning, ...(await listServiceRegister(user.id)) }, 201);
    } catch (error) {
      return serviceError(c, error);
    }
  });

  app.patch("/api/mobile/service/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const id = entryId(c);
    if (!id) return c.json({ error: "Unknown register entry." }, 400);
    const parsed = ServiceUpdateSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Check the details." }, 400);
    try {
      await updateServiceEntry(user.id, id, parsed.data);
      return c.json(await listServiceRegister(user.id));
    } catch (error) {
      return serviceError(c, error);
    }
  });

  app.delete("/api/mobile/service/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const id = entryId(c);
    if (!id) return c.json({ error: "Unknown register entry." }, 400);
    try {
      await removeServiceEntry(user.id, id);
      return c.json(await listServiceRegister(user.id));
    } catch (error) {
      return serviceError(c, error);
    }
  });

  app.post(
    "/api/mobile/service/:id/proof",
    bodyLimit({ maxSize: MAX_UPLOAD + 512 * 1024, onError: (c) => c.json({ error: "Files must be smaller than 15 MB." }, 413) }),
    async (c) => {
      const user = await requireUser(c);
      if (user instanceof Response) return user;
      const id = entryId(c);
      if (!id) return c.json({ error: "Unknown register entry." }, 400);
      const form = await c.req.parseBody().catch(() => null);
      const file = form?.file;
      if (!form || !(file instanceof File) || file.size === 0) return c.json({ error: "Attach the scan as 'file'." }, 400);
      if (file.size > MAX_UPLOAD) return c.json({ error: "Files must be smaller than 15 MB." }, 413);
      const kind = form.kind === "receipt" ? "receipt" : form.kind === "delivery" ? "delivery" : null;
      if (!kind) return c.json({ error: "Say whether this is the delivery confirmation or the return receipt." }, 400);
      const docDate = typeof form.docDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(form.docDate) ? form.docDate : undefined;
      try {
        const filed = await attachServiceProof(user.id, id, kind, {
          name: (file.name || `${kind === "receipt" ? "Return-receipt" : "Delivery-confirmation"}.pdf`).slice(0, 240),
          bytes: new Uint8Array(await file.arrayBuffer()),
          contentType: file.type || "application/pdf",
          docDate,
        });
        return c.json({ message: filed.message, exhibitLabel: filed.exhibitLabel, ...(await listServiceRegister(user.id)) }, 201);
      } catch (error) {
        return serviceError(c, error);
      }
    },
  );

  app.get("/api/mobile/calls", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const calls = await getDb().select().from(callLogs).where(eq(callLogs.userId, user.id)).orderBy(desc(callLogs.calledAt), desc(callLogs.id));
    return c.json({ calls });
  });

  app.post("/api/mobile/calls", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const parsed = CallCreate.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: callError(parsed.error) }, 400);
    const [{ id }] = await getDb().insert(callLogs).values({ userId: user.id, ...parsed.data, phoneNumber: parsed.data.phoneNumber || null, notes: parsed.data.notes || null }).$returningId();
    const [call] = await getDb().select().from(callLogs).where(eq(callLogs.id, id));
    return c.json({ call }, 201);
  });

  app.patch("/api/mobile/calls/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Call not found." }, 404);
    const parsed = CallPatch.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: callError(parsed.error) }, 400);
    const own = and(eq(callLogs.id, id), eq(callLogs.userId, user.id));
    const [existing] = await getDb().select({ id: callLogs.id }).from(callLogs).where(own);
    if (!existing) return c.json({ error: "Call not found." }, 404);
    const patch = { ...parsed.data };
    if ("phoneNumber" in patch) patch.phoneNumber = patch.phoneNumber || null;
    if ("notes" in patch) patch.notes = patch.notes || null;
    await getDb().update(callLogs).set(patch).where(own);
    const [call] = await getDb().select().from(callLogs).where(own);
    return c.json({ call });
  });

  app.delete("/api/mobile/calls/:id", async (c) => {
    const user = await requireUser(c);
    if (user instanceof Response) return user;
    const id = Number(c.req.param("id"));
    const own = and(eq(callLogs.id, id), eq(callLogs.userId, user.id));
    const [existing] = Number.isInteger(id) ? await getDb().select({ id: callLogs.id }).from(callLogs).where(own) : [];
    if (!existing) return c.json({ error: "Call not found." }, 404);
    await getDb().delete(callLogs).where(own);
    return c.json({ ok: true });
  });
}
