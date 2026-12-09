# How to Use the Control Matrix

- One row per control. `tsc_criterion` maps to the AICPA Trust Services Criteria
  (Common Criteria CC1.1–CC9.2, 2017 TSC with 2022 revision alignment).
- Fill `owner` with a real name and `status`: planned → implemented → operating → evidenced.
- `evidence_example` is where files go under `05-evidence/` — create one folder per
  control ID and drop artifacts there on the cadence in `frequency`.
- The auditor will sample from these folders across the **entire audit period** —
  consistency beats volume.
- Validate anytime: `python3 07-scripts/control_matrix_check.py 03-controls/control_matrix.csv`

## Gap tracker (`gap_tracker.csv`)

Every deficiency goes here, from readiness assessments, failed or missed control runs,
risk-register treatments, post-incident reviews and auditor findings. It is the
CC3.2, CC4.3 and CC7.4 evidence that gaps are tracked to closure.

- `gap_id`: G-001, G-002, … (never reuse an ID).
- `control_id`: the matrix row the gap affects.
- `source`: where the gap came from (readiness review, PIR, risk R-00x, auditor, …).
- `severity`: Critical / High / Medium / Low, with the same due-date rules as
  `04-risk-assessment/methodology.md` (Critical: immediately; High: 90 days;
  Medium: 180 days or formally accepted; Low: monitor).
- `status`: open → in_progress → closed, or accepted (accepted needs leadership
  sign-off; record who and when in `notes`).
- `closed_date` + `evidence_path`: fill both when closing. The auditor will check that
  the evidence proves the fix.

Review it quarterly alongside the risk register. Keep closed rows rather than
deleting them, because the history is evidence.
