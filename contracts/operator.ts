/**
 * operator.ts — The Operator (workspace app agent, "Pro Se Litigation Agent v1.0"). Pure rules shared by the
 * website, the API and the app. No AI: every check here is deterministic and explainable.
 *
 * - The exhibit pipeline (rename → classify → designate → log → violations → filed → list) already runs in the
 *   evidence engine on every upload. The Operator re-reads the whole file against the spec and reports.
 * - Section 6: classify each exhibit into a blueprint subfolder with its typical statute hook.
 * - Section 4: the ten hardcoded rules, each checked against the live records.
 * - Section 5: the status model — Filed / Served / Received / Addendum. "Pending" never appears.
 * - Section 7: the output contract for every processed file.
 */

export const BLUEPRINT_FOLDERS = [
  "Correspondence Sent", "Correspondence Received", "Credit Report Pulls", "Financial Records", "Evidence", "Dispute Documentation",
] as const;
export type BlueprintFolder = (typeof BLUEPRINT_FOLDERS)[number];

export const OPERATOR_FOOTER = "Built from The Pro Se Litigation Blueprint. Educational system — not legal advice; confirm all local rules with your court before filing.";

export type OpExhibit = {
  id: number; exhibitLabel: string; fileName: string; category: string; folder: string; docDate: string | null; source: string | null;
  proves: string | null; statute: string | null; filingStatus: string; storedAs: string | null; parentId: number | null; subSeq: number;
  addendumSeq: number; series: string; createdAt: string;
};
export type OpViolation = { id: number; violationDate: string; defendant: string; statute: string; basis: string; solDeadline: string | null; solRule: string; exhibitId: number | null };
export type OpCall = { id: number; collectorName: string; phoneNumber: string | null; calledAt: string; summary: string };
export type OpDispute = { furnisher: string; gateOpen: boolean; furnisherMailed: boolean };
export type OpNote = { exhibitId: number; injury: "yes" | "no" | "unsure"; injuryNote: string | null; hintAccepted: boolean };

/** A suggested violation row: the user writes the specific basis before it is logged (Rule 2 / Rule 10). */
export type Hint = { statute: string; prompt: string };
export type Classification = { folder: BlueprintFolder; signal: string; hook: string; hint: Hint | null; injuryLikely: boolean };

const has = (s: string, re: RegExp) => re.test(s);

