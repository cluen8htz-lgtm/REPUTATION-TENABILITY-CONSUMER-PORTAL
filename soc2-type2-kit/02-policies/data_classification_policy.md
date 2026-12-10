# Data Classification & Handling Policy

**Owner:** DeShawn Binah Reilly Jr.  **Version:** 1.1  **Effective:** December 15, 2026

> Policy of Reputation Tenability LLC. Approved and signed by DeShawn Binah Reilly Jr., Owner, on adoption. Keep the review
> cycle stated below; auditors test that reviews actually happen.

---


## 1. Purpose
Classify data to apply proportional protection.

## 2. Classes
- **Confidential**: customer data, credentials, PII, financial data. Encrypted at
  rest and in transit; access logged; never in personal accounts or local devices.
- **Internal**: operational data. Access-controlled, not public.
- **Public**: approved marketing material.

## 3. Handling
- Encryption: TLS 1.2+ in transit; AES-256 (or provider-managed equivalent) at rest.
- Data retention: client data (account, case records, uploaded documents, letters and
  call recordings) is kept while the client's file is open and securely deleted
  **3 to 6 months after the file closes** (deletion runs no earlier than 3 months and
  no later than 6 months after closure). A file is closed when the engagement ends or
  the client deletes their account. Records under a legal hold, or that law requires
  keeping longer, are kept until the hold or requirement ends. Security and audit logs
  are kept at least 1 year.
- Data flows documented in the system description.

## 4. Review
Reviewed annually.

## Revision history
| Version | Date | Change | Approved by |
|---|---|---|---|
| 1.0 | December 9, 2026 | Adopted | DeShawn Binah Reilly Jr. |
| 1.1 | December 10, 2026 | Set retention period: 3 to 6 months after a file closes | DeShawn Binah Reilly Jr. |
