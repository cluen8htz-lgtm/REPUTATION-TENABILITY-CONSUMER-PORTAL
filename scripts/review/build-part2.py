"""
build-part2.py — builds docs/Attorney-Review-Packet-Part-2.docx from the JSON that extract-part2.ts dumps.

    npx tsx scripts/review/extract-part2.ts > part2.json
    python3 scripts/review/build-part2.py part2.json docs/Attorney-Review-Packet-Part-2.docx

Every "Text as used" cell is copied from the code's output. The "Pre-check" column is a non-lawyer consistency check
written by the build assistant to save counsel time; it is not legal advice and decides nothing.
"""
import json
import re
import sys
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.shared import Pt, RGBColor, Cm

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding="utf-8"))

OK = "Consistent with the pre-check reading."
Q = "QUESTION"
W = "LIKELY WRONG"

# ── Priority findings (ranked) ────────────────────────────────────────────────
PRIORITY = [
    (W, "No private right of action under § 1681s-2(a)",
     "Dispute Center violation suggestions (furnisher silence after a direct dispute → § 1681s-2(a)(8)(E); "
     "(a)(7) notice; 1099 rows → § 1681s-2(a)(1)(A)); Metro 2 notice-demand and escalation letters reserve "
     "rights 'under §§ 1681n and 1681o'.",
     "15 U.S.C. § 1681s-2(c) and (d) limit enforcement of § 1681s-2(a) to government agencies. Logging these as "
     "violation rows with a limitation date, and reserving §§ 1681n/1681o rights for them, may tell clients they "
     "can sue on duties they cannot enforce. Consumer claims against furnishers generally run through § 1681s-2(b) "
     "after a dispute sent via a consumer reporting agency.",
     "Re-label (a)-duty rows as 'regulatory / complaint evidence (no private claim)', keep them out of the "
     "suit-deadline list, and limit §§ 1681n/1681o language to § 1681s-2(b) and bureau duties."),
    (W, "§ 1681s-2(a)(7): one notice covers later reporting; applies to financial institutions",
     "Metro 2 notice demand, Block 1: 'Each monthly Metro 2 transmission is a new furnishing that independently "
     "triggers the 30-day notice duty.' Dispute Center playbooks demand 'one notice per reporting event' and an "
     "(a)(7) notice from collection accounts.",
     "§ 1681s-2(a)(7)(A)(ii) lets the institution report additional negative information on the same account "
     "without a further notice once the first notice is given. The duty is placed on a 'financial institution "
     "that extends credit' to its 'customer', so demanding it from a debt buyer or collector may misapply it. "
     "Also see the § 1681s-2(c) point above.",
     "Remove the 'each monthly transmission' sentence and the 'one notice per reporting event' demands; limit "
     "(a)(7) demands to original creditors that are financial institutions; soften the Block 2 assertion that "
     "verification without the notice is per se unreasonable."),
    (W, "7-year reporting period counted without the 180 days",
     "Metro 2 audit flag 10 ('On record until … but DOFD + 7 years = …' → DEFECT) and the Intake clock "
     "'Negative reporting must end (estimate)' use DOFD + 7 years. The Dispute Center note already states DOFD + "
     "180 days + 7 years.",
     "§ 1681c(c)(1) starts the 7 years at the end of a 180-day period from the commencement of the delinquency. "
     "An 'on record until' date between DOFD + 7 years and DOFD + 7 years + 180 days is not a statutory violation, "
     "so flag 10 can report a false defect (the extracted sample shows exactly that).",
     "Use DOFD + 180 days + 7 years as the DEFECT threshold; show DOFD + 7 years only as 'typical bureau practice'."),
    (W, "'Tradeline reported at one bureau only' treated as a defect",
     "Metro 2 audit flag 3, cited 'CRRG § 2-2; 15 U.S.C. § 1681s-2(a)(2)'.",
     "Furnishing is voluntary and nothing in § 1681s-2(a)(2) requires reporting to every bureau. A one-bureau "
     "tradeline may be worth a question, not a statutory defect.",
     "Downgrade to an informational note, or remove."),
    (Q, "Case-law weight ignores the forum (state court vs. federal court vs. arbitration)",
     "Case-law bank, Doctrine 12: a decision of the circuit covering the case state is labelled 'Binding'.",
     "Federal circuit decisions bind federal courts in that circuit; Florida and California state courts deciding "
     "federal FCRA/FDCPA questions generally treat them as persuasive. Most collection suits are in state court, and "
     "nothing binds an arbitrator in the same way.",
     "Add the forum (state court / federal court / arbitration) to Intake and compute weight from it."),
    (Q, "Case citations",
     "Intake routing note: 'Vincent v. The Money Store, 736 F.3d 88 (2d Cir. 2013)' cited for assignee defenses. "
     "Pattern banks: 'Krieger v. Bank of America, N.A., 890 F.3d 429 (3d Cir. 2018)' (FCBA reasonable "
     "investigation); 'FTC staff opinion to Novak, 09-09-98' (payment history as the furnisher's own experience "
     "information / (a)(7)).",
     "Pre-check memory of Vincent is an FDCPA case about a creditor using a law firm's name, not TILA assignee "
     "liability (15 U.S.C. § 1641) — may be mismatched. Krieger appears correctly described for the FCBA bank "
     "(already marked [VERIFY]). The Novak opinion's date and holding could not be confirmed.",
     "Verify each; replace or remove Vincent if it does not support the proposition."),
    (Q, "1099-C treated as cancellation of the debt",
     "Dispute Center suggestion '1099-balance': 'reports a $… balance on a debt it cancelled by 1099-C'.",
     "Filing a 1099-C is an information return; courts are divided on whether it discharges the debt. Asserting "
     "cancellation as fact may overstate it.",
     "Reword to 'reports a balance after issuing a 1099-C dated …; ask whether the debt was discharged [VERIFY]'."),
    (Q, "UCC section numbering",
     "Intake and Proof of service cite 'UCC § 9-210(b): 14 days' and '§ 9-625(f): $500'.",
     "The 14-day period and $500 figure match the uniform text. Florida and California use their own numbering "
     "(Fla. Stat. § 679.210 / § 679.625; Cal. Com. Code § 9210 / § 9625).",
     "Add the state section next to the UCC section in FL/CA files."),
    (Q, "State conversion table entries from the workspace source",
     "Output contract and Template revision STATE CONVERSION NOTE rows (Stage 07 table).",
     "Pre-check could not confirm: the FCCPA '30-day pre-suit item' (already marked [VERIFY]); 'open book 4 "
     "(§ 337.2)' — CCP § 337.2 may concern leases, with book accounts elsewhere in § 337; 'Cal. Civ. Code § 2983.8 "
     "fees'. Small-claims caps ($8,000 FL; $12,500 CA natural person), § 559.77 (2 yr, $1k), Rosenthal (1 yr, $1k, "
     "original creditors), § 95.11 (5 yr written), CCP § 337 (4 yr written), § 339 (2 yr oral), § 725.01 and Civ. "
     "§ 1624 match the pre-check reading. Effective dates are absent from the source and are marked [VERIFY].",
     "Confirm or correct each row; supply effective dates."),
    (Q, "Default statute for an Answer template",
     "Template revision: a generic 'FDCPA' in an Answer becomes '15 U.S.C. § 1692e'.",
     "Many collection suits are brought by original creditors, who are generally not 'debt collectors' under the "
     "FDCPA; FCCPA § 559.72 (FL) or Rosenthal (CA) may fit better.",
     "Make the Answer default depend on the opponent's role from Intake."),
    (Q, "Template-revision and Output-contract clocks",
     "Fla. R. Civ. P. 1.070(j) (120 days to serve); Cal. Rules of Court 3.110(b) (60 days for proof of service); "
     "AAA Consumer Rules 14-day answering statement (marked [VERIFY]).",
     "Fla. R. Civ. P. 1.070(j) and Cal. R. Ct. 3.110(b) match the pre-check reading; the AAA period depends on the "
     "rules version in force.",
     "Confirm; replace the AAA line with the current rule."),
    (Q, "Unauthorized practice of law (new modules)",
     "Template revision now revises answers, complaints, motions and arbitration demands; the Output contract "
     "'ships' filings with a certificate-of-service and verification check.",
     "Part 1, item 1 asked whether the business may draft these at all; these modules widen that question.",
     "Decide whether filing types stay available to clients, become attorney-only, or are removed."),
    (Q, "Footer wording",
     f"Output contract footer: '{d['footers']['output']}'",
     "Unlike other modules, it does not say 'Reputation Tenability is not a law firm.'",
     "Add the not-a-law-firm sentence (Template revision already has it)."),
    (Q, "Call recording announcement (existing module, standing rule)",
     "Recorder greeting: 'This call is being recorded. If you do not agree to be recorded, please hang up now.'",
     "Florida (Fla. Stat. § 934.03) and California (Penal Code § 632) require all-party consent; whether continuing "
     "after the announcement is consent for every party should be confirmed.",
     "Confirm the wording or require an affirmative 'yes'."),
]

