/**
 * caselaw.ts — Case-law bank (workspace Stage 09, Agent 9). Pure rules shared by the website, the API and the app.
 *
 * - Every uploaded opinion is dissected once into the 8-part ingestion protocol and stored as a bank entry.
 * - The bank is append-only (Doctrine 11): once an entry is reviewed it is locked. A correction is a new entry
 *   that supersedes the old one; the old one stays in the bank, marked superseded.
 * - Review gate: the user reads each new entry once. Only reviewed, current entries can be retrieved or attached,
 *   and every quote needs a pinpoint, so no unmatched citation ships (check 4b).
 * - Binding weight is computed from the court and the case's state (Doctrine 12) — never typed in.
 * - Nothing here invents case law. The seeded pattern banks are research topics, not entries.
 */

export const STATUTES = ["fcra_e_b", "fcra_i", "fcra_s2b", "fcra_other", "fcba", "fdcpa", "ucc9", "standing", "other"] as const;
export type Statute = (typeof STATUTES)[number];
export const STATUTE_LABEL: Record<Statute, string> = {
  fcra_e_b: "FCRA § 1681e(b)",
  fcra_i: "FCRA § 1681i",
  fcra_s2b: "FCRA § 1681s-2(b)",
  fcra_other: "FCRA (other section)",
  fcba: "FCBA / Reg. Z § 1026.13",
  fdcpa: "FDCPA §§ 1692d–g",
  ucc9: "UCC Art. 9 (§§ 9-209–9-628; Fla. Stat. ch. 679; Cal. Com. Code div. 9)",
  standing: "Article III standing",
  other: "Other",
};

/** Element charts the holdings map onto (blueprint element charts, summarized). */
export const ELEMENTS: Record<Statute, string[]> = {
  fcra_e_b: ["Inaccurate information in the report", "CRA failed to follow reasonable procedures for maximum possible accuracy", "Injury / damages", "Causation"],
  fcra_i: ["Inaccurate or incomplete information", "Consumer disputed directly to the CRA", "CRA failed to reasonably reinvestigate", "Injury / damages"],
  fcra_s2b: ["Consumer disputed to a CRA", "CRA notified the furnisher (ACDV)", "Furnisher failed to reasonably investigate, report or correct", "Injury / damages"],
  fcra_other: ["Duty under the cited section", "Breach of the duty", "Injury / damages"],
  fcba: ["Billing error as defined (§ 1026.13(a))", "Written notice within 60 days at the designated address", "Creditor failed to acknowledge (30 days) or resolve (two cycles, max 90 days)", "Adverse collection or reporting while disputed", "Forfeiture / damages (§ 1666(e), § 1640)"],
  fdcpa: ["Consumer", "Debt collector", "Consumer debt", "Prohibited act (§ 1692d harassment, § 1692e false or misleading, § 1692f unfair, § 1692g validation)"],
  ucc9: ["Security interest and default", "Breach of the peace in repossession (§ 9-609)", "Defective notice (§§ 9-611, 9-613, 9-614)", "Commercially unreasonable disposition (§ 9-610)", "§ 9-210 request not answered", "Remedy (§ 9-625 / § 9-626)"],
  standing: ["Concrete injury", "Traceable to the defendant", "Redressable"],
  other: ["Element"],
};

export const TOPICS = [
  "reasonable_reinvestigation", "maximum_possible_accuracy", "billing_error_definition", "breach_of_peace",
  "commercial_reasonableness", "robosigning", "debt_validation", "standing",
] as const;
export type Topic = (typeof TOPICS)[number];
export const TOPIC_LABEL: Record<Topic, string> = {
  reasonable_reinvestigation: "Reasonable reinvestigation",
  maximum_possible_accuracy: "Maximum possible accuracy",
  billing_error_definition: "Billing error definition",
  breach_of_peace: "Breach of the peace",
  commercial_reasonableness: "Commercial reasonableness",
  robosigning: "Robosigning / affidavit defects",
  debt_validation: "Debt validation",
  standing: "Standing / concrete injury",
};

export const POSTURES = ["mtd", "msj", "trial", "appeal", "arbitration", "other"] as const;
export type Posture = (typeof POSTURES)[number];
export const POSTURE_LABEL: Record<Posture, string> = {
  mtd: "Motion to dismiss", msj: "Summary judgment", trial: "Trial", appeal: "Appeal", arbitration: "Arbitration award", other: "Other",
};