/** Section 6 — automatic classification table, by document signal. */
export function classify(x: Pick<OpExhibit, "fileName" | "category" | "proves" | "source" | "filingStatus" | "subSeq" | "parentId">): Classification {
  const t = `${x.fileName} ${x.proves ?? ""} ${x.source ?? ""}`.toLowerCase();
  if (x.subSeq > 0 || has(t, /green card|return receipt|certified (mail )?receipt|ps form 3811/))
    return { folder: "Dispute Documentation", signal: "Certified-mail receipt (sub-exhibit)", hook: "§ 1681i(a)(1)(A) 30-day clock; receipt filed as the C-1 style sub-exhibit", hint: null, injuryLikely: false };
  if (has(t, /verified|reinvestigation result|results of (your|the) (dispute|investigation)|dispute results/))
    return {
      folder: "Correspondence Received", signal: "Bureau result letter (\"verified as accurate\")", hook: "§ 1681i method-of-verification trigger; log a § 1681i(a) violation row",
      hint: { statute: "15 U.S.C. § 1681i(a)", prompt: "Which specific item was verified, and what proves it is inaccurate?" }, injuryLikely: false,
    };
  if (has(t, /adverse action|denial|denied|declined|application (was )?not approved|higher rate|rate increase/))
    return { folder: "Evidence", signal: "Adverse action / denial notice", hook: "Standing + actual damages (§ 8.4)", hint: null, injuryLikely: true };
  if (has(t, /validation|1692g|debt verification/))
    return { folder: "Correspondence Received", signal: "Collector validation letter", hook: "§ 1692g(a) completeness check", hint: null, injuryLikely: false };
  if (has(t, /settlement|paid in full|paid-in-full|satisfied/))
    return { folder: "Evidence", signal: "Settlement / paid-in-full letter", hook: "Exhibit A material; dual-purpose standing + damages (§ 8.4 Step 3)", hint: null, injuryLikely: true };
  if (has(t, /call notes?|phone call|voicemail|collection call/))
    return { folder: "Evidence", signal: "Collection call notes", hook: "FDCPA § 1692 rows — specifics, not impressions", hint: null, injuryLikely: false };
  if (x.category === "credit_reports" || x.category === "scores" || has(t, /credit report|experian|equifax|transunion|tri-?merge|annualcreditreport/))
    return { folder: "Credit Report Pulls", signal: "Credit report pull / screenshot", hook: "§ 1681e(b) accuracy; § 1681c reporting period", hint: null, injuryLikely: x.category === "scores" };
  if (x.category === "statements" || has(t, /bank statement|payment (proof|confirmation)|cancel+ed check|receipt of payment/))
    return { folder: "Financial Records", signal: "Bank statement / payment proof", hook: "Rebuts late marks (§ 8.4 Steps 1–2)", hint: null, injuryLikely: false };
  if (x.category === "disputes" || x.category === "tracking")
    return x.filingStatus === "received"
      ? { folder: "Correspondence Received", signal: "Letter received from the other side", hook: "Check the response against the dispute clock", hint: null, injuryLikely: false }
      : { folder: "Dispute Documentation", signal: "Dispute letter", hook: "§ 1681i(a)(1)(A) 30-day clock (attach the certified receipt as a sub-exhibit)", hint: null, injuryLikely: false };
  if (x.category === "responses")
    return { folder: "Correspondence Received", signal: "Creditor response", hook: "Check the response against the dispute clock", hint: null, injuryLikely: false };
  if (x.filingStatus === "served") return { folder: "Correspondence Sent", signal: "Document served on the other side", hook: "Attach proof of service as a sub-exhibit", hint: null, injuryLikely: false };
  return { folder: "Evidence", signal: "General evidence", hook: "State the specific fact and statute in \"what it proves\"", hint: null, injuryLikely: false };
}

/** Section 5 — the status model. Never "pending". */
export function statusLabel(x: Pick<OpExhibit, "filingStatus" | "parentId" | "subSeq" | "createdAt">) {
  const time = hhmm(x.createdAt);
  if (x.parentId && x.subSeq === 0) return `Addendum · Filed ${time}`;
  if (x.filingStatus === "served") return `Served · Filed ${time}`;
  if (x.filingStatus === "received") return `Received · Filed ${time}`;
  return `Filed ${time}`;
}
function hhmm(iso: string) {
  const m = /T(\d{2}):(\d{2})/.exec(iso) ?? / (\d{2}):(\d{2})/.exec(iso);
  return m ? `${m[1]}:${m[2]}` : "—";
}

/** Rule 2: "what it proves" must state the specific inaccuracy and the statute. */
export function provesProblem(proves: string | null, statute: string | null): string | null {
  const p = (proves ?? "").trim();
  if (!p) return "\"What it proves\" is empty.";
  if (p.length < 25 || /^(this (is|was) )?(inaccurate|incorrect|wrong|not mine|false|an error)\.?$/i.test(p)) return "\"What it proves\" is generic — state the specific fact.";
  if (!(statute ?? "").trim() && !/§|U\.S\.C|C\.F\.R|\bFCRA\b|\bFDCPA\b|\bFCBA\b|\bUCC\b|Reg(ulation)? Z/i.test(p)) return "No statute named for what it proves.";
  return null;
}

/** Rule 10: one violation per row. */
export function mergedViolation(v: Pick<OpViolation, "statute">) {
  const sections = v.statute.match(/§+\s*[\w.()-]+/g) ?? [];
  return sections.length > 1 || /;|\band\b|&/.test(v.statute);
}

/** Rule 7: contacts logged with specifics — number, time and what was said. */
export function callProblems(c: OpCall): string[] {
  const out: string[] = [];
  if (!(c.phoneNumber ?? "").trim()) out.push("no phone number");
  if (!/\d{1,2}:\d{2}/.test(c.calledAt)) out.push("no time of day");
  if (c.summary.trim().length < 30) out.push("summary too short to show what was said");
  return out;
}

export type RuleCheck = { rule: number; title: string; cite: string; tone: "ok" | "warn" | "info"; detail: string; items: string[]; link: string | null };

