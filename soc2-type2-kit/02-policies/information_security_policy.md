# Information Security Policy

**Owner:** DeShawn Binah Reilly Jr.  **Version:** 1.0  **Effective:** December 15, 2026

> Policy of Reputation Tenability LLC. Approved and signed by DeShawn Binah Reilly Jr., Owner, on adoption. Keep the review
> cycle stated below; auditors test that reviews actually happen.

---


## 1. Purpose
Establish Reputation Tenability LLC's information security program: management's commitment, who is
responsible for what, and the set of policies through which the program operates. This
is the top-level policy; every other policy in this folder sits beneath it.

## 2. Scope
All Reputation Tenability LLC personnel (employees, contractors, interns), systems, data and
third parties that access Reputation Tenability LLC data or production, including the system
described in `01-scope/system_description_template.md`.

## 3. Management commitment
- Leadership approves this policy and provides the resources the security program
  needs.
- Leadership reviews the security program at least annually, covering risks,
  incidents, control status and open gaps. Minutes are kept as CC1.2 evidence.
- Security objectives: protect the confidentiality, integrity and availability of
  customer and company data, and meet Reputation Tenability LLC's commitments to customers and
  applicable legal and contractual requirements.

## 4. Roles and responsibilities
- **Owner (DeShawn Binah Reilly Jr.)**: approves this policy; accountable for the program;
  signs off on accepted Critical risks.
- **Security Lead (DeShawn Binah Reilly Jr.)**: runs the program day to day; owns the policy set, control
  matrix, risk register, gap tracker and evidence calendar.
- **Control owners** (named in `03-controls/control_matrix.csv`): operate their
  controls on schedule and file the evidence.
- **Managers**: make sure their teams complete training and attest to access reviews.
- **All personnel**: follow these policies and report suspected incidents to
  security@reputation-tenability.com.

## 5. Policy framework
The program is carried out through the following policies:

| Area | Policy |
|---|---|
| Acceptable use | acceptable_use_policy.md |
| Access control | access_control_policy.md |
| Backup & recovery | backup_recovery_policy.md |
| Business continuity & DR | business_continuity_policy.md |
| Change management | change_management_policy.md |
| Cryptography | cryptography_policy.md |
| Data classification & handling | data_classification_policy.md |
| HR security | hr_security_policy.md |
| Incident response | incident_response_policy.md |
| Risk management | risk_management_policy.md |
| Vendor management | vendor_management_policy.md |

Policies are approved by the Owner, versioned, published to all personnel, and
acknowledged at hire and annually (see the acceptable use policy).

## 6. Risk, controls and monitoring
- Controls are selected from the risk assessment (`04-risk-assessment/`) and mapped to
  the Trust Services Criteria in `03-controls/control_matrix.csv`.
- Control operation is evidenced on the cadence in `05-evidence/evidence_calendar.md`.
- Deficiencies are logged and tracked to closure in `03-controls/gap_tracker.csv`.

## 7. Exceptions
Exceptions to any policy require a written request stating the reason, the risk,
compensating controls and an expiry date. They must be approved by the Security Lead
(and by the Owner for Critical or High risk), logged in the gap tracker as
`accepted`, and reviewed at least annually.

## 8. Enforcement
Violations may result in disciplinary action up to and including termination of
employment or contract, and may be reported to authorities where required by law.

## 9. Review
Reviewed at least annually by the Owner, and upon major system, organizational or
regulatory change. Review history:

| Version | Date | Approved by | Changes |
|---|---|---|---|
| 1.0 | December 15, 2026 | DeShawn Binah Reilly Jr. | Initial adoption |