CLOCK_NOTES = [
    (r"1026\.13\(b\)", "60-day window runs from transmission of the first statement showing the error; the notice must be RECEIVED by then. " + OK),
    (r"1026\.13\(c\)\(1\)|1666\(a\)", OK),
    (r"1026\.13\(c\)\(2\)", OK),
    (r"1692g\(a\)\(3\)", "30 days from receipt of the validation notice. Reg F (12 C.F.R. § 1006.34) also defines the validation period. " + OK),
    (r"1692g\(b\)", OK),
    (r"1692k\(d\)", "One year from the violation (not discovery). " + OK),
    (r"1\.140\(a\)\(1\)", OK),
    (r"412\.20", OK),
    (r"9-210", "Uniform text: 14 days after receipt. State numbering: Fla. Stat. § 679.210; Cal. Com. Code § 9210."),
    (r"1681c\(a\)\(4\)", W + ": counts DOFD + 7 years; § 1681c(c)(1) adds the 180-day period (see priority finding 3)."),
    (r"1681i\(a\)\(1\)", "30 days from receipt; 45 when the consumer sends additional information during the 30 days. " + OK),
    (r"1681s-2\(a\)\(8\)\(E\)|1022\.43", "Matches the § 1681i(a)(1) period. Note: no private right of action for § 1681s-2(a) (priority finding 1)."),
    (r"772\.11", "Pre-suit written demand; 30 days to comply. " + OK),
    (r"1070\(j\)|1\.070\(j\)", OK),
    (r"3\.110", OK),
    (r"AAA", Q + ": depends on the AAA Consumer Rules version in force."),
    (r"SOL|limitation|Each violation carries", "Uses the violation row's own limitation date."),
    (r"local rule", "Left for the user; nothing to review."),
    (r"certificate of service", "Service on every party is required (Fla. R. Gen. Prac. & Jud. Admin. 2.516; CCP § 1010 et seq.). No date is computed; nothing to approve beyond the wording."),
    (r"certified mail|After day 45", "Strategy step, not a legal deadline; the day-45 point matches the § 1681i(a)(1)(B) outer limit."),
    (r"CFPB|follow-up|escalation|furnisher direct dispute|violation row", "Strategy step, not a legal deadline; see priority findings 1–2 for the (a)(7) framing."),
]

