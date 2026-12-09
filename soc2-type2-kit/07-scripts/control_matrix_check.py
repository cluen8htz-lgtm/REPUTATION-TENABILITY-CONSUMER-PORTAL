#!/usr/bin/env python3
"""Validate the control matrix: required columns, unique IDs, TSC format."""
import csv, sys, re

REQUIRED = ["control_id", "tsc_criterion", "control_title", "control_description",
            "frequency", "evidence_example", "owner", "status"]

def main(path):
    with open(path, newline="") as f:
        rows = list(csv.DictReader(f))
    errors = []
    cols = rows[0].keys() if rows else []
    for c in REQUIRED:
        if c not in cols:
            errors.append(f"missing column: {c}")
    seen = set()
    for i, r in enumerate(rows, start=2):
        cid = r.get("control_id", "").strip()
        if not cid:
            errors.append(f"row {i}: empty control_id")
        elif cid in seen:
            errors.append(f"row {i}: duplicate control_id {cid}")
        seen.add(cid)
        if not re.match(r"^CC\d(\.\d)?$", r.get("tsc_criterion", "").strip()):
            errors.append(f"row {i}: bad tsc_criterion '{r.get('tsc_criterion')}'")
        if r.get("status", "").strip() not in {"planned", "implemented", "operating", "evidenced"}:
            errors.append(f"row {i}: status must be planned|implemented|operating|evidenced")
    if errors:
        print("ERRORS:"); [print(" -", e) for e in errors]; sys.exit(1)
    print(f"OK: {len(rows)} controls valid")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "../03-controls/control_matrix.csv")