/** Court level. Weight (binding or persuasive) is computed from this plus the circuit or state. */
export const LEVELS = ["supreme", "circuit", "district", "magistrate", "state_high", "state_appellate", "state_trial", "other"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABEL: Record<Level, string> = {
  supreme: "U.S. Supreme Court",
  circuit: "U.S. Court of Appeals",
  district: "U.S. District Court",
  magistrate: "Magistrate judge (report / order)",
  state_high: "State supreme court",
  state_appellate: "State appellate court",
  state_trial: "State trial court",
  other: "Other / arbitration",
};

export const CIRCUITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "DC", "Fed"] as const;
export type Circuit = (typeof CIRCUITS)[number];

/** Federal circuit for each state and territory (28 U.S.C. § 41). */
export const STATE_CIRCUIT: Record<string, Circuit> = {
  ME: "1", MA: "1", NH: "1", RI: "1", PR: "1",
  CT: "2", NY: "2", VT: "2",
  DE: "3", NJ: "3", PA: "3", VI: "3",
  MD: "4", NC: "4", SC: "4", VA: "4", WV: "4",
  LA: "5", MS: "5", TX: "5",
  KY: "6", MI: "6", OH: "6", TN: "6",
  IL: "7", IN: "7", WI: "7",
  AR: "8", IA: "8", MN: "8", MO: "8", NE: "8", ND: "8", SD: "8",
  AK: "9", AZ: "9", CA: "9", HI: "9", ID: "9", MT: "9", NV: "9", OR: "9", WA: "9", GU: "9", MP: "9",
  CO: "10", KS: "10", NM: "10", OK: "10", UT: "10", WY: "10",
  AL: "11", FL: "11", GA: "11",
  DC: "DC",
};

export const SIDES = ["consumer", "defense"] as const;
export type Side = (typeof SIDES)[number];

export type Quote = { text: string; pinpoint: string; topic: Topic | null };

/** One bank entry: the 8-part dissection. */
export type Entry = {
  id: number;
  // 1. Cite-block
  caseName: string;
  citation: string; // reporter citation, e.g. "890 F.3d 429"
  court: string; // e.g. "3d Cir."
  year: number;
  judge: string | null;
  posture: Posture;
  level: Level;
  circuit: Circuit | null;
  state: string | null;
  // 2. Holding
  holding: string;
  // 3. Elements applied
  statutes: Statute[];
  elements: string[];
  issue: string;
  side: Side;
  // 4. Winning / losing facts
  winningFacts: string;
  losingFacts: string;
  // 5. Damages standard
  damages: string;
  // 6. Quotable language
  quotes: Quote[];
  // Review gate and append-only history
  reviewed: boolean;
  supersedesId: number | null;
  supersededById?: number | null;
};

export type Draft = Omit<Entry, "id" | "reviewed" | "supersedesId" | "supersededById">;

export const ENTRY_FOOTER =
  "Case-law bank entries are research notes entered by the user. Reputation Tenability is not a law firm and does not give legal advice. " +
  "Read every opinion in full and check every citation, quote and pinpoint against the official reporter before relying on it.";

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Short cite, e.g. "Krieger v. Bank of America, N.A., 890 F.3d 429 (3d Cir. 2018)". */
export function shortCite(e: Pick<Entry, "caseName" | "citation" | "court" | "year">) {
  return `${clean(e.caseName)}, ${clean(e.citation)} (${clean(e.court)} ${e.year})`;
}

/** What is still missing before the entry can be reviewed. Empty = complete. */
export function missingParts(d: Draft): string[] {
  const out: string[] = [];
  if (!clean(d.caseName)) out.push("1. Case name");
  if (!clean(d.citation)) out.push("1. Reporter citation");
  if (!clean(d.court)) out.push("1. Court");
  if (!d.year || d.year < 1789 || d.year > 2100) out.push("1. Year");
  if (d.level === "circuit" && !d.circuit) out.push("1. Which circuit");
  if ((d.level === "district" || d.level === "magistrate") && !d.circuit) out.push("1. Circuit the district sits in");
  if (d.level.startsWith("state_") && !clean(d.state)) out.push("1. State");
  if (!clean(d.holding)) out.push("2. Holding");
  if (!d.statutes.length) out.push("3. Statute");
  if (!d.elements.length) out.push("3. Elements applied");
  if (!clean(d.issue)) out.push("3. Issue");
  if (!clean(d.winningFacts) && !clean(d.losingFacts)) out.push("4. Winning or losing facts");
  if (!clean(d.damages)) out.push("5. Damages standard (write \"Not reached\" if none)");
  if (!d.quotes.length) out.push("6. At least one quote");
  d.quotes.forEach((q, i) => {
    if (!clean(q.text)) out.push(`6. Quote ${i + 1}: text`);
    if (!clean(q.pinpoint)) out.push(`6. Quote ${i + 1}: pinpoint page`);
  });
  return out;
}

