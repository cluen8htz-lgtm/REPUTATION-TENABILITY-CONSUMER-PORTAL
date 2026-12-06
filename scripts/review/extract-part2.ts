/**
 * extract-part2.ts — dumps, word for word, the legal text the workspace modules show clients (clocks, red flags,
 * violation suggestions, letters, state-conversion rows, Output-contract gates, Template-revision clocks) as JSON for
 * the Attorney Review Packet Part 2. Sample facts are fictitious and marked; every string comes from contracts/.
 *   npx tsx scripts/review/extract-part2.ts > /tmp/part2.json
 */
import { clocks, redFlags } from "../../contracts/intake";
import { clocksOnDelivery } from "../../contracts/service";
import { solDeadline } from "../../contracts/evidence";
import { bureauLetter, crossCheck1099, escalationLetter, furnisherLetter, roundClock, suggestions, type Dispute, type Round } from "../../contracts/disputes";
import { bureauLetters, escalation, noticeDemandLetters, runFlags, type Tradeline } from "../../contracts/metro2";
import { PATTERN_BANKS, weight } from "../../contracts/caselaw";
import { gates, stateNote, OUTPUT_FOOTER, type Context, type Deliverable } from "../../contracts/output";
import { clocksFor, revise, TEMPLATE_KINDS, TEMPLATE_KIND_LABEL, TEMPLATE_FOOTER } from "../../contracts/template";

const D = "2026-12-01";
const consumer = { name: "[SAMPLE CLIENT]", address: "[SAMPLE ADDRESS]", ssnLast4: "0000" };

const intakeClocks = ["FL", "CA"].flatMap((state) => clocks({ state, statementDate: D, validationNotice: D, firstContact: D, suitServed: D, ucc9210Demand: D, dofd: "2020-01-15" })
  .map((c) => ({ module: `Intake (${state})`, ...c })));
const serviceTypes = ["fcba_billing_error", "fcra_bureau", "furnisher_direct", "ucc_9210", "fl_77211", "fdcpa_validation"] as const;
const serviceClocks = serviceTypes.flatMap((t) => clocksOnDelivery(t as never, D).map((c) => ({ module: `Proof of service (${t})`, label: c.label, date: c.deadline ?? "—", basis: c.basis })));
const sol = ["15 U.S.C. § 1681i(a)", "15 U.S.C. § 1692e", "15 U.S.C. § 1666(a)", "15 U.S.C. § 1681s-2(a)(7)"].map((statute) => ({ statute, ...solDeadline({ statute, violationDate: D, discoveryDate: D }) }));

const sheet = (values: Record<string, unknown>) => ({ id: 1, exhibitLabel: "Exhibit A", values, confirmed: true });
const flags = redFlags([
  sheet({ furnisher: "Sample Bank", accountLast4: "1111", accountStatus: "11", pastDue: 120 }),
  sheet({ furnisher: "Sample Bank", accountLast4: "2222", accountStatus: "97", chargeOffDate: "2021-05-01", dofd: "2021-08-01", dai: "2021-07-01" }),
  sheet({ collector: "Sample Collector", accountLast4: "3333", accountStatus: "93", dateOpened: "2022-01-01", dofd: "2021-01-01", originalAmount: 500, currentBalance: 900, disputed: true }),
] as never);

const dispute: Dispute = {
  id: 1, furnisher: "Sample Bank", accountLast4: "1111", playbook: "late_payments",
  items: [{ field: "Payment History Profile (18)", reported: "30 days late 03/2026", correct: "Current", why: "Bank statement shows on-time payment" }],
  reportPulledDate: "2026-10-01", form1099: "1099-C", form1099Date: "2025-01-10", form1099Amount: 900, reportedBalance: 900, dofd: "2025-06-01",
  furnisherAddress: "[FURNISHER ADDRESS]", acceptedKeys: [],
};
const r = (o: Partial<Round>): Round => ({ id: 1, kind: "bureau", bureau: "experian", approved: true, mailedDate: "2026-10-05", deliveredDate: "2026-10-08", extended: false, result: "verified", resultDate: "2026-11-01", noticesProduced: false, docsProduced: false, ...o });
const rounds: Round[] = [r({ id: 1, bureau: "experian" }), r({ id: 2, bureau: "equifax" }), r({ id: 3, bureau: "transunion" }), r({ id: 4, kind: "furnisher_direct", bureau: null, result: "no_response", resultDate: null })];
const disputeClocks = [rounds[0], r({ extended: true }), rounds[3]].map((x) => ({ module: `Dispute Center (${x.kind}${x.extended ? ", extended" : ""})`, label: "Response due", date: roundClock(x).deadline ?? "—", basis: roundClock(x).basis }));

