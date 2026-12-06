import { describe, expect, it } from "vitest";
import { brackets, caseCitations, contractBlock, fullText, gates, ready, stateNote, type Context, type Deliverable } from "@contracts/output";

const ctx: Context = {
  exhibits: [
    { id: 5, exhibitLabel: "Exhibit D", fileName: "dispute.pdf", docDate: "2026-11-02", source: "Me", proves: "Dispute mailed to Experian under 15 U.S.C. § 1681i(a)", storedAs: "2026-11-02_ExhibitD_x.pdf", folder: "Exhibits - Disputes & Notices", createdAt: "2026-11-02T09:41:00.000Z", parentId: null },
    { id: 6, exhibitLabel: "Exhibit D-1", fileName: "green card.jpg", docDate: "2026-11-06", source: "USPS", proves: null, storedAs: null, folder: "x", createdAt: "2026-11-06T10:00:00.000Z", parentId: 5 },
  ],
  violations: [{ id: 9, violationDate: "2026-12-02", defendant: "Experian", statute: "15 U.S.C. § 1681i(a)", basis: "No reinvestigation result in 30 days", solDeadline: "2028-12-02", solRule: "FCRA 2 yr" }],
  precedents: [{ id: 3, caseName: "Alpha v. Bank", block: "PRECEDENT ATTACHED: Alpha v. Bank, 11th Cir. 2022, at 5 — \"x\"", problems: [] }],
  state: "FL",
  bankCases: ["Alpha v. Bank, N.A."],
};
const d = (o: Partial<Deliverable> = {}): Deliverable => ({
  id: 1, title: "Experian dispute", kind: "letter", body: "Under the FCRA, 15 U.S.C. § 1681i(a), see Alpha v. Bank, 100 F.4th 1, 5 (11th Cir. 2022).",
  source: null, exhibitId: 5, violationIds: [9], precedentIds: [3], nextStep: "File suit", nextDate: "2027-01-15", clockBasis: "§ 1681p", risk: "Bureau may claim it never received the dispute.",
  truthAttested: true, shippedAt: null, ...o,
});

describe("text audits", () => {
  it("finds brackets and case citations", () => {
    expect(brackets("Dear [NAME], on [DATE] and [NAME]")).toEqual(["[NAME]", "[DATE]"]);
    expect(caseCitations("See Smith v. Jones Bank, N.A., 123 F.4th 456 and Doe v. Roe, 5 So. 3d 10.")).toEqual(["Smith v. Jones Bank, N.A.", "Doe v. Roe"]);
  });
  it("writes the FL/CA state note for the statutes the text touches", () => {
    expect(stateNote("FDCPA § 1692e and a written contract", "letter", "FL").text).toMatch(/FCCPA[\s\S]*95\.11/);
    expect(stateNote("UCC 9-610 deficiency", "filing", "CA").text).toMatch(/2983\.2[\s\S]*415\.10/);
    expect(stateNote("x", "letter", "TX").applied).toBe(false);
    expect(stateNote("x", "letter", null).text).toMatch(/Intake/);
  });
});

describe("gates", () => {
  it("passes a complete deliverable and writes COMPLETE", () => {
    const g = gates(d(), ctx);
    expect(g.filter((x) => !x.ok)).toEqual([]);
    const block = contractBlock(d(), ctx);
    expect(block).toMatch(/STATUS: Filed as Exhibit D · 09:41/);
    expect(block).toMatch(/EXHIBITS AFFECTED: Exhibit D, Exhibit D-1/);
    expect(block).toMatch(/2026-12-02 \| Experian \| 15 U\.S\.C\. § 1681i\(a\)/);
    expect(block).toMatch(/PRECEDENT ATTACHED: Alpha v\. Bank/);
    expect(block).toMatch(/COMPLETE — Experian dispute filed as Exhibit D/);
    expect(fullText(d(), ctx)).toMatch(/^Under the FCRA[\s\S]*Evidence Log governs proof\. Reputation Tenability is not a law firm\.\n$/);
  });
  it("blocks unmatched citations, brackets, pending, missing filing and attestation", () => {
    const g = gates(d({ body: "See Ghost v. Nobody, 9 F.3d 9. Dear [NAME], status pending. [CITE-CHECK]", exhibitId: null, truthAttested: false, risk: "" }), ctx);
    const bad = g.filter((x) => !x.ok).map((x) => x.key);
    expect(bad).toEqual(expect.arrayContaining(["citations", "brackets", "pending", "filed", "risk", "truth"]));
    expect(g.find((x) => x.key === "citations")?.detail).toMatch(/Ghost v\. Nobody/);
    expect(ready(g)).toBe(false);
    expect(contractBlock(d({ exhibitId: null }), ctx)).toMatch(/^STATUS: Needs-user-input/m);
  });
  it("requires a precedent block for each cited case and kind-specific audits", () => {
    expect(gates(d({ precedentIds: [] }), ctx).find((x) => x.key === "citations")?.ok).toBe(false);
    const f = gates(d({ kind: "filing" }), ctx);
    expect(f.find((x) => x.key === "service")?.ok).toBe(false);
    expect(f.find((x) => x.key === "verification")?.ok).toBe(false);
    expect(gates(d({ kind: "affidavit", body: "Sworn to and subscribed before me" }), ctx).find((x) => x.key === "notary")?.ok).toBe(true);
    expect(gates(d({ nextDate: null }), ctx).find((x) => x.key === "clock")?.ok).toBe(false);
    const ev = { ...ctx, violations: [...ctx.violations, { id: 10, violationDate: "2026-12-02", defendant: "Bank", statute: "15 U.S.C. § 1681s-2(a)(7)", basis: "Evidence only", solDeadline: null, solRule: "No private right of action" }] };
    expect(gates(d({ violationIds: [9, 10] }), ev).find((x) => x.key === "clock")?.ok).toBe(true); // evidence-only row needs no deadline
  });
});
