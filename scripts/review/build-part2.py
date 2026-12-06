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
C = "CHANGED — CONFIRM"

# ── Priority findings (ranked) ────────────────────────────────────────────────
PRIORITY = [
    (C, "No private right of action under § 1681s-2(a)",
     "Before (Part 2 draft): Dispute Center logged § 1681s-2(a)(7), (a)(8)(E) and (a)(1)(A) rows with a limitation date; "
     "letters reserved §§ 1681n/1681o generally. Now: a row naming only § 1681s-2(a) duties gets no suit deadline and the "
     "rule 'No private right of action (15 U.S.C. § 1681s-2(c)–(d)) … Evidence for a CFPB complaint'; Dispute Center "
     "labels those suggestions 'Evidence only — no private claim'; the §§ 1681n/1681o reservation is limited to "
     "§ 1681s-2(b). See Sections 3, 4 and 8.",
     "§ 1681s-2(c)–(d) limit enforcement of § 1681s-2(a) to government agencies; consumer claims against furnishers "
     "generally run through § 1681s-2(b) after a dispute sent via a consumer reporting agency.",
     "Changed in the portal on 2026-12-06 (portal PR #32). Confirm the approach and wording, or direct a different one."),
    (C, "§ 1681s-2(a)(7): one notice covers later reporting; applies to financial institutions",
     "Before: 'Each monthly Metro 2 transmission is a new furnishing that independently triggers the 30-day notice duty'; "
     "'one notice per reporting event'; (a)(7) demands sent to collectors; 'verification without the notice is a failure "
     "to conduct a reasonable investigation'. Now: those sentences are removed; the (a)(7) request goes only to original "
     "creditors ('if you are a financial institution that extended this credit'); collectors and debt buyers are asked "
     "for the original-creditor DOFD record; Block 2 asks the furnisher to identify the records reviewed. See Section 8.",
     "§ 1681s-2(a)(7)(A)(ii) lets the institution report additional negative information on the same account without a "
     "further notice; the duty falls on a 'financial institution that extends credit' to its customer.",
     "Changed on 2026-12-06 (portal PR #32, app PR #29). Confirm, or say if the (a)(7) request should be removed entirely."),
    (C, "7-year reporting period now includes the 180 days",
     "Before: Metro 2 flag 10 and the Intake clock used DOFD + 7 years. Now both use DOFD + 180 days + 7 years; the "
     "Intake clock adds 'bureaus often remove it earlier, at DOFD + 7 years'. See Sections 2 and 4.",
     "§ 1681c(c)(1) starts the 7 years at the end of a 180-day period from the commencement of the delinquency.",
     "Changed on 2026-12-06 (portal PR #32). Confirm."),
    (C, "'Tradeline reported at one bureau only' no longer treated as a defect",
     "Before: Metro 2 flag 3 marked a one-bureau tradeline as a DEFECT, cited 'CRRG § 2-2; 15 U.S.C. § 1681s-2(a)(2)'. "
     "Now: flag 3 is retired and never raised.",
     "Furnishing is voluntary; nothing in § 1681s-2(a)(2) requires reporting to every bureau.",
     "Changed on 2026-12-06 (portal PR #32). Confirm."),
    (C, "Case-law weight now depends on the forum (state court / federal court / arbitration)",
     "Before: Doctrine 12 labelled a decision of the circuit covering the case state 'Binding' wherever the case was. "
     "Now: Intake → Forum offers State court, Federal court and AAA arbitration. A controlling-circuit decision is "
     "Binding only in federal court and Persuasive in state court; the home state's appellate decisions bind its state "
     "courts [VERIFY when appellate districts conflict] and guide federal courts (a state supreme court is followed on "
     "state law); in arbitration nothing is labelled Binding. With the court system unset, only U.S. Supreme Court "
     "decisions are labelled Binding and the bank asks for the forum. See Section 5.",
     "Federal circuit decisions bind federal courts in that circuit; state courts deciding federal FCRA/FDCPA questions "
     "generally treat them as persuasive. Most collection suits are in state court.",
     "Changed on 2026-12-06 (portal forum-weight PR). Confirm the rules and the wording of each label."),
    (C, "Case citations",
     "Before: Intake cited 'Vincent v. The Money Store, 736 F.3d 88 (2d Cir. 2013)' for assignee defenses; FCBA-008 cited "
     "Krieger for carried-forward balances restarting the 60-day window; the furnisher letter said the FTC staff opinion to "
     "Novak (09-09-98) makes the furnisher carry the § 1681s-2(a)(7) notice duty. Now: the Intake note cites 15 U.S.C. § 1641 "
     "instead of Vincent; FCBA-008 cites the statute and Comment 13(b)(1)-2 [VERIFY], with no Krieger; the Krieger "
     "research topic describes the reinstated FCBA/TILA claims (no credit, no reasonable investigation; 60 days from the "
     "written notice) [VERIFY holding and pinpoints]; the Novak paragraph is removed from letters and from the research topic.",
     "Published summaries describe Vincent as an FDCPA false-name-exception case (§ 1692a(6)), not TILA assignee "
     "liability. Krieger reinstated FCBA/TILA claims for failure to credit or reasonably investigate. The Novak letter "
     "(to a savings bank, re § 603(d)) exists, but nothing found ties it to § 1681s-2(a)(7). The opinions themselves "
     "could not be opened from the build environment.",
     "Changed on 2026-12-06 (portal citation-fix PR). Confirm, and check the Krieger pinpoints and Comment 13(b)(1)-2."),
    (C, "1099-C no longer treated as cancellation of the debt",
     "Before: suggestion '1099-balance' said 'reports a $… balance on a debt it cancelled by 1099-C'; the note said the "
     "1099-C 'cancelled the debt'; a missing 1099 made the reporting 'unsubstantiated'. Now: 'reports a $… balance after "
     "issuing a 1099-C dated …; ask whether the debt was discharged [VERIFY]'; the note calls the 1099-C a tax filing whose "
     "effect is disputed; a missing 1099 'does not by itself make the charge-off or foreclosure reporting wrong'. See Section 4.",
     "Filing a 1099-C is an information return; courts are divided on whether it discharges the debt.",
     "Changed on 2026-12-06 (portal 1099/footer PR). Confirm."),
    (C, "UCC section numbering",
     "Before: Intake and Proof of Service cited only the model sections ('UCC § 9-210(b): 14 days', '§ 9-625(f): $500'); "
     "repossession rules cited Florida only. Now: the Intake clock adds Fla. Stat. § 679.210(2) or Cal. Com. Code § 9210(b) "
     "for the case state; the Proof of Service clock names both, plus Fla. Stat. § 679.625(6) [VERIFY subsection] and Cal. "
     "Com. Code § 9625(f); repossession rules add the Cal. Com. Code sections; the breach-of-the-peace rule's model cite is "
     "corrected to 9-609(b)(2) (Fla. Stat. § 679.609(2) [VERIFY paragraph]).",
     "Checked against the published statute text: Fla. Stat. § 679.210(2) and Cal. Com. Code § 9210(b) (14 days); "
     "§ 679.625 and § 9625(f) ($500). The Florida subsection numbers for the $500 and breach-of-the-peace rules were not "
     "confirmed.",
     "Changed on 2026-12-06 (portal UCC-numbering PR). Confirm the bracketed subsections."),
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
    (C, "Footer wording",
     f"Output contract footer now reads: '{d['footers']['output']}'",
     "It previously lacked 'Reputation Tenability is not a law firm.' Documents already shipped keep the footer they were "
     "frozen with.",
     "Changed on 2026-12-06 (portal 1099/footer PR). Confirm."),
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
    (r"9-210", C + ": state sections now shown (Fla. Stat. § 679.210(2); Cal. Com. Code § 9210(b)); see priority finding 8."),
    (r"1681c\(a\)\(4\)", C + ": now DOFD + 180 days + 7 years (§ 1681c(c)(1)); see priority finding 3."),
    (r"1681i\(a\)\(1\)", "30 days from receipt; 45 when the consumer sends additional information during the 30 days. " + OK),
    (r"1681s-2\(a\)\(8\)\(E\)|1022\.43", "Matches the § 1681i(a)(1) period. A missed furnisher deadline is now logged as evidence only (priority finding 1)."),
    (r"772\.11", "Pre-suit written demand; 30 days to comply. " + OK),
    (r"1070\(j\)|1\.070\(j\)", OK),
    (r"3\.110", OK),
    (r"AAA", Q + ": depends on the AAA Consumer Rules version in force."),
    (r"SOL|limitation|Each violation carries", "Uses the violation row's own limitation date."),
    (r"local rule", "Left for the user; nothing to review."),
    (r"certificate of service", "Service on every party is required (Fla. R. Gen. Prac. & Jud. Admin. 2.516; CCP § 1010 et seq.). No date is computed; nothing to approve beyond the wording."),
    (r"certified mail|After day 45", "Strategy step, not a legal deadline; the day-45 point matches the § 1681i(a)(1)(B) outer limit."),
    (r"CFPB|follow-up|escalation|furnisher direct dispute|violation row|records not produced", "Strategy step, not a legal deadline. Wording no longer hinges on the (a)(7) notice (priority finding 2)."),
]

