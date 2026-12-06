/**
 * output.ts — Output contract (workspace config, Section 13) and THE CHIEF's ship gate. Pure; shared by the
 * website, the API and the app.
 *
 * Every deliverable (letter, filing, affidavit, notice) must end with the Section 13 block:
 *   STATUS · EVIDENCE LOG ROW · VIOLATION ROW(s) · EXHIBITS AFFECTED · NEXT STEP + CLOCK · NEED FROM YOU ·
 *   STATE CONVERSION NOTE, then THE CHIEF's line (COMPLETE / NEXT STEP / RISK) and the educational footer.
 * Nothing ships until the quality gates pass: citation integrity (check 4b), bracket audit, the "pending" ban,
 * notary / verification / service audits by document kind, clock audit, the state note, and the truthfulness gate.
 */

import { noPrivateClaim } from "./evidence";

export const KINDS = ["letter", "notice", "filing", "affidavit", "other"] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = {
  letter: "Letter (dispute, demand, request)", notice: "Notice (billing error, validation, § 9-210)", filing: "Court filing (pleading, motion)",
  affidavit: "Affidavit / declaration", other: "Other",
};

export const OUTPUT_FOOTER =
  "Educational litigation-support system. Not legal advice. Confirm all local rules and current statutes before filing. " +
  "The Blueprint governs procedure; statutes govern rights; the Evidence Log governs proof. Reputation Tenability is not a law firm.";

export type ExhibitRef = { id: number; exhibitLabel: string; fileName: string; docDate: string | null; source: string | null; proves: string | null; storedAs: string | null; folder: string; createdAt: string; parentId: number | null };
export type ViolationRef = { id: number; violationDate: string; defendant: string; statute: string; basis: string; solDeadline: string | null; solRule: string };
export type PrecedentRef = { id: number; block: string; problems: string[]; caseName: string };

export type Deliverable = {
  id: number; title: string; kind: Kind; body: string; source: string | null;
  exhibitId: number | null; violationIds: number[]; precedentIds: number[];
  nextStep: string | null; nextDate: string | null; clockBasis: string | null; risk: string | null;
  truthAttested: boolean; shippedAt: string | null;
};

