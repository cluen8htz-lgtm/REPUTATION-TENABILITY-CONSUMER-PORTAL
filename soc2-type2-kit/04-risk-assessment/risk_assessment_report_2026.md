# Risk Assessment Report — December 2026 (initial assessment)

**Prepared by:** DeShawn Binah Reilly Jr., Owner and Security Lead  **Date:** December 15, 2026
**Scope:** Reputation Tenability Client Portal, as described in `01-scope/system_description_template.md`

## Executive summary
This is Reputation Tenability LLC's first formal risk assessment of the client portal.
It identified **18 risks: 1 Critical, 13 High, 3 Medium and 1 Low**. Sixteen are being
mitigated. R-016 was first proposed for acceptance and was then fixed on December 10, 2026,
before this review, and is closed. One risk is accepted: R-018 (Low), dependency findings in
development tooling, which the Owner accepted as an exception on December 10, 2026.

Most of the risk comes from two facts: one person runs the whole system, and the portal
holds sensitive client financial and legal records. The top five:

- **R-001 Admin account takeover by phishing** (Critical, 15): one phished login to
  GitHub, Railway, Google or email would give an attacker production access and all
  client data. Treatment is due first, by January 14, 2027.
- **R-002 Client portal account compromise** (High, 12): the portal has no second
  sign-in factor, so a reused or guessed client password exposes that client's files.
- **R-005 Single person holds every role** (High, 12): if the Owner is unavailable,
  nobody can operate, recover or respond to an incident.
- **R-006 No segregation of duties** (High, 12): the same person writes, approves and
  deploys changes and reviews access, so mistakes or misuse go unchecked.
- **R-007 Vulnerable or malicious dependency** (High, 12): no automated dependency
  scanning is turned on for the portal's npm packages.

## Methodology
See `methodology.md`. Each risk is scored likelihood (1–5) × impact (1–5). Ratings and
due dates follow its rules: Critical (15–25) treated immediately, set here as within 30
days; High (8–14) within 90 days; Medium (4–7) within 180 days or formally accepted;
Low (1–3) monitored. Due dates are counted from December 15, 2026.

## Key risks and treatments
Sorted by rating, then score. Accepted risks are listed in the next section.

| ID | Risk | Score | Rating | Treatment | Owner | Due |
|---|---|---|---|---|---|---|
| R-001 | Admin account takeover by phishing | 15 (3×5) | Critical | Phishing-resistant MFA (security key or passkey) on GitHub, Railway, Google and email; unique passwords in a password manager; annual phishing training | DeShawn Binah Reilly Jr. | 2027-01-14 |
| R-002 | Client portal account compromise | 12 (3×4) | High | Add optional TOTP two-factor sign-in (required for staff accounts); keep sign-in rate limiting; alert clients on password change | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-005 | Single person holds every role | 12 (3×4) | High | Documented break-glass access (sealed credentials with a trusted party or attorney); written recovery and incident runbooks; named emergency contact | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-006 | No segregation of duties | 12 (4×3) | High | Compensating controls: required CI checks before merge, post-deploy self-review log, and a periodic review by an independent outside advisor | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-007 | Vulnerable or malicious dependency | 12 (3×4) | High | Turn on Dependabot alerts and security updates; npm audit in CI; lockfile committed (already in place); patch critical findings within 14 days | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-008 | Data loss without tested restore | 12 (3×4) | High | Confirm Railway backup schedule and retention meet the backup policy; quarterly restore test documented in 05-evidence/CC7.3/ | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-003 | Cross-client data exposure (broken access control) | 10 (2×5) | High | Keep per-request ownership checks on /api/files/*; add integration tests proving cross-account access is denied for every router; annual third-party penetration test | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-004 | Leaked application secrets | 10 (2×5) | High | Turn on GitHub secret scanning and push protection; secrets only in Railway variables; rotate all secrets annually and immediately on suspected exposure | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-013 | Security events not detected | 9 (3×3) | High | Retain production and sign-in logs for at least 1 year; alerts on repeated failed sign-ins and admin actions; weekly log review per evidence calendar | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-014 | Data kept longer than needed | 9 (3×3) | High | Retention schedule set by the Owner in the data classification policy v1.1 (3 to 6 months after a file closes); have legal counsel review it; implement scheduled deletion | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-009 | Hosting provider breach or outage | 8 (2×4) | High | Annual review of each provider's SOC 2 report; signed DPAs with breach-notification terms; vendor inventory kept current | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-010 | Client documents sent to AI provider | 8 (2×4) | High | Review Anthropic's data retention and DPA terms; disclose AI processing to clients; keep the no-AI mode available; send only the documents needed | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-011 | Call recording legal and privacy exposure | 8 (2×4) | High | Keep the consent announcement and registered-phone checks; legal review of consent practice for each state served; confirm Twilio copies of recordings and transcripts are deleted after transfer | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-012 | Lost or stolen work device | 8 (2×4) | High | Full-disk encryption, screen lock and remote wipe on all work devices; no client files stored locally except when needed | DeShawn Binah Reilly Jr. | 2027-03-15 |
| R-015 | Unused integrations widen attack surface | 6 (2×3) | Medium | Confirm which integrations are enabled; turn off and remove unused ones; document the rest in the system description | DeShawn Binah Reilly Jr. | 2027-06-13 |
| R-017 | Insider misuse of client data (fraud risk) | 5 (1×5) | Medium | Log staff access to client records; access limited to OWNER_EMAIL accounts; annual acceptable-use acknowledgment; background check for any new staff | DeShawn Binah Reilly Jr. | 2027-06-13 |

## Accepted risks (leadership sign-off)

| ID | Risk | Score | Rating | Accepted by | Expires |
|---|---|---|---|---|---|
| R-018 | Dependency findings in development tooling | 3 (1×3) | Low | DeShawn Binah Reilly Jr., Owner, December 10, 2026 (exception under the Information Security Policy; gap G-024) | When a stable drizzle-kit drops @esbuild-kit, or at the annual review (Dec 2027), whichever is first |

R-018: npm audit reports 4 moderate findings, all from drizzle-kit, the database migration
tool, which bundles an old esbuild with advisories on its development web server. The tool is
used only in development and deploy, is not served to clients and never starts that server.
Compensating controls: Dependabot weekly updates and npm audit before each dependency change.

R-016 (Rate limiter resets on restart, Medium, 4) was drafted here as an accepted
risk while the portal runs as a single instance. On December 10, 2026 sign-in limits were
moved into the database, so they survive restarts and are shared across instances. R-016
is closed, and its acceptance is no longer needed.

## Changes since last assessment
This is the initial assessment, so all 18 risks are new. One is already closed: R-016,
fixed on December 10, 2026 (see Accepted risks above). R-018 was added on December 10,
2026 from the npm audit exception (gap G-024) so the register lists every accepted risk. The
next full assessment is due by December 15, 2027, with quarterly register reviews in
between (March, June and September 2027).

## Appendix
- Full register: `risk_register.csv`
- Open remediation items: `../03-controls/gap_tracker.csv`
- Review meeting minutes reference: `05-evidence/CC3.1/2026-12-15_risk-assessment-review.md` (to be filed when this assessment is reviewed and signed)
