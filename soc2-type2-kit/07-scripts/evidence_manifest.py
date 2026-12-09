#!/usr/bin/env python3
"""Generate 05-evidence/manifest.csv: sha256, size, mtime for every evidence file.
Run monthly and commit the manifest - the hash chain is your integrity proof."""
import os, csv, hashlib, datetime

EVIDENCE_DIR = os.path.join(os.path.dirname(__file__), "..", "05-evidence")
OUT = os.path.join(EVIDENCE_DIR, "manifest.csv")

def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

rows = []
for dirpath, _, files in os.walk(EVIDENCE_DIR):
    for fn in sorted(files):
        if fn == "manifest.csv":
            continue
        fp = os.path.join(dirpath, fn)
        rel = os.path.relpath(fp, EVIDENCE_DIR)
        st = os.stat(fp)
        rows.append([rel, st.st_size, datetime.datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"), sha256(fp)])

with open(OUT, "w", newline="") as f:
    csv.writer(f).writerows([["path", "size_bytes", "modified", "sha256"], *rows])
print(f"manifest.csv written with {len(rows)} evidence files")
