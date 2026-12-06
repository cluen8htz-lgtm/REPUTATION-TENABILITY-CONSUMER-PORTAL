"""
refresh-part1.py — brings docs/Attorney-Review-Packet.docx (Part 1) up to date with the code.

    npx tsx scripts/review/extract-part1.ts > part1.json
    python3 scripts/review/refresh-part1.py part1.json docs/Attorney-Review-Packet.docx

Part 1 was laid out by hand in November 2026, so this script edits it in place rather than rebuilding it: each rule
table's "Text as used" cell is replaced with the current text, and every change is listed (before / after) in a
"Changes since the November 2026 edition" table near the top, so counsel can see exactly what moved. Decision / notes
cells are never touched. Running it twice changes nothing the second time.
"""
import json
import re
import sys
from docx import Document
from docx.shared import Pt, RGBColor

src, path = sys.argv[1], sys.argv[2]
data = json.load(open(src, encoding="utf-8"))
doc = Document(path)

FIELD = {"Statute": "statute", "When it fires": "condition", "Annotation": "annotation", "Mark on statement": "mark"}
DEADLINE_KEY = {
    "Creditor acknowledgment": "acknowledgeDays",
    "Resolution, max two billing cycles": "resolveMaxDays",
    "Consumer dispute window": "disputeWindowDays",
    "Credit-balance refund": "creditBalanceRefundDays",
    "Pre-arbitration cure period": "preArbCureDays",
}
WHY = {
    "FCBA-008": "Legal review Part 2, finding 6: Krieger removed as authority for carried-forward balances (portal PR #34).",
    "REPO-001": "Part 2, finding 8: California section added (portal PR #37).",
    "REPO-002": "Part 2, finding 8: California section added (portal PR #37).",
    "REPO-003": "Part 2, finding 8: California sections added (portal PR #37).",
    "REPO-004": "Part 2, finding 8: Florida § 679.615 and California sections added (portal PR #37).",
    "REPO-005": "Part 2, finding 8: model cite corrected to 9-609(b)(2); California section added (portal PR #37).",
    "REPO-007": "Part 2, finding 8: California section added (portal PR #37).",
}


def set_text(cell, text):
    """Replace a cell's text, keeping the first run's formatting."""
    p = cell.paragraphs[0]
    runs = p.runs
    if runs:
        runs[0].text = text
        for r in runs[1:]:
            r.text = ""
    else:
        p.add_run(text)
    for extra in cell.paragraphs[1:]:
        extra._element.getparent().remove(extra._element)


# Map each rule heading to its table (the table that follows the heading in the body).
body = doc.element.body
tables_by_id, deadline_table = {}, None
current = None
for el in body.iterchildren():
    tag = el.tag.split("}")[1]
    if tag == "p":
        txt = "".join(t.text or "" for t in el.iter() if t.tag.endswith("}t"))
        m = re.match(r"^(FCBA-\d{3}|REPO-\d{3}) — ", txt)
        current = m.group(1) if m else ("DEADLINES" if txt.startswith("Deadlines the portal computes") else (None if txt.strip() else current))
    elif tag == "tbl" and current:
        tbl = next(t for t in doc.tables if t._tbl is el)
        if current == "DEADLINES":
            deadline_table = tbl
        else:
            tables_by_id[current] = tbl
        current = None

rules = {r["id"]: r for r in data["fcba"] + data["repo"]}
missing = sorted(set(rules) - set(tables_by_id))
assert not missing, f"no table found for {missing}"

changes = []
for rid, tbl in tables_by_id.items():
    rule = rules[rid]
    for row in tbl.rows[1:]:
        key = FIELD.get(row.cells[0].text.strip())
        if not key:
            continue
        before, after = row.cells[1].text, rule[key]
        if before != after:
            set_text(row.cells[1], after)
            changes.append((rid, row.cells[0].text.strip(), before, after, WHY.get(rid, "Changed in the code since November 2026.")))

if deadline_table is not None:
    for row in deadline_table.rows[1:]:
        label = row.cells[0].text
        key = next((v for k, v in DEADLINE_KEY.items() if label.startswith(k)), None)
        if key and row.cells[1].text.strip() != str(data["deadlines"][key]):
            before = row.cells[1].text
            set_text(row.cells[1], str(data["deadlines"][key]))
            changes.append(("Deadlines", label, before, str(data["deadlines"][key]), "Changed in the code since November 2026."))

# Date line.
for p in doc.paragraphs:
    if p.text.startswith("Prepared for review by a licensed attorney · November 2026"):
        if "revised" not in p.text:
            set_text(type("C", (), {"paragraphs": [p]})(), p.text + " (revised 2026-12-06: see 'Changes since the November 2026 edition')")
        break

# Changes section (replace an earlier one if present, so re-runs stay idempotent).
anchor = next(p for p in doc.paragraphs if p.text.startswith("1. Priority questions for counsel"))
old = None
for p in doc.paragraphs:
    if p.text == "Changes since the November 2026 edition":
        old = p
prior = []
if old is not None:
    # Keep the rows of the earlier changes table (their "before" text is no longer in the rule tables), then remove the
    # old heading, intro and table up to the anchor.
    el = old._element
    while el is not None and el is not anchor._element:
        if el.tag.endswith("}tbl"):
            tbl = next(t for t in doc.tables if t._tbl is el)
            prior = [tuple(c.text for c in r.cells) for r in tbl.rows[1:]]
        nxt = el.getnext()
        el.getparent().remove(el)
        el = nxt
# Merge: an earlier row keeps its original "before"; a new change to the same field updates "now" and "why".
merged = {(r[0], r[1]): list(r) for r in prior}
for rid, field, before, after, why in changes:
    if (rid, field) in merged:
        merged[(rid, field)][3:] = [after, why]
    else:
        merged[(rid, field)] = [rid, field, before, after, why]
changes_all = [tuple(v) for v in merged.values() if v[2] != v[3]]

if changes_all:
    h = doc.add_heading("Changes since the November 2026 edition", level=1)
    intro = doc.add_paragraph()
    r = intro.add_run(
        "These rule texts changed in the portal after the November 2026 edition, mostly as follow-ups to the Part 2 pre-check. "
        "The rule tables below now show the current text. Each change is listed here so you can approve or revise it; it is "
        "not legal advice.")
    r.italic = True
    rows = changes_all
    t = doc.add_table(rows=1, cols=5)
    t.style = "Table Grid"
    for i, hd in enumerate(["Rule", "Field", "Before (November 2026)", "Now (as used)", "Why"]):
        c = t.rows[0].cells[i]
        c.text = ""
        c.paragraphs[0].add_run(hd).bold = True
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ""
            run = cells[i].paragraphs[0].add_run(v)
            run.font.size = Pt(8.5)
            if i == 3:
                run.font.color.rgb = RGBColor(0x2E, 0x6B, 0x3A)
    spacer = doc.add_paragraph()
    for el in (h._element, intro._element, t._tbl, spacer._element):
        anchor._element.addprevious(el)

doc.save(path)
print(f"updated {path}: {len(changes)} change(s)")
for c in changes:
    print(" ", c[0], "·", c[1])
