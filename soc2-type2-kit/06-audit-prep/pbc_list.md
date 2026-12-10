# Auditor PBC (Provided-By-Client) List — pre-stage these

**Company:** Reputation Tenability LLC  **Owner:** DeShawn Binah Reilly Jr.
**Status as of:** December 9, 2026  **Audit period (working assumption):** April 1 – September 30, 2027
**Pre-stage by:** October 15, 2027, in a shared folder for the CPA firm

The CPA firm will send its own request list; match each request to a row below and add
any it asks for that are missing. Share copies, not live access to production. Paths are
relative to `soc2-type2-kit/`.

**Summary: 0 of 14 ready, 5 drafted, 8 to be collected, 1 to request from the CPA firm.**

| # | Item | Where it lives | Status | What's needed before handing over | Ready by |
|---|---|---|---|---|---|
| 1 | System description | `01-scope/system_description_template.md` | Drafted | Confirm the 7 assumptions and answer the 3 TODOs (gap G-018), then finalize | Mar 31, 2027 |
| 2 | All policies, signed versions | `02-policies/` (12 policies); signed copies in `05-evidence/CC5.3/` | Signed (v1.0, Dec 9, 2026) | Security email and retention periods added; sign Data Classification v1.1; include any later versions with their approvals | Dec 15, 2026 |
| 3 | Control matrix | `03-controls/control_matrix.csv` (32 controls) | Drafted | Every control at status `operating` or `evidenced`; CC6.4 decided (G-019) | Mar 31, 2027 |
| 4 | Risk assessment: register, methodology, report, review minutes | `04-risk-assessment/risk_register.csv`, `methodology.md`, `risk_assessment_report_2026.md`; minutes in `05-evidence/CC3.1/` | Drafted | Signed December 15 review note and R-016 acceptance; quarterly register reviews (June, September) in `05-evidence/CC3.2/` | Sep 15, 2027 |
| 5 | Evidence folders per control, with manifest | `05-evidence/<control-id>/`, `collection_log.csv`, `manifest.csv` | To be collected | Every item on the evidence calendar for April 1 – September 30, 2027; manifest regenerated at month end | Oct 5, 2027 |
| 6 | Org chart and security roles | Roles in `02-policies/information_security_policy.md` section 4 | Drafted | One-page org chart (Owner as sole operator, plus any staff or contractors and outside advisors) | Mar 31, 2027 |
| 7 | Vendor inventory, contracts/DPA samples, vendor reviews | Providers listed in the system description, section 3 | To be collected | Vendor inventory, signed DPAs and each provider's SOC 2 report or questionnaire (G-017) in `05-evidence/CC9.2/` | May 31, 2027 |
| 8 | HR artifacts: training records, signed acknowledgments, termination checklist | `05-evidence/CC1.1/`, `CC1.4/`, `CC6.2/` | To be collected | Training and acceptable-use acknowledgment for every person with access; termination checklist (or a note that no one left in the period) | Apr 30, 2027 |
| 9 | Change management sample: 10 PRs + deploy logs | GitHub pull requests and Actions runs; monthly change logs in `05-evidence/CC8.1/` | To be collected | Change logs for each month of the period; export of the PRs the auditor samples with CI results and Railway deploy records; post-deploy reviews (compensating control, G-008) | Oct 5, 2027 |
| 10 | Incident log + post-incident reviews, or a "no incidents" attestation | `05-evidence/CC7.2/` | To be collected | Incident log for the period; post-incident reviews for any SEV1–SEV2; signed "no incidents" statement if none; IR tabletop notes | Oct 5, 2027 |
| 11 | Access review sign-offs (in-period quarters) | `05-evidence/CC6.3/` | To be collected | Privileged reviews by June 15 and September 15, 2027; general review by June 15, 2027 | Sep 15, 2027 |
| 12 | Restore test records | `05-evidence/CC7.3/` | To be collected | Quarterly restore tests by June 15 and September 15, 2027, plus monthly backup reports | Sep 15, 2027 |
| 13 | Prior audit reports / penetration test reports | — | To be collected | No prior SOC 2 audit. Annual third-party penetration test is planned under R-003 (G-005); include its report and fixes | Sep 30, 2027 |
| 14 | Management representation letter | Template from the CPA firm | Request from CPA firm | Choose the firm (G-020); review and sign their template at the end of fieldwork | At fieldwork |