/** Soft warnings that don't block review. */
export function warnings(d: Draft): string[] {
  const out: string[] = [];
  const sentences = clean(d.holding).split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
  if (sentences.length > 1) out.push("The holding should be one sentence — the rule of decision only.");
  if (!clean(d.judge)) out.push("No judge named in the cite-block.");
  if (d.level === "magistrate") out.push("A magistrate judge's report has weight only if the district judge adopted it — note that in the facts.");
  if (d.quotes.some((q) => q.pinpoint && !/\d/.test(q.pinpoint))) out.push("A pinpoint should be a page number, e.g. 435 or *4.");
  return out;
}

/** Which court system decides the case. Federal circuit decisions bind federal courts, not state courts. */
export type Forum = "state" | "federal" | "arbitration" | null;
export type Venue = { state: string | null; forum: Forum };
/** Intake's "forum" answer → court system (older "court" answers leave it unset). */
export function forumFromIntake(v: unknown): Forum {
  return v === "state_court" ? "state" : v === "federal_court" ? "federal" : v === "aaa" ? "arbitration" : null;
}
const venueOf = (v: string | Venue | null | undefined): Venue => (typeof v === "object" && v ? v : { state: (v as string | null | undefined) ?? null, forum: null });

/**
 * Doctrine 12: is this case binding in the court that decides the user's case? Weight depends on the court system:
 * a federal circuit binds federal courts in that circuit but only persuades state courts (most collection suits);
 * a state's appellate courts bind its own state courts and guide federal courts on that state's law; nothing binds
 * an arbitrator the way precedent binds a court. With the court system unset, nothing below the U.S. Supreme Court
 * is called binding.
 */
export function weight(e: Pick<Entry, "level" | "circuit" | "state">, where: string | Venue | null | undefined) {
  const { state, forum } = venueOf(where);
  const st = clean(state).toUpperCase() || null;
  const home = st ? STATE_CIRCUIT[st] ?? null : null;
  const controllingCircuit = e.circuit && home ? e.circuit === home : null;
  const sameState = !!st && clean(e.state).toUpperCase() === st;
  const SET = " Set the court system (state court, federal court or AAA arbitration) in Intake → Forum.";
  const ARB = "In arbitration no decision binds the arbitrator the way it binds a court; the arbitrator applies the governing law, so present this as authority on that law [VERIFY under the arbitration agreement and rules].";
  let binding = false;
  let label = "Persuasive";
  let note = "";
  switch (e.level) {
    case "supreme":
      if (forum === "arbitration") { label = "Governing law (arbitration)"; note = `U.S. Supreme Court — the last word on federal law. ${ARB}`; }
      else { binding = true; label = "Binding"; note = "U.S. Supreme Court — binds every court on federal law."; }
      break;
    case "circuit":
      if (!home) { note = "Set the case state in Intake to check the controlling circuit."; break; }
      if (!controllingCircuit) { note = `${ord(e.circuit!)} Circuit — outside the controlling circuit (${ord(home)}). Persuasive only.`; break; }
      if (forum === "federal") { binding = true; label = "Binding"; note = `${ord(e.circuit!)} Circuit — binds federal courts in ${st}.`; }
      else if (forum === "state") note = `${ord(e.circuit!)} Circuit — binds federal courts in ${st}, but ${st} state courts are not bound by federal circuit decisions, even on federal law. Persuasive only (often strongly).`;
      else if (forum === "arbitration") { label = "Persuasive (arbitration)"; note = `${ord(e.circuit!)} Circuit — controlling federal court for ${st}. ${ARB}`; }
      else { label = "Binding in federal court only"; note = `${ord(e.circuit!)} Circuit — binds federal courts in ${st}; persuasive only in ${st} state court.${SET}`; }
      break;
    case "district":
    case "magistrate":
      note = "Trial-level federal decisions bind no other court. Persuasive only.";
      if (home && e.circuit && !controllingCircuit) note += ` Outside the ${ord(home)} Circuit.`;
      break;
    case "state_high":
    case "state_appellate": {
      if (!st) { note = "Set the case state in Intake to check jurisdiction."; break; }
      const court = clean(e.state).toUpperCase() || "?";
      if (!sameState) { note = `Out-of-state court (${court}) — persuasive only.`; break; }
      const high = e.level === "state_high";
      if (forum === "state") {
        binding = true; label = "Binding";
        note = high ? `${st} supreme court — binds ${st} state courts; on federal questions, only the U.S. Supreme Court binds.`
          : `${st} appellate decision — binds ${st} trial courts [VERIFY when ${st} appellate districts conflict]; on federal questions, only the U.S. Supreme Court binds.`;
      } else if (forum === "federal") {
        if (high) { binding = true; label = "Binding on state-law questions"; note = `${st} supreme court — federal courts follow it on ${st} law; persuasive only on federal questions.`; }
        else note = `${st} appellate decision — federal courts treat it as strong evidence of ${st} law, not as binding; persuasive on federal questions.`;
      } else if (forum === "arbitration") { label = "Persuasive (arbitration)"; note = `${st} ${high ? "supreme court" : "appellate"} decision on ${st} law. ${ARB}`; }
      else { label = "Binding in state court only"; note = `${st} ${high ? "supreme court" : "appellate"} decision — binds ${st} state courts on ${st} law; guides federal courts on ${st} law.${SET}`; }
      break;
    }
    default:
      note = "Persuasive only.";
  }
  const outside = (e.level === "circuit" || e.level === "district" || e.level === "magistrate") ? controllingCircuit === false
    : e.level.startsWith("state_") ? !!st && !sameState : false;
  return { binding, controllingCircuit, outside, note, label, forum };
}

