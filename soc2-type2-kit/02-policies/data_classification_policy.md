# Data Classification & Handling Policy

**Owner:** DeShawn Binah Reilly Jr.  **Version:** 1.0  **Effective:** December 15, 2026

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
- Data retention per the retention schedule [TODO: set retention periods with legal counsel]; secure deletion on expiry.
- Data flows documented in the system description.

## 4. Review
Reviewed annually.