export type OperatorInput = {
  exhibits: OpExhibit[]; violations: OpViolation[]; calls: OpCall[]; disputes: OpDispute[]; notes: OpNote[];
  defendant: string | null; lastBackupAt: string | null; lastChangeAt: string | null;
};

/** Section 4 — the ten hardcoded Blueprint rules, checked against the live records. */
export function ruleChecks(d: OperatorInput): RuleCheck[] {
  const notes = new Map(d.notes.map((n) => [n.exhibitId, n]));
  const out: RuleCheck[] = [];
  const add = (rule: number, title: string, cite: string, items: string[], ok: string, warn: string, link: string | null, info = false) =>
    out.push({ rule, title, cite, tone: items.length ? "warn" : info ? "info" : "ok", detail: items.length ? warn : ok, items, link });

  const seqErrors = d.disputes.filter((x) => x.furnisherMailed && !x.gateOpen).map((x) => `${x.furnisher}: furnisher letter mailed before the bureau cycle was complete`);
  add(1, "Bureau-first sequencing", "Part 7.1", seqErrors,
    d.disputes.length ? "Every furnisher letter follows a completed bureau cycle." : "No disputes yet. The Dispute Center locks furnisher letters until the bureau cycle is complete.",
    "Sequencing error — a furnisher letter is in the record without the completed bureau cycle.", "/portal/disputes", !d.disputes.length);

  const vague = d.exhibits.flatMap((x) => { const p = provesProblem(x.proves, x.statute); return p ? [`${x.exhibitLabel} (${x.fileName}): ${p}`] : []; });
  add(2, "Be specific, not generic", "§ 6.1 Step 5", vague, "Every exhibit states the specific fact and statute it proves.", "Fill in \"what it proves\" with the specific inaccuracy and the statute.", "/portal/billing-error");

  const undated = d.exhibits.filter((x) => !x.storedAs || !/^\d{4}-\d{2}-\d{2}_/.test(x.storedAs) || !x.docDate).map((x) => `${x.exhibitLabel} (${x.fileName})`);
  add(3, "Date-first naming", "§ 8.3", undated, "Every exhibit is stored as YYYY-MM-DD_… so folders sort by date.", "Set the document date so the stored name starts with it.", "/portal/billing-error");

  const def = (d.defendant ?? "").trim().toLowerCase();
  const mixed = def
    ? [...new Set(d.violations.map((v) => v.defendant.trim()).filter((n) => n && !n.toLowerCase().includes(def) && !def.includes(n.toLowerCase())))].map((n) => `Violation row names "${n}", not "${d.defendant}"`)
    : d.exhibits.length || d.violations.length ? ["No defendant is set for this master folder"] : [];
  add(4, "One master folder per defendant", "§ 8.3", mixed, def ? `Everything in this folder is against ${d.defendant}.` : "Set the defendant when you file the first document.",
    "Never mix defendants' records — keep a separate master folder per defendant.", "/portal/billing-error", !def);

  const incomplete = d.exhibits.filter((x) => !(x.source ?? "").trim() || !x.docDate).map((x) => `${x.exhibitLabel}: ${!(x.source ?? "").trim() ? "no source" : "no date"}`);
  add(5, "Logs are living documents", "§ 8.3", incomplete, "All five evidence-log columns are filled as documents arrive.", "Fill the missing evidence-log columns now, not before filing.", "/portal/billing-error");

  const unasked = d.exhibits.filter((x) => !notes.has(x.id)).map((x) => `${x.exhibitLabel} (${x.fileName})${classify(x).injuryLikely ? " — likely yes" : ""}`);
  add(6, "Standing evidence = damages evidence", "§ 8.4 Step 3", unasked, "Every exhibit has been asked: does it also prove concrete injury?", "Answer for each exhibit: does it also prove concrete injury or actual damages?", null);

  const vagueCalls = d.calls.flatMap((c) => { const p = callProblems(c); return p.length ? [`${c.collectorName} · ${c.calledAt}: ${p.join(", ")}`] : []; });
  add(7, "Log contacts with specifics", "§ 8.4 Step 5", vagueCalls, d.calls.length ? "Every call note has the number, time and what was said." : "No calls logged yet.", "Add the number, time and exactly what was said.", "/portal/calls", !d.calls.length);

  const stale = !d.lastChangeAt ? [] : !d.lastBackupAt ? ["Never exported"] : d.lastBackupAt < d.lastChangeAt ? [`Last export ${d.lastBackupAt.slice(0, 16).replace("T", " ")}; records changed since`] : [];
  add(8, "Backup after every session", "§ 8.3", stale, d.lastBackupAt ? `Backed up ${d.lastBackupAt.slice(0, 16).replace("T", " ")} UTC.` : "Nothing to back up yet.", "Export the JSON backup — losing evidence mid-litigation is an entirely avoidable disaster.", null);

  const numbered = d.exhibits.filter((x) => x.series === "number").map((x) => x.exhibitLabel);
  out.push({
    rule: 9, title: "Exhibit discipline", cite: "§ 14.7 / § 18.5", tone: "info", items: [], link: "/portal/billing-error",
    detail: numbered.length
      ? `${numbered.length} deposition/trial exhibit(s). One continuous series; label the first page; four copies (witness, opposing counsel, court reporter, you); one combined PDF for remote.`
      : "Designations are never reused. For depositions: label the first page and bring four copies.",
  });

  const merged = d.violations.filter(mergedViolation).map((v) => `${v.violationDate} · ${v.statute}`);
  add(10, "Every violation = its own row", "§ 8.2", merged, "Each violation row carries one statute and its own deadline.", "Split rows that cite more than one statute — each gets its own clock and damages.", "/portal/billing-error");
  return out;
}