function ord(c: string) {
  if (c === "DC" || c === "Fed") return c === "DC" ? "D.C." : "Federal";
  const n = Number(c);
  return n === 1 ? "1st" : n === 2 ? "2d" : n === 3 ? "3d" : `${n}th`;
}

/** Part 8 — the one-line bank entry. */
export function bankEntryLine(e: Entry, caseState: string | Venue | null | undefined) {
  const w = weight(e, caseState);
  const q = e.quotes[0];
  return [
    clean(e.issue),
    e.statutes.map((s) => STATUTE_LABEL[s]).join("; "),
    `${clean(e.court)} ${e.year}`,
    clean(e.holding),
    q ? `"${clean(q.text)}" at ${clean(q.pinpoint)}` : "",
    e.elements.join("; "),
    `${w.label}${w.outside ? " — OUTSIDE controlling jurisdiction" : ""}`,
  ].join(" | ");
}

/** The full 8-part dissection as text (for sharing and printing). */
export function entryText(e: Entry, caseState: string | Venue | null | undefined) {
  const w = weight(e, caseState);
  const lines = [
    `ENTRY ${e.id}: ${shortCite(e)}${e.supersededById ? `  [SUPERSEDED by entry ${e.supersededById}]` : ""}${e.reviewed ? "" : "  [NOT YET REVIEWED]"}`,
    "",
    `1. CITE-BLOCK: ${LEVEL_LABEL[e.level]} · ${clean(e.court)} · ${e.year} · ${clean(e.citation)} · Judge: ${clean(e.judge) || "[not given]"} · Posture: ${POSTURE_LABEL[e.posture]}`,
    `2. HOLDING: ${clean(e.holding)}`,
    `3. ELEMENTS APPLIED (${e.statutes.map((s) => STATUTE_LABEL[s]).join("; ")}): ${e.elements.join("; ")}`,
    `   Issue: ${clean(e.issue)} · Favors: ${e.side === "consumer" ? "consumer" : "defense"}`,
    `4. WINNING FACTS: ${clean(e.winningFacts) || "—"}`,
    `   LOSING FACTS: ${clean(e.losingFacts) || "—"}`,
    `5. DAMAGES STANDARD: ${clean(e.damages)}`,
    "6. QUOTABLE LANGUAGE:",
    ...e.quotes.map((q) => `   "${clean(q.text)}" (at ${clean(q.pinpoint)})${q.topic ? ` [${TOPIC_LABEL[q.topic]}]` : ""}`),
    `7. WEIGHT: ${w.label}. ${w.note}`,
    `8. BANK ENTRY: ${bankEntryLine(e, caseState)}`,
    e.supersedesId ? `\nCorrects entry ${e.supersedesId} (append-only: the earlier entry is kept).` : "",
    "",
    ENTRY_FOOTER,
  ];
  return lines.filter((l, i) => l !== "" || i < 2 || lines[i - 1] !== "").join("\n").trim();
}

