# SOC 2 Type II Starter Kit

An open, repo-based SOC 2 **readiness** program: policy templates, a control matrix
mapped to the AICPA Trust Services Criteria (TSC), a risk assessment kit, an evidence
calendar, and scripts that generate your evidence manifest and validate the matrix.

## Honest scope — read first

**No repository can perform the SOC 2 audit itself.** The SOC 2 *report* (Type I or
Type II) is an attestation that only an **independent CPA firm** can issue under the
AICPA Trust Services Criteria (AT-C 105/205). What software *can* do — and what this
kit does — is everything the firm in that Instagram ad charges you $15K–$80K+ to prep:

1. Write the policies
2. Map controls to the TSC
3. Run and document the risk assessment
4. Collect, hash, and index evidence across the audit period
5. Track gaps and produce the auditor's PBC (provided-by-client) list

That is ~80% of the consulting bill. You still pay a CPA firm for the attestation,
but you walk in audit-ready instead of paying them to draft your policies.

## Quick start

```bash
# 1. Fill in control_matrix.csv owners/evidence paths
# 2. Drop evidence files into 05-evidence/<control-id>/
# 3. Generate the evidence manifest (sha256 + dates)
python3 07-scripts/evidence_manifest.py
# 4. Validate the matrix
python3 07-scripts/control_matrix_check.py 03-controls/control_matrix.csv
```

## Folder map

| Folder | Contents |
|---|---|
| 01-scope | System description, trust-services scope, audit-period plan |
| 02-policies | 12 policy templates (start with information_security_policy.md) — edit, adopt, sign |
| 03-controls | Control matrix mapped to TSC CC-series + gap tracker |
| 04-risk-assessment | Methodology, risk register template, report template |
| 05-evidence | Evidence calendar + collection log + manifest output |
| 06-audit-prep | Readiness checklist + auditor PBC list |
| 07-scripts | Manifest generator + matrix validator |

## Pair with a real GRC platform (optional but recommended)

This kit is file-based and auditor-friendly. If you want a UI, reminders, and
automatic control mapping across frameworks, self-host **CISO Assistant Community**
(`github.com/intuitem/ciso-assistant-community`, AGPLv3): it ships the SOC 2 2017 and
2022 Trust Services Criteria as built-in libraries with risk assessment, evidence
records, remediation tracking, and audit management. Alternatives: SimpleRisk Core,
Eramba Community.

## License

Templates in this kit: MIT — reuse freely in your own compliance program.
