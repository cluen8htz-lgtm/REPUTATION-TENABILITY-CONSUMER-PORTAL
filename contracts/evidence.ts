/**
 * evidence.ts — Exhibit & evidence engine rules (pure; shared by server and browser; unit-tested).
 *
 *   - Two continuous exhibit series that are never reused: letters (complaint: Exhibit A, B … Z, AA)
 *     and numbers (deposition/trial: Exhibit 1, 2, 3). Addenda attach to a parent: Exhibit C-A1, C-A2.
 *   - Date-first stored names: YYYY-MM-DD_ExhibitC_<folder>_<original name>, so folders sort by date.
 *   - Every exhibit is "Filed" the instant it is received; later it can be marked Served or Received.
 *     There is no "pending" filing state.
 *   - Violation log rows carry their own limitation-period estimate.
 */

export const FILING_STATUSES = ["filed", "served", "received"] as const;
export type FilingStatus = (typeof FILING_STATUSES)[number];
export const FILING_STATUS_LABEL: Record<FilingStatus, string> = { filed: "Filed", served: "Served on defendant", received: "Received from defendant" };

/** "10:22 AM" — the time an exhibit was filed, in the viewer's locale. */
export const filedAt = (d: string | Date) => new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export const EXHIBIT_SERIES = ["letter", "number"] as const;
export type ExhibitSeries = (typeof EXHIBIT_SERIES)[number];

/** 0-based index of a lettered top-level label ("Exhibit A" → 0, "Exhibit AA" → 26); null for anything else. */
export function letterIndex(label: string): number | null {
  const m = /^Exhibit ([A-Z]+)$/.exec(label.trim());
  if (!m) return null;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Number of a numbered top-level label ("Exhibit 7" → 7); null for anything else. */
export function numberIndex(label: string): number | null {
  const m = /^Exhibit (\d+)$/.exec(label.trim());
  return m ? Number(m[1]) : null;
}

export const numberLabel = (n: number) => `Exhibit ${n}`;
export const addendumLabel = (parentLabel: string, n: number) => `${parentLabel}-A${n}`;

/** "2026-03-14_ExhibitC_Exhibits-Periodic-Statements_june_statement.pdf" */
export function datedFileName(date: string, label: string, folder: string, fileName: string): string {
  const slug = (s: string) => s.replace(/[^\w.-]+/g, "-").replace(/[-_]{2,}/g, (m) => m[0]).replace(/-+\./g, ".").replace(/^[-_]+|[-_]+$/g, "");
  return [date, slug(label.replace(/\s+/g, "")), slug(folder), slug(fileName.replace(/\s+/g, "_"))].filter(Boolean).join("_").slice(0, 500);
}

export function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const out = new Date(Date.UTC(y + years, m - 1, d));
  if (out.getUTCDate() !== d) out.setUTCDate(0); // Feb 29 → Feb 28
  return out.toISOString().slice(0, 10);
}

export type SolEstimate = { deadline: string | null; rule: string };

export const NO_PRIVATE_CLAIM_RULE =
  "No private right of action (15 U.S.C. § 1681s-2(c)–(d)): regulators enforce § 1681s-2(a). Evidence for a CFPB complaint; no suit deadline.";

/** True when every statute named is a § 1681s-2(a) furnisher duty (or its Reg V rule), which consumers cannot sue on. */
export function noPrivateClaim(statute: string): boolean {
  if (!/1681s-2\(a\)/.test(statute)) return false;
  if (/1681s-2\((?!a\))|1681s-2\(a\)[^;]*?,\s*\(b\)/.test(statute)) return false; // § 1681s-2(b) is also named
  const rest = statute.replace(/(15 U\.S\.C\. )?§+\s*1681s-2\(a\)[\w()–-]*/g, "").replace(/(12 C\.F\.R\. )?§+\s*1022\.4[23][\w()]*/g, "");
  return !/1681|1692|16(66|40|37|32)|FCRA|FDCPA|FCBA|TILA|559|1788|Rosenthal|FCCPA/i.test(rest);
}

/**
 * Estimated limitation deadline for one violation. Where several statutes are named, the earliest wins.
 * Estimates only: tolling, arbitration clauses and state law can change them.
 */
export function solDeadline(input: { statute: string; violationDate: string; discoveryDate?: string | null }): SolEstimate {
  const s = input.statute;
  if (noPrivateClaim(s)) return { deadline: null, rule: NO_PRIVATE_CLAIM_RULE };
  const found: SolEstimate[] = [];
  if (/1681|FCRA|fair credit reporting/i.test(s)) {
    const fromDiscovery = addYears(input.discoveryDate || input.violationDate, 2);
    const cap = addYears(input.violationDate, 5);
    found.push({ deadline: fromDiscovery < cap ? fromDiscovery : cap, rule: "FCRA §1681p: 2 years from discovery, never more than 5 years from the violation" });
  }
  if (/1692|FDCPA|fair debt/i.test(s)) found.push({ deadline: addYears(input.violationDate, 1), rule: "FDCPA §1692k(d): 1 year from the violation" });
  if (/16(66|40|37|32)|FCBA|TILA|truth in lending|fair credit billing/i.test(s)) found.push({ deadline: addYears(input.violationDate, 1), rule: "TILA/FCBA §1640(e): 1 year from the violation" });
  if (!found.length) return { deadline: null, rule: "No built-in rule for this statute. Enter the deadline yourself." };
  return found.reduce((a, b) => (b.deadline! < a.deadline! ? b : a));
}

export type ListExhibit = { id: number; exhibitLabel: string; fileName: string; folder: string; docDate: string | null; parentId: number | null; series: string };

/** Sort key: letters by letter index, then numbers, addenda right after their parent. */
function order(e: ListExhibit): number {
  const li = letterIndex(e.exhibitLabel);
  if (li !== null) return li;
  const ni = numberIndex(e.exhibitLabel);
  return ni !== null ? 1_000_000 + ni : 2_000_000;
}

/** Complaint-ready "LIST OF EXHIBITS" block. */
export function listOfExhibits(caseInfo: { matter?: string | null; defendant?: string | null }, exhibits: ListExhibit[]): string {
  const top = exhibits.filter((e) => !e.parentId).sort((a, b) => order(a) - order(b));
  const lines = ["LIST OF EXHIBITS", `Case: ${caseInfo.matter || "(matter name)"}`, `Defendant: ${caseInfo.defendant || "(defendant)"}`, ""];
  for (const e of top) {
    lines.push(`${e.exhibitLabel}: ${e.fileName} (${e.folder}${e.docDate ? `, dated ${e.docDate}` : ""})`);
    const subs = exhibits.filter((x) => x.parentId === e.id).sort((a, b) => a.exhibitLabel.localeCompare(b.exhibitLabel, "en", { numeric: true }));
    for (const s of subs) lines.push(`    ${s.exhibitLabel} (${/-A\d+$/.test(s.exhibitLabel) ? "addendum" : "sub-exhibit"}): ${s.fileName}${s.docDate ? `, dated ${s.docDate}` : ""}`);
  }
  if (!top.length) lines.push("(no exhibits filed yet)");
  return lines.join("\n");
}