def clock_note(basis: str) -> str:
    for pat, note in CLOCK_NOTES:
        if re.search(pat, basis):
            return note
    return Q + ": no pre-check rule matched; please review."

def cite_note(cite: str, text: str = "") -> str:
    s = cite + " " + text
    if re.search(r"1681s-2\(a\)", s) and not re.search(r"1681s-2\(b\)", cite):
        if "one bureau" in text.lower() or "reported to" in text.lower():
            return W + ": no duty to report to every bureau (priority finding 4)."
        return Q + ": duty enforceable by agencies only (§ 1681s-2(c), (d)); fine as evidence, not as a client claim (priority finding 1)."
    if re.search(r"1681c\(a\)", cite) and "7 years" in text:
        return W + ": threshold omits the 180 days (priority finding 3)."
    if "CRRG" in cite and not re.search(r"U\.S\.C", cite):
        return Q + ": industry standard (CDIA CRRG), not law; section numbers should be checked against the edition in use."
    if re.search(r"1681i|1681e\(b\)|1681s-2\(b\)", cite):
        return OK
    if re.search(r"1681c\(c\)", cite):
        return OK + " (DOFD integrity under § 1681s-2(a)(5) is agency-enforced only.)"
    if re.search(r"1692f\(1\)", cite):
        return OK + " Applies only where the furnisher is an FDCPA debt collector."
    return Q + ": please review."