/** Section 7 — the output contract for one processed file. */
export function outputContract(x: OpExhibit, rows: OpViolation[], note: OpNote | undefined) {
  const c = classify(x);
  const v = rows.filter((r) => r.exhibitId === x.id);
  const injury = note ? (note.injury === "yes" ? `Yes${note.injuryNote ? ` — ${note.injuryNote}` : ""}` : note.injury === "no" ? "No" : "Unsure") : "[NOT ASKED]";
  return [
    `1. DESIGNATION: ${x.exhibitLabel}`,
    `2. STORED AS: ${x.storedAs ?? "[SET THE DOCUMENT DATE]"}`,
    `3. FOLDER: ${c.folder} (portal folder: ${x.folder}) — ${c.signal}`,
    `4. EVIDENCE LOG ROW: ${x.docDate ?? "[date]"} | ${x.fileName} | ${x.source?.trim() || "[source]"} | ${x.proves?.trim() || "[what it proves]"}${x.statute ? ` (${x.statute})` : ""} | ${x.folder}/${x.storedAs ?? x.fileName}`,
    `   Statute hook: ${c.hook}`,
    `   Also proves concrete injury / damages? ${injury}`,
    v.length
      ? `5. VIOLATION ROW(S): ${v.map((r) => `${r.violationDate} · ${r.defendant} · ${r.statute} · deadline ${r.solDeadline ?? "[enter]"} (${r.solRule})`).join("\n   ")}`
      : c.hint && !note?.hintAccepted ? `5. VIOLATION ROW: suggested — ${c.hint.statute}. ${c.hint.prompt}` : "5. VIOLATION ROW: none triggered",
    `6. STATUS: ${statusLabel(x)}`,
  ].join("\n");
}

/** Section 3 — the seven pipeline steps and whether each ran for this exhibit. */
export function pipeline(x: OpExhibit, rows: OpViolation[]) {
  const c = classify(x);
  return [
    { step: 1, label: "Date-first rename", done: !!x.storedAs && /^\d{4}-\d{2}-\d{2}_/.test(x.storedAs) },
    { step: 2, label: `Classify → ${c.folder}`, done: true },
    { step: 3, label: `Designate → ${x.exhibitLabel}`, done: true },
    { step: 4, label: "Log all five columns", done: !!x.docDate && !!x.source?.trim() && !!x.proves?.trim() },
    { step: 5, label: c.hint ? "Extract violations (suggested)" : "Extract violations", done: !c.hint || rows.some((r) => r.exhibitId === x.id) },
    { step: 6, label: `Timestamp → ${statusLabel(x)}`, done: true },
    { step: 7, label: "Append to the list of exhibits", done: true },
  ];
}