/** Only reviewed entries that nothing supersedes can be retrieved or attached. */
export function isCurrent(e: Entry) {
  return e.reviewed && !e.supersededById;
}

const LEVEL_RANK: Record<Level, number> = { supreme: 7, circuit: 6, state_high: 5, state_appellate: 4, district: 3, magistrate: 2, state_trial: 1, other: 0 };

function rank(e: Entry, topic: Topic | null) {
  const topicHit = topic && e.quotes.some((q) => q.topic === topic) ? 1 : 0;
  return [topicHit, LEVEL_RANK[e.level], e.elements.length, e.year];
}
function better(a: Entry, b: Entry, topic: Topic | null) {
  const ra = rank(a, topic), rb = rank(b, topic);
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i];
  return a.id > b.id;
}
function best(list: Entry[], topic: Topic | null) {
  return list.reduce<Entry | null>((acc, e) => (!acc || better(e, acc, topic) ? e : acc), null);
}

/** Retrieval: strongest binding, strongest persuasive and one defense-side case for a statute (and optional topic). */
export function retrieve(entries: Entry[], q: { statute: Statute; topic?: Topic | null }, caseState: string | Venue | null | undefined) {
  const topic = q.topic ?? null;
  const pool = entries.filter((e) => isCurrent(e) && e.statutes.includes(q.statute));
  const consumer = pool.filter((e) => e.side === "consumer");
  const binding = best(consumer.filter((e) => weight(e, caseState).binding), topic);
  const persuasive = best(consumer.filter((e) => !weight(e, caseState).binding && e.id !== binding?.id), topic);
  const defense = best(pool.filter((e) => e.side === "defense"), topic);
  const gaps: string[] = [];
  const what = `${STATUTE_LABEL[q.statute]}${topic ? ` · ${TOPIC_LABEL[topic]}` : ""}`;
  const v = venueOf(caseState);
  const forumWord = v.forum === "state" ? " state court" : v.forum === "federal" ? " federal court" : "";
  if (!binding) gaps.push(`No binding consumer-side case in the bank for ${what}${clean(v.state) ? ` in ${clean(v.state).toUpperCase()}${forumWord}` : ""}.`);
  if (!persuasive) gaps.push(`No persuasive consumer-side case in the bank for ${what}.`);
  if (!defense) gaps.push(`No defense-side case in the bank for ${what} — add one to anticipate the opposition.`);
  if (!clean(v.state)) gaps.push("Set the case state in Intake so binding weight can be checked (Doctrine 12).");
  else if (!v.forum) gaps.push("Set the court system in Intake (state court, federal court or AAA arbitration): which decisions bind depends on it (Doctrine 12).");
  return { binding, persuasive, defense, gaps };
}

/** Pick the quote to lift: the first one tagged with the topic, else the first one. */
export function pickQuote(e: Entry, topic: Topic | null | undefined) {
  return (topic && e.quotes.find((q) => q.topic === topic)) || e.quotes[0] || null;
}

export type ExhibitRef = { exhibitLabel: string; fileName: string; proves?: string | null };

/** Output contract extension: the block every deliverable citing case law must append. */
export function precedentBlock(e: Entry, quote: Quote, caseState: string | Venue | null | undefined, exhibit: ExhibitRef | null, because: string) {
  const w = weight(e, caseState);
  const cc = w.controllingCircuit === null ? (e.level === "supreme" ? "Y" : "N/A") : w.controllingCircuit ? "Y" : "N";
  const row = exhibit ? `${exhibit.exhibitLabel} (${exhibit.fileName})` : "[EVIDENCE LOG ROW NOT LINKED]";
  return [
    `PRECEDENT ATTACHED: ${clean(e.caseName)}, ${clean(e.court)} ${e.year}, at ${clean(quote.pinpoint)} — "${clean(quote.text)}"`,
    `WEIGHT: ${w.binding ? "binding" : "persuasive"}${w.forum ? ` in ${w.forum === "arbitration" ? "arbitration" : `${w.forum} court`}` : " (court system not set)"} — controlling circuit? ${cc}`,
    `USE HERE BECAUSE: ${clean(because) || "[ADD ONE LINE]"} — ${row}`,
  ].join("\n");
}