# ── Document ──────────────────────────────────────────────────────────────────
doc = Document()
st = doc.styles["Normal"]
st.font.name = "Calibri"
st.font.size = Pt(10)
for s in doc.sections:
    s.left_margin = s.right_margin = Cm(2)

def h(text, level=1):
    doc.add_heading(text, level=level)

def p(text, bold=False, italic=False, size=None):
    para = doc.add_paragraph()
    run = para.add_run(text)
    run.bold, run.italic = bold, italic
    if size:
        run.font.size = Pt(size)
    return para

def table(headers, rows, widths=None):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, hd in enumerate(headers):
        c = t.rows[0].cells[i]
        c.text = ""
        r = c.paragraphs[0].add_run(hd)
        r.bold = True
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ""
            txt = str(v)
            run = cells[i].paragraphs[0].add_run(txt)
            if txt.startswith(W):
                run.font.color.rgb = RGBColor(0x8A, 0x3D, 0x26)
                run.bold = True
            elif txt.startswith(Q):
                run.font.color.rgb = RGBColor(0x8A, 0x6A, 0x10)
    if widths:
        for row in t.rows:
            for i, wd in enumerate(widths):
                row.cells[i].width = Cm(wd)
    doc.add_paragraph()
    return t

doc.add_heading("REPUTATION TENABILITY CLIENT PORTAL", 0)
p("Legal Content Review Packet — Part 2: Workspace modules", bold=True, size=14)
p("Prepared for review by a licensed attorney · December 2026 · Supplements Part 1 (November 2026: billing-error and repossession rules)", italic=True)

h("How to use this packet")
p("Part 2 covers the modules added since Part 1: Intake, Metro 2 Audit, Dispute Center, Proof of Service clocks, "
  "Case-law bank, The Operator, Output contract and Template revision. Every 'Text as used' cell was generated by "
  "running the portal's own code (scripts/review/extract-part2.ts), so what you approve is what clients see. Sample "
  "facts in letters are fictitious and bracketed.")
p("The 'Pre-check' column is a consistency check written by the software build assistant to point you at likely "
  "problems. It is not legal advice and decides nothing. Items marked LIKELY WRONG are where the pre-check believes "
  "the output misstates the law; QUESTION items need your judgment. For each item, mark Decision: Approve, Revise "
  "(with tracked changes) or Remove. Please start with Section 1.")
p("Context (unchanged from Part 1): Reputation Tenability is a credit-repair and financial-consulting business, not "
  "a law firm, serving clients in Florida and California. The portal never sends anything automatically; every "
  "letter is approved by the client and the Output contract requires a truthfulness confirmation before anything "
  "is marked ready.")

h("1. Priority findings (ranked)")
table(["#", "Status", "Issue", "Where (text as used)", "Pre-check finding", "Proposed change", "Decision / notes"],
      [(i + 1, s, t, w, f, c, "") for i, (s, t, w, f, c) in enumerate(PRIORITY)], [0.7, 1.6, 2.6, 3.6, 4.2, 3.2, 2])

h("2. Deadlines and clocks shown to clients")
p("Sample start date 2026-12-01 (Intake DOFD sample 2020-01-15). Duplicates across FL/CA are listed once unless the rule differs.", italic=True)
seen, rows = set(), []
for c in d["clocks"]:
    key = (c["label"], re.sub(r"\d{4}-\d{2}-\d{2}", "", c["basis"]))
    if key in seen:
        continue
    seen.add(key)
    rows.append((c["module"], c["label"], c["date"], c["basis"], clock_note(c["basis"]), ""))
