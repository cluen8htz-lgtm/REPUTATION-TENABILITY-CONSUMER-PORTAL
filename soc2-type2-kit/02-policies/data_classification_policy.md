# Data Classification & Handling Policy

**Owner:** {owner}  **Version:** 1.0  **Effective:** {date}

> Template — replace {{placeholders}}, adopt through {{company}} management review,
> version, and sign. Keep the review cycle stated in each policy; auditors test that
> reviews actually happen.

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
- Data retention per {{retention schedule}}; secure deletion on expiry.
- Data flows documented in the system description.

## 4. Review
Reviewed annually.