/** Check 4b: an attached precedent ships only if the entry is current and the quote has a pinpoint and an evidence row. */
export function attachmentProblems(e: Entry | null | undefined, quote: Quote | null | undefined, exhibitLinked: boolean, because: string) {
  const out: string[] = [];
  if (!e) return ["The bank entry was not found."];
  if (!e.reviewed) out.push("The entry hasn't been reviewed yet (review gate).");
  if (e.supersededById) out.push(`The entry is superseded by entry ${e.supersededById}; attach the current one.`);
  if (!quote) out.push("Pick a quote.");
  else if (!clean(quote.pinpoint)) out.push("The quote has no pinpoint.");
  if (!exhibitLinked) out.push("Link an Evidence Log row (exhibit).");
  if (!clean(because)) out.push("Write the \"use here because\" line.");
  return out;
}

/**
 * Seeded pattern banks (master v1.5 § 7B). These are research topics to find and upload cases for —
 * NOT bank entries and not citations. Krieger is named in the source; everything else is a topic.
 */
export const PATTERN_BANKS: { bank: string; statute: Statute; topics: { label: string; topic: Topic | null }[] }[] = [
  {
    bank: "Billing error / FCBA", statute: "fcba",
    topics: [
      { label: "Krieger v. Bank of America, N.A., 890 F.3d 429 (3d Cir. 2018) — reinstated FCBA/TILA claims where the bank neither credited a timely disputed charge nor reasonably investigated; the 60-day period ran from the written notice; the court also addressed timing after a charge was reinstated [VERIFY holding and pinpoints]", topic: "reasonable_reinvestigation" },
      { label: "Official Comment 13(b)(1)-2 / -3 — timing of the 60-day notice window", topic: "billing_error_definition" },
      { label: "§ 1666(e) forfeiture awards", topic: null },
    ],
  },
  {
    bank: "FCRA / Metro 2", statute: "fcra_s2b",
    topics: [
      { label: "Willful reinvestigation failures — verification without document review", topic: "reasonable_reinvestigation" },
      { label: "DOFD misreporting (§ 605(c) / § 1681c(c))", topic: "maximum_possible_accuracy" },
      { label: "e-OSCAR's limits as evidence of an unreasonable reinvestigation", topic: "reasonable_reinvestigation" },
      { label: "§ 1681s-2(b) duties after an ACDV", topic: "reasonable_reinvestigation" },
      { label: "§ 1681s-2(a)(7) 30-day negative-information notice (financial institutions; enforced by agencies only, § 1681s-2(c)–(d))", topic: null },
    ],
  },
  {
    bank: "FDCPA", statute: "fdcpa",
    topics: [
      { label: "Threats to sue on time-barred debt", topic: null },
      { label: "False amount or status representations (§ 1692e(2)(A))", topic: null },
      { label: "§ 1692g validation defects", topic: "debt_validation" },
    ],
  },
  {
    bank: "UCC / Repossession", statute: "ucc9",
    topics: [
      { label: "Breach of the peace in self-help repossession", topic: "breach_of_peace" },
      { label: "Commercial reasonableness of the disposition", topic: "commercial_reasonableness" },
      { label: "§ 9-210 non-response penalties", topic: null },
      { label: "Cerulean Productions, LLC v. Aramid Entertainment Fund Ltd., No. 2:09-cv-05926-SVW (C.D. Cal. 2009) — TRO entered and continued where the lender noticed sales without answering § 9210 accounting requests; the reasoning is the plaintiffs' brief, not a holding [VERIFY the TRO order on PACER]", topic: null },
      { label: "Parks v. CNAC-Joliet, Inc., 381 Ill. App. 3d 586, 886 N.E.2d 376 (2008) — a summary redemption schedule was not an accounting \"in reasonable detail\" (as described in the Cerulean brief) [VERIFY holding and pinpoints]", topic: null },
      { label: "Consumer-goods § 9-614 notice defects", topic: null },
    ],
  },
  {
    bank: "Standing / concrete injury", statute: "standing",
    topics: [
      { label: "Credit denial letters as concrete injury", topic: "standing" },
      { label: "Worse price or terms of credit as concrete injury", topic: "standing" },
    ],
  },
];

/** How many current entries cover each seeded topic. */
export function coverage(entries: Entry[]) {
  const live = entries.filter(isCurrent);
  return PATTERN_BANKS.map((b) => ({
    ...b,
    count: live.filter((e) => e.statutes.includes(b.statute)).length,
    topics: b.topics.map((t) => ({ ...t, count: t.topic ? live.filter((e) => e.statutes.includes(b.statute) && e.quotes.some((q) => q.topic === t.topic)).length : null })),
  }));
}
