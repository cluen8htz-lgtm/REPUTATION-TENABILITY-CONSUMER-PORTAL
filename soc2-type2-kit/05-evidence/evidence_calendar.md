# Evidence Calendar (Type II operating cadence)

**Company:** Reputation Tenability LLC  **System:** Reputation Tenability Client Portal
**Owner of every item:** DeShawn Binah Reilly Jr.

> **Audit period (working assumption): April 1, 2027 – September 30, 2027 (6 months).**
> Confirm it with your CPA firm. If it changes, move every date below to match. The start
> leaves time to finish the Critical and High risk fixes (due January 14 and March 15,
> 2027) so the controls are already running on day one.

The most important file in this kit. During the audit period, every recurring control
produces evidence **on schedule, every time**. A missed month or quarter becomes an
exception on the report. Save each item as
`05-evidence/<CONTROL-ID>/<YYYY-MM-DD>_<short-description>.<ext>`, add a row to
`collection_log.csv`, and run `python3 07-scripts/evidence_manifest.py` at the end of
each month to update `manifest.csv`.

## Before the period starts (December 2026 – March 2027)
| Due | Item | Control | Save as |
|---|---|---|---|
| Dec 15, 2026 | Sign policies (all 12) and the risk assessment review | CC5.3, CC3.1 | `CC5.3/2026-12-09_signed-policies.pdf` (filed Dec 9), `CC3.1/2026-12-15_risk-assessment-review.md` |
| Jan 14, 2027 | Security key or passkey on GitHub, Railway, Google and email (R-001) | CC6.1 | `CC6.1/2027-01-14_mfa-settings-screenshots.pdf` |
| Mar 15, 2027 | High-risk fixes from the risk register, each closed in the gap tracker with evidence | CC3.2, CC4.3 | per gap tracker row |
| Mar 15, 2027 | Turn on Dependabot alerts, secret scanning and push protection in GitHub | CC6.7, CC6.1 | `CC6.7/2027-03-15_github-security-settings.pdf` |
| Mar 31, 2027 | Dry run: collect one month of the monthly items below and check nothing is missing | all | — |

## Weekly (every Monday, starting April 5, 2027)
| Item | Control | Where it comes from | Save as |
|---|---|---|---|
| Review the past week's production and sign-in logs for failed sign-ins, admin actions and errors; note anything followed up | CC7.1 | Railway service logs | `CC7.1/<date>_weekly-log-review.md` |

## Monthly (by the 5th, covering the previous month: May 5 – October 5, 2027)
| Item | Control | Where it comes from | Save as |
|---|---|---|---|
| Dependency and vulnerability report, with fixes for Critical/High findings | CC6.7 | GitHub Dependabot alerts; `npm audit` | `CC6.7/<date>_vulnerability-report.pdf` |
| Patch status: base image, Node and packages updated | CC6.7 | merged update PRs | `CC6.7/<date>_patch-summary.md` |
| Backup job success for the month | Backup policy, CC7.3 | Railway database backups | `CC7.3/<date>_backup-report.pdf` |
| Admin access log review (GitHub, Railway, Google, portal staff accounts) | CC6.1 | GitHub audit log, Railway activity, portal | `CC6.1/<date>_privileged-access-log-review.md` |
| Changes shipped: list of merged PRs with CI result and post-deploy self-review | CC8.1 | GitHub pull requests and Actions | `CC8.1/<date>_change-log.md` |
| Retention review: files closed, files deleted by the retention job, legal holds in place, and any closed client whose file should have been closed | CC6.5, data classification policy | Back office: client list (File column) and Staff activity ("Deleted a closed file") | `CC6.5/<date>_retention-review.md` |

## Quarterly (two cycles in the period: by June 15 and September 15, 2027)
| Item | Control | Save as |
|---|---|---|
| Privileged access review sign-off (GitHub, Railway, Google, portal staff, Twilio, Anthropic) | CC6.3 | `CC6.3/<date>_privileged-access-review.pdf` |
| Restore test: restore the database and a sample of files to a scratch environment, record time taken and how it was checked | CC7.3 | `CC7.3/<date>_restore-test.md` |
| Risk register review, with notes | CC3.2 | `CC3.2/<date>_risk-register-review.md` |
| Gap tracker review: every open gap has a current status | CC4.3 | `CC4.3/<date>_gap-tracker-review.md` |
| Vendor check for any new or changed provider | CC3.3 | `CC3.3/<date>_vendor-review.md` |

## Semi-annual (once in the period: by June 15, 2027)
| Item | Control | Save as |
|---|---|---|
| General access review of all portal user accounts (remove inactive or ex-clients) | CC6.3 | `CC6.3/<date>_general-access-review.pdf` |
| Control monitoring report: each control in the matrix checked as operating | CC4.2 | `CC4.2/<date>_monitoring-report.md` |

## Annual (once in the period, by the date shown)
| Due | Item | Control | Save as |
|---|---|---|---|
| Apr 30, 2027 | Security awareness training completed, incl. phishing | CC1.4 | `CC1.4/<date>_training-record.pdf` |
| Apr 30, 2027 | Signed acceptable-use acknowledgment | CC1.1 | `CC1.1/<date>_aup-acknowledgment.pdf` |
| May 31, 2027 | Vendor reviews: each provider's SOC 2 report or questionnaire (Railway, GitHub, Anthropic, Twilio, Google, USPS, storage) | CC3.3, CC9.1 | `CC3.3/<date>_vendor-reviews.pdf` |
| Jun 30, 2027 | Incident response tabletop exercise, with notes and follow-ups | CC2.3, CC7.2 | `CC7.2/<date>_ir-tabletop.md` |
| Jul 31, 2027 | Business continuity / disaster recovery exercise | BC policy, CC7.3 | `CC7.3/<date>_bcdr-exercise.md` |
| Aug 31, 2027 | Secrets rotation (APP_SECRET, API keys, Twilio token) | CC6.1 | `CC6.1/<date>_secrets-rotation.md` |
| Sep 15, 2027 | Management review of the security program (minutes) | CC1.2 | `CC1.2/<date>_management-review.md` |

The full risk assessment is due again by December 15, 2027 (after the period).

## Every time it happens
| Event | Evidence | Control | Deadline |
|---|---|---|---|
| Security incident | Incident log entry; post-incident review for SEV1–SEV2 | CC7.2, CC7.4 | Review within 10 business days |
| Someone loses access (staff, contractor, ex-client) | Access-removal ticket or note with time removed | CC6.2 | Within 24 hours |
| New staff or contractor | Background check, training, signed acknowledgment | CC1.1, CC1.4 | Before access is granted |
| New vendor | Vendor review before data is shared | CC3.3 | Before use |
| Emergency change | Retrospective review | CC8.1 | Within 5 business days |
| Policy change | New version, approval and notice to staff | CC2.1, CC5.3 | On change |