table(["Module", "Clock", "Sample date", "Basis (text as used)", "Pre-check", "Decision / notes"], rows, [2.6, 3, 1.8, 5, 3.6, 2])

h("3. Limitation estimates on violation rows")
table(["Statute on the row", "Estimate (from 2026-12-01)", "Rule text as used", "Pre-check", "Decision / notes"],
      [(s["statute"], s["deadline"], s["rule"],
        "§ 1681p: 2 yr from discovery / 5 yr from violation. " + OK if "1681p" in s["rule"] else
        "§ 1692k(d): 1 yr. " + OK if "1692k" in s["rule"] else
        "§ 1640(e): 1 yr; covers FCBA violations through § 1640(a). " + OK, "") for s in d["sol"]], [3, 2.4, 5, 5, 2])

h("4. Red flags, audit findings and violation suggestions")
p("Intake red flags (Stage 01 extraction sheets)", bold=True)
table(["Code", "Title", "Detail (sample)", "Cite as used", "Pre-check", "Decision / notes"],
      [(f["code"], f["title"], f["detail"], f["cite"], cite_note(f["cite"], f["title"]), "") for f in d["redFlags"]], [1.2, 3, 4, 3.2, 4, 2])
p("Metro 2 audit findings (sample tradelines)", bold=True)
table(["Flag", "Title", "Defect (sample)", "Cite as used", "Verdict", "Pre-check", "Decision / notes"],
      [(f["flag"], f["title"], f["defect"], f["cite"], f["verdict"], cite_note(f["cite"], f["title"] + " " + f["defect"]), "") for f in d["metro2Findings"]], [1, 2.6, 3.6, 2.8, 1.6, 3.6, 2])
p("Dispute Center — 1099 note and suggested violation rows", bold=True)
table(["Text as used", "Pre-check", "Decision / notes"], [(n, OK + " (this note already includes the 180 days)", "") for n in d["disputeNotes"]], [9, 6, 2])
table(["Key", "Statute", "Basis (sample)", "Pre-check", "Decision / notes"],
      [(s["key"], s["statute"], s["basis"], cite_note(s["statute"], s["basis"]), "") for s in d["disputeSuggestions"]], [1.8, 3.4, 5, 4.6, 2])

h("5. Case-law bank: binding-weight rule (Doctrine 12) and pattern banks")
p("Weight computed for a Florida case. See priority finding 5 on forum.", italic=True)
table(["Court level", "Circuit", "Court's state", "Label", "Note as shown", "Decision / notes"],
      [(w["level"], w["circuit"] or "—", w["entryState"] or "—", w["label"], w["note"], "") for w in d["caselaw"]["weights"]], [2.4, 1.4, 1.6, 1.8, 7.6, 2])
table(["Pattern bank", "Research topics as shown", "Decision / notes"],
      [(b["bank"], "\n".join(b["topics"]), "") for b in d["caselaw"]["patternBanks"]], [3, 12, 2])

h("6. State conversion notes (Output contract and Template revision)")
table(["Forum", "Letter note as used", "Filing note as used", "Decision / notes"],
      [(s["state"] or "(not set)", s["letter"], s["filing"], "") for s in d["stateNotes"]], [1.6, 7, 6, 2])

h("7. Output contract: THE CHIEF's gates (text shown when a gate fails)")
for g in d["outputGates"]:
    p(f"Document kind: {g['kind']}", bold=True)
    table(["Gate", "Failure text as used", "Decision / notes"], [(x["title"], x["failDetail"], "") for x in g["gates"]], [4, 11, 2])

h("8. Letter templates (sample output, word for word)")
for l in d["letters"]:
    p(l["title"], bold=True)
    para = doc.add_paragraph()
    run = para.add_run(l["text"])
    run.font.name = "Consolas"
    run.font.size = Pt(8.5)
    p("Decision / notes: ______________________________________________")

h("9. Sign-off")
table(["Reviewing attorney", "Bar number / state", "Date", "Approved for client use (all / with changes / not approved)"], [("", "", "", "")], [4, 4, 3, 6])

doc.save(out)
print("wrote", out)
