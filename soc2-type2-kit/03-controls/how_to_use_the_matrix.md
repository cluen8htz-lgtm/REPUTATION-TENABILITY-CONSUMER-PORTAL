# How to Use the Control Matrix

- One row per control. `tsc_criterion` maps to the AICPA Trust Services Criteria
  (Common Criteria CC1.1–CC9.2, 2017 TSC with 2022 revision alignment).
- Fill `owner` with a real name and `status`: planned → implemented → operating → evidenced.
- `evidence_example` is where files go under `05-evidence/` — create one folder per
  control ID and drop artifacts there on the cadence in `frequency`.
- The auditor will sample from these folders across the **entire audit period** —
  consistency beats volume.
- Validate anytime: `python3 07-scripts/control_matrix_check.py 03-controls/control_matrix.csv`