def clock_note(basis: str) -> str:
    for pat, note in CLOCK_NOTES:
        if re.search(pat, basis):
            return note
    return Q + ": no pre-check rule matched; please review."

def cite_note(cite: str, text: str = "") -> str:
    s = cite + " " + text
    if re.search(r"1681s-2\(a\)", s) and not re.search(r"1681s-2\(b\)", cite):
        if text.startswith("Evidence only"):
            return C + ": labelled evidence only, no suit deadline (priority finding 1)."
        return "Cited as a standard, not as a client claim; § 1681s-2(a) is agency-enforced only (§ 1681s-2(c), (d))."
    if re.search(r"1681c\(a\)", cite) and "7 years" in text:
        return C + ": threshold is now DOFD + 180 days + 7 years (priority finding 3)."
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
            elif txt.startswith(C):
                run.font.color.rgb = RGBColor(0x2E, 0x6B, 0x3A)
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
p("Prepared for review by a licensed attorney · December 2026 (revised 2026-12-06) · Supplements Part 1 (November 2026: billing-error and repossession rules)", italic=True)

h("How to use this packet")
p("Part 2 covers the modules added since Part 1: Intake, Metro 2 Audit, Dispute Center, Proof of Service clocks, "
  "Case-law bank, The Operator, Output contract and Template revision. Every 'Text as used' cell was generated by "
  "running the portal's own code (scripts/review/extract-part2.ts), so what you approve is what clients see. Sample "
  "facts in letters are fictitious and bracketed.")