const lines: Tradeline[] = [
  { id: 1, bureau: "experian", furnisher: "Sample Bank", accountRoot: "1111", role: "original_creditor", accountStatus: "11", paymentHistory: "2026-03:30, 2026-04:OK", currentBalance: 900, pastDue: 120, dofd: "2026-03-01", dateReported: "2026-10-01", onRecordUntil: "2033-06-01" },
  { id: 2, bureau: "equifax", furnisher: "Sample Collector", accountRoot: "2222", role: "collection_agency", accountStatus: "93", currentBalance: 900, dofd: null, dateOpened: "2024-01-01" },
] as Tradeline[];
const findings = runFlags(lines);

const ctx: Context = { exhibits: [], violations: [], precedents: [], state: "FL", bankCases: [] };
const del = (kind: Deliverable["kind"]): Deliverable => ({ id: 1, title: "Sample", kind, body: "See Sample v. Case, 1 F.4th 1. Dear [NAME], status pending.", source: null, exhibitId: null, violationIds: [], precedentIds: [], nextStep: null, nextDate: null, clockBasis: null, risk: null, truthAttested: false, shippedAt: null });

const stateRowsText = "FDCPA 1692 debt collector written contract statute of limitations UCC 9-610 repossession deficiency statute of frauds 2-201 small claims summons answer FCRA 1681";
const tpl = revise({
  original: "[Date]\nTo: [Creditor Name]\nRe: Account XXXX\n\nUnder the FCRA, this account is inaccurate. See Exhibit 1.\n\n[Your Name]", kind: "furnisher_dispute",
  facts: { today: D }, posture: "pre_suit", state: "FL", exhibits: [], selectedExhibitIds: [], priorExhibitIds: [], filedAsId: null, dispute: null, violations: [], startDate: D, rejected: [],
});

console.log(JSON.stringify({
  clocks: [...intakeClocks, ...serviceClocks, ...disputeClocks,
    ...TEMPLATE_KINDS.flatMap((k) => ["FL", "CA"].flatMap((st) => clocksFor(k, D, st, [{ id: 1, violationDate: D, defendant: "x", statute: "15 U.S.C. § 1681s-2(b)", basis: "x", solDeadline: "2028-12-01", solRule: "x" }]).map((c) => ({ module: `Template revision (${TEMPLATE_KIND_LABEL[k]}, ${st})`, ...c })))),
    ...escalation("2026-10-05").map((e) => ({ module: "Metro 2 audit (escalation calendar)", label: `Day ${e.day}`, date: e.date, basis: e.action }))],
  sol,
  redFlags: flags.map((f) => ({ code: f.code, title: f.title, detail: f.detail, cite: f.cite })),
  metro2Findings: findings.map((f) => ({ flag: f.flag, title: f.title, fields: f.fields, defect: f.defect, cite: f.cite, verdict: f.verdict })),
  disputeNotes: crossCheck1099(dispute).notes,
  disputeSuggestions: suggestions(dispute, rounds, "2026-12-01").map((s) => ({ key: s.key, statute: s.statute, basis: s.basis })),
  letters: [
    { title: "Dispute Center — bureau dispute letter", text: bureauLetter(dispute, rounds[0], consumer, ["Exhibit A — sample"], D) },
    { title: "Dispute Center — furnisher direct dispute letter", text: furnisherLetter(dispute, rounds[3], rounds, consumer, ["Exhibit A — sample"], D) },
    { title: "Dispute Center — furnisher escalation letter", text: escalationLetter(dispute, r({ id: 5, kind: "escalation", bureau: null }), rounds, consumer, ["Exhibit A — sample"], D) },
    ...noticeDemandLetters(lines, findings, consumer, D).map((l) => ({ title: `Metro 2 audit — furnisher dispute and records demand (to ${l.to})`, text: l.text })),
    ...bureauLetters(lines, findings, consumer, D).slice(0, 1).map((l) => ({ title: "Metro 2 audit — bureau dispute letter", text: l.text })),
    { title: "Template revision — sample output (furnisher dispute, FL)", text: tpl.text },
  ],
  caselaw: {
    patternBanks: PATTERN_BANKS.map((b) => ({ bank: b.bank, topics: b.topics.map((t) => t.label) })),
    weights: ([["supreme", null, null], ["circuit", "11", null], ["circuit", "9", null], ["district", "11", null], ["state_high", null, "FL"], ["state_appellate", null, "FL"], ["state_appellate", null, "CA"]] as const)
      .flatMap(([level, circuit, state]) => (["state", "federal", "arbitration", null] as const).map((forum) =>
        ({ level, circuit, entryState: state, caseState: "FL", ...weight({ level, circuit: circuit as never, state }, { state: "FL", forum }), forum: forum ?? "(not set)" }))),
  },
  stateNotes: ["FL", "CA", "TX", null].map((st) => ({ state: st, letter: stateNote(stateRowsText, "letter", st).text, filing: stateNote("summons answer", "filing", st).text })),
  outputGates: (["letter", "filing", "affidavit"] as const).map((k) => ({ kind: k, gates: gates(del(k), ctx).map((g) => ({ title: g.title, failDetail: g.detail })) })),
  footers: { output: OUTPUT_FOOTER, template: TEMPLATE_FOOTER },
}, null, 2));
