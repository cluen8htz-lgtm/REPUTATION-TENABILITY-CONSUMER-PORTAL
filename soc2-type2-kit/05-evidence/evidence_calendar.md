# Evidence Calendar (Type II operating cadence)

The single most important file in this kit. During the audit period, every recurring
control produces evidence **on schedule, every time**. Missing a quarter is an exception.

## Weekly
- Review security alerts/SIEM digest → save alert summary (CC7.1)

## Monthly
- Vulnerability scan + remediation report (CC6.7)
- Patch compliance report (CC6.7/CC8.1-adjacent)
- Backup job success report (Backup policy)
- Access log review for privileged accounts (CC6.1)

## Quarterly
- Privileged access review signoffs (CC6.3)
- Restore test with results (CC7.3)
- Risk register review minutes (CC3.2)
- Vendor review for any new/changed vendors (CC3.3)

## Semi-annual
- General access review signoffs (CC6.3)

## Annual / per-event
- Policy reviews + signed versions (CC5.3)
- Security training completion roster (CC1.4)
- Acceptable-use acknowledgments (CC1.1)
- Risk assessment report + leadership review (CC3.1)
- Management review of the security program (CC1.2)
- BCDR tabletop exercise notes (BC policy)
- Incident post-mortems within 10 business days (CC7.4)
- Termination access-revocation tickets within SLA (CC6.2)
- Change tickets/PRs per deploy — continuous (CC8.1)

## Naming convention
`05-evidence/<CONTROL-ID>/<YYYY-MM-DD>_<short-description>.<ext>`
Run `python3 07-scripts/evidence_manifest.py` monthly to regenerate `manifest.csv`
(sha256 + timestamps) — the hash chain is what makes the folder court/audit-grade.