p("The 'Pre-check' column is a consistency check written by the software build assistant to point you at likely "
  "problems. It is not legal advice and decides nothing. Items marked LIKELY WRONG are where the pre-check believes "
  "the output misstates the law; QUESTION items need your judgment; CHANGED — CONFIRM items were already corrected in the portal and app on 2026-12-06 after the pre-check, before your review, and need your confirmation. For each item, mark Decision: Approve, Revise "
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
      [(s["statute"], s["deadline"] or "none (evidence only)", s["rule"],
        C + ": no private right of action; evidence only, no deadline (priority finding 1)." if s["deadline"] is None else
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
table(["Text as used", "Pre-check", "Decision / notes"], [(n, (C + ": 1099 wording revised (priority finding 7).") if "1099" in n else (OK + " (this note already includes the 180 days)"), "") for n in d["disputeNotes"]], [9, 6, 2])
table(["Key", "Statute", "Basis (sample)", "Pre-check", "Decision / notes"],
      [(s["key"], s["statute"], s["basis"], cite_note(s["statute"], s["basis"]), "") for s in d["disputeSuggestions"]], [1.8, 3.4, 5, 4.6, 2])

h("5. Case-law bank: binding-weight rule (Doctrine 12) and pattern banks")
p("Weight computed for a Florida case in each court system (Intake → Forum). See priority finding 5.", italic=True)
table(["Court level", "Circuit", "Court's state", "Client's forum", "Label", "Note as shown", "Decision / notes"],
      [(w["level"], w["circuit"] or "—", w["entryState"] or "—", w["forum"], w["label"], w["note"], "") for w in d["caselaw"]["weights"]], [2.2, 1.2, 1.4, 1.8, 2.2, 6.4, 2])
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
