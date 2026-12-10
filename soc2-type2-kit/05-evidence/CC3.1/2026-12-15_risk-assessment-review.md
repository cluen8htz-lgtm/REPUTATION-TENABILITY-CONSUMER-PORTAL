# Risk Assessment Review — December 2026

**Control:** CC3.1 (risk assessment performed), with CC3.2, CC3.3 and CC3.4
**Company:** Reputation Tenability LLC
**Scheduled review date:** December 15, 2026
**Reviewer:** DeShawn Binah Reilly Jr., Owner and Security Lead

> **Complete this record at the review, not before.** Fill in the time, every item
> marked ☐ and the signature, on the day the review actually happens. If the review
> happens on a different date, change the date above and rename this file to match
> (`YYYY-MM-DD_risk-assessment-review.md`). An auditor relies on this note as proof the
> review took place, so it must reflect what actually happened.

**Time:** ________  **Format:** ☐ in person ☐ video call ☐ self-review (sole owner)
**Others present (name and role):** ______________________________________________

## Documents reviewed
- [ ] Risk assessment report: `04-risk-assessment/risk_assessment_report_2026.md`
- [ ] Risk register (18 risks): `04-risk-assessment/risk_register.csv`
- [ ] Methodology: `04-risk-assessment/methodology.md`
- [ ] Gap tracker: `03-controls/gap_tracker.csv`

## Results going in
18 risks: 1 Critical, 13 High, 3 Medium, 1 Low. 16 being mitigated. R-016 (rate limiter
resets on restart) was proposed for acceptance, then fixed on December 10, 2026, and is closed.
One risk is accepted: R-018 (Low), dependency findings in development tooling, accepted by
the Owner as an exception on December 10, 2026 (gap G-024).

## Decisions (tick each one made, or note the change)

| Item | Decision | Notes |
|---|---|---|
| Scores and ratings for all 18 risks | ☐ Agreed ☐ Changed | |
| R-001 (Critical): security key or passkey on GitHub, Railway, Google and email by January 14, 2027 | ☐ Approved ☐ Changed | |
| High-risk treatments and March 15, 2027 due date | ☐ Approved ☐ Changed | |
| Medium-risk treatments and June 13, 2027 due date | ☐ Approved ☐ Changed | |
| R-016 closed (sign-in limits moved to the database on Dec 10, 2026) | ☐ Agreed ☐ Changed | |
| R-018 accepted (Low; drizzle-kit dev-tool findings; expires when fixed upstream or Dec 2027) | ☐ Agreed ☐ Changed | |
| Fraud and misconduct risk considered (R-017, CC3.3) | ☐ Yes | |
| Changes since the last assessment considered (CC3.4) | ☐ Yes | |
| Treatments logged as open items in the gap tracker | ☐ Yes ☐ To do | |
| Next quarterly register reviews: March, June and September 2027 | ☐ Scheduled | |
| Next full assessment by December 15, 2027 | ☐ Scheduled | |

## Other notes or actions
______________________________________________________________________________
______________________________________________________________________________

## Sign-off
I reviewed the risk assessment above and approve the ratings and treatments recorded in
this note.

Signature: ______________________________  Date: ______________
DeShawn Binah Reilly Jr., Owner, Reputation Tenability LLC

## After the review
1. Add a row to `05-evidence/collection_log.csv`, for example:
   `2026-12-15,CC3.1,05-evidence/CC3.1/2026-12-15_risk-assessment-review.md,DeShawn Binah Reilly Jr.,,signed review note`
2. Keep the signed copy (scan or signed PDF) in this folder next to this file.