export type Context = {
  exhibits: ExhibitRef[]; violations: ViolationRef[]; precedents: PrecedentRef[]; state: string | null;
  /** Case names of reviewed, current case-law bank entries (check 4b). */
  bankCases: string[];
};

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** [BRACKETED] placeholders still in the text (Doctrine 12 tags like [CITE-CHECK] are reported separately). */
export function brackets(text: string) {
  const all = [...text.matchAll(/\[([^\]\n]{1,160})\]/g)].map((m) => m[0]);
  return [...new Set(all)];
}
const isCiteTag = (b: string) => /^\[(CITE-CHECK|VERIFY)/i.test(b);

/** Case citations in the text, e.g. "Smith v. Jones, 123 F.4th 456". */
export function caseCitations(text: string) {
  const re = /([A-Z][\w.&'’ -]{1,60}?) v\. ([A-Z][\w.&'’, -]{1,80}?),?\s+\d{1,4}\s+(?:U\.S\.|S\. ?Ct\.|F\.(?:\s?(?:2d|3d|4th))?|F\. ?Supp\.(?: ?(?:2d|3d))?|F\. ?App'x|So\.(?: ?(?:2d|3d))?|Cal\.(?: ?App\.)?(?: ?(?:2d|3d|4th|5th))?|Cal\. ?Rptr\.(?: ?(?:2d|3d))?|P\.(?: ?(?:2d|3d))?)\s+\d{1,5}/g;
  const lead = /^(?:(?:see|also|cf\.?|but|accord|compare|e\.g\.,?|in|and|under)\s+)+/i;
  return [...new Set([...text.matchAll(re)].map((m) => `${m[1].trim().replace(lead, "")} v. ${m[2].trim()}`))];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(inc|llc|na|n a|corp|co|the|of)\b/g, " ").replace(/\s+/g, " ").trim();
function citedInBank(cite: string, bank: string[]) {
  const c = norm(cite);
  return bank.some((b) => { const n = norm(b); return n === c || n.startsWith(c) || c.startsWith(n); });
}

/** Stage 07 table (master v1.5 Section 10), only the rows the deliverable touches. Effective dates are not in the source. */
export function stateNote(text: string, kind: Kind, state: string | null) {
  const st = clean(state).toUpperCase();
  if (st !== "FL" && st !== "CA") {
    return st
      ? { applied: false, text: `STATE CONVERSION NOTE: forum ${st} is outside the FL/CA table — prepare an explicit Stage 07 note before filing. [NEED: state provisions + effective dates]` }
      : { applied: false, text: "STATE CONVERSION NOTE: [NEED: forum state — set it in Intake]" };
  }
  const t = text.toLowerCase();
  const rows: string[] = [];
  const fl = st === "FL";
  if (/fdcpa|1692|debt collect/.test(t)) rows.push(fl
    ? "FDCPA (1 yr, $1k) → supplemented by FCCPA § 559.72 / § 559.77 (2 yr, $1k); the source table also lists a 30-day pre-suit item [VERIFY]"
    : "FDCPA (1 yr, $1k) → supplemented by Rosenthal Act, Cal. Civ. Code § 1788 et seq. (1 yr, $1k; reaches original creditors)");
  if (/contract|account stated|open account|collection suit|statute of limitations|time-barred/.test(t)) rows.push(fl
    ? "Collection SOL → written contracts 5 yrs (Fla. Stat. § 95.11)"
    : "Collection SOL → written 4 yrs (CCP § 337); open book 4 (§ 337.2); oral 2 (§ 339)");
  if (/ucc|9-6\d\d|9-2\d\d|repossess|deficiency|security interest/.test(t)) rows.push(fl
    ? "UCC Article 9 → Fla. Stat. ch. 679 (auto deficiency: ch. 679)"
    : "UCC Article 9 → Cal. Com. Code div. 9 (§§ 9101 et seq.); auto deficiency: Civ. Code § 2983.2/.3 notice-and-calculation rules, § 2983.8 fees");
  if (/statute of frauds|2-201/.test(t)) rows.push(fl ? "Statute of frauds → Fla. Stat. § 725.01" : "Statute of frauds → Cal. Civ. Code § 1624");
  if (/small claims/.test(t)) rows.push(fl ? "Small claims cap → $8,000 (county court)" : "Small claims cap → $12,500 (natural person)");
  if (kind === "filing" || /summons|answer|service of process/.test(t)) rows.push(fl
    ? "Venue/service → Fla. R. Civ. P. 1.070; service 20+5 days"
    : "Venue/service → CCP §§ 415.10 et seq.; 30-day answer");
  if (/fcra|1681|fcba|1666|reg(ulation)? z|1026/.test(t)) rows.push("FCRA / FCBA → federal statute applies in both states; no state replacement in the Stage 07 table");
  const body = rows.length ? rows.map((r) => `   • ${r}`).join("\n") : "   • No state-specific row in the Stage 07 table applies to this document.";
  return { applied: true, text: `STATE CONVERSION NOTE (${st === "FL" ? "Florida" : "California"} — effective dates: [VERIFY]):\n${body}` };
}

export type Gate = { key: string; title: string; ok: boolean; detail: string };

/** THE CHIEF's quality gates. A deliverable ships only when every gate passes. */
export function gates(d: Deliverable, ctx: Context): Gate[] {
  const text = d.body;
  const out: Gate[] = [];
  const add = (key: string, title: string, ok: boolean, detail: string) => out.push({ key, title, ok, detail });

  const cites = caseCitations(text);
  const unmatched = cites.filter((c) => !citedInBank(c, ctx.bankCases));
  const tags = brackets(text).filter(isCiteTag);
  const prec = ctx.precedents.filter((p) => d.precedentIds.includes(p.id));
  const precBad = prec.filter((p) => p.problems.length);
  const precMissing = cites.filter((c) => !prec.some((p) => norm(p.caseName).startsWith(norm(c)) || norm(c).startsWith(norm(p.caseName))));
  add("citations", "Citation integrity (check 4b)",
    !unmatched.length && !tags.length && !precBad.length && !precMissing.length,
    unmatched.length ? `Not in the reviewed case-law bank: ${unmatched.join("; ")}.`
      : tags.length ? `Unresolved citation tags: ${tags.join(" ")}.`
      : precBad.length ? `Attached precedent can't ship: ${precBad.map((p) => `${p.caseName} — ${p.problems[0]}`).join("; ")}.`
      : precMissing.length ? `Attach a PRECEDENT ATTACHED block for: ${precMissing.join("; ")}.`
      : cites.length ? `${cites.length} case citation(s), each matched to a reviewed bank entry with its block attached.` : "No case law cited.");

  const open = brackets(text).filter((b) => !isCiteTag(b));
  add("brackets", "Bracket audit", !open.length, open.length ? `Fill these before shipping: ${open.slice(0, 8).join(" ")}${open.length > 8 ? ` …and ${open.length - 8} more` : ""}.` : "No placeholders left.");

  add("pending", "The word \"pending\" is banned", !/\bpending\b/i.test(text), /\bpending\b/i.test(text) ? "Replace \"pending\" with a real status (Filed, Served, Received, Addendum, Verified, Needs-user-input)." : "Not used.");

  if (d.kind === "affidavit") {
    const jurat = /sworn to (and|&) subscribed|subscribed and sworn|jurat|notary public|under penalty of perjury/i.test(text);
    add("notary", "Notary audit", jurat, jurat ? "Jurat / declaration block present." : "Add a jurat block (sworn to and subscribed before a notary) or a § 92.525 / CCP § 2015.5 declaration.");
  }
  if (d.kind === "filing") {
    const service = /certificate of service/i.test(text);
    add("service", "Service audit", service, service ? "Certificate of service present — check it names every party." : "Add a certificate of service naming every party served.");
    const verified = /verification|under penalty of perjury|declare under penalty/i.test(text);
    add("verification", "Verification audit", verified, verified ? "Verification present." : "Add the verification to the pleading.");
  }

  const ex = d.exhibitId ? ctx.exhibits.find((x) => x.id === d.exhibitId) : null;
  add("filed", "Filed as an exhibit", !!ex, ex ? `Filed as ${ex.exhibitLabel}.` : "File the final document (scan or upload it) and link the exhibit, so STATUS reads Filed as [Exhibit X].");

  const vs = ctx.violations.filter((v) => d.violationIds.includes(v.id));
  // Evidence-only rows (§ 1681s-2(a) duties, no private claim) have no suit deadline by design.
  const noSol = vs.filter((v) => !v.solDeadline && !noPrivateClaim(v.statute));
  const clockOk = !!clean(d.nextStep) && !!d.nextDate && !!clean(d.clockBasis) && !noSol.length;
  add("clock", "Clock audit", clockOk,
    !clean(d.nextStep) || !d.nextDate || !clean(d.clockBasis) ? "State the next step, its date and the deadline basis (cite)."
      : noSol.length ? `Violation rows without a deadline: ${noSol.map((v) => v.statute).join("; ")}.` : `Next step by ${d.nextDate}; ${vs.length} violation row(s) each with a deadline.`);

  const sn = stateNote(text, d.kind, ctx.state);
  add("state", "State conversion note", sn.applied, sn.applied ? `${clean(ctx.state).toUpperCase()} provisions applied.` : "Set the forum state in Intake (FL or CA), or prepare an explicit Stage 07 note.");

  add("risk", "Risk line", !!clean(d.risk), clean(d.risk) ? "Stated." : "Write one line on the main risk.");
  add("truth", "Truthfulness gate", d.truthAttested, d.truthAttested ? "You confirmed every fact is true and personally known; nothing manufactured." : "Confirm every fact is true and personally known, and nothing was manufactured.");
  return out;
}

export const ready = (g: Gate[]) => g.every((x) => x.ok);

/** Section 13 block + THE CHIEF's line + footer, appended to the deliverable. */
export function contractBlock(d: Deliverable, ctx: Context) {
  const ex = d.exhibitId ? ctx.exhibits.find((x) => x.id === d.exhibitId) ?? null : null;
  const kids = ex ? ctx.exhibits.filter((x) => x.parentId === ex.id) : [];
  const vs = ctx.violations.filter((v) => d.violationIds.includes(v.id));
  const prec = ctx.precedents.filter((p) => d.precedentIds.includes(p.id));
  const need = brackets(d.body).filter((b) => !isCiteTag(b));
  const g = gates(d, ctx);
  const ok = ready(g);
  const time = ex ? (/T(\d{2}:\d{2})/.exec(ex.createdAt)?.[1] ?? "—") : null;
  const next = clean(d.nextStep) && d.nextDate ? `${clean(d.nextStep)} by ${d.nextDate} (deadline basis: ${clean(d.clockBasis) || "[cite]"})` : "[NEED: next step, date and deadline basis]";
  return [
    "────────────────────────────────────────",
    `STATUS: ${ex ? `Filed as ${ex.exhibitLabel} · ${time}` : "Needs-user-input — not yet filed as an exhibit"}`,
    `EVIDENCE LOG ROW: ${ex ? `${ex.docDate ?? "[date]"} | ${d.title} | ${clean(ex.source) || "[source]"} | ${clean(ex.proves) || "[what it proves]"} | ${ex.folder}/${ex.storedAs ?? ex.fileName}` : "[file the document to create the row]"}`,
    `VIOLATION ROW(S): ${vs.length ? "\n" + vs.map((v) => `   ${v.violationDate} | ${v.defendant} | ${v.statute} | ${clean(v.basis)} | SOL ${v.solDeadline ?? "[enter]"} (${v.solRule})`).join("\n") : "none"}`,
    `EXHIBITS AFFECTED: ${ex ? [ex.exhibitLabel, ...kids.map((k) => k.exhibitLabel)].join(", ") : "[none yet]"}`,
    `NEXT STEP + CLOCK: ${next}`,
    `NEED FROM YOU: ${need.length ? need.join(" ") : "nothing"}`,
    stateNote(d.body, d.kind, ctx.state).text,
    ...(prec.length ? ["", ...prec.map((p) => p.block)] : []),
    "",
    ok
      ? `COMPLETE — ${d.title} filed as ${ex?.exhibitLabel}  NEXT STEP: ${clean(d.nextStep)} by ${d.nextDate} (clock: ${clean(d.clockBasis)})  RISK: ${clean(d.risk)}`
      : `NOT READY — ${d.title}: ${g.filter((x) => !x.ok).map((x) => x.title).join("; ")}  RISK: ${clean(d.risk) || "[one line]"}`,
    "",
    OUTPUT_FOOTER,
  ].join("\n");
}

/** The whole deliverable as it ships: the body, then the contract block. */
export function fullText(d: Deliverable, ctx: Context) {
  return `${d.body.trimEnd()}\n\n${contractBlock(d, ctx)}\n`;
}
