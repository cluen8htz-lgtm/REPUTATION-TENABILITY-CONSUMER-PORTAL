# Cryptography Policy

**Owner:** {owner}  **Version:** 1.0  **Effective:** {date}

> Template — replace {{placeholders}}, adopt through {{company}} management review,
> version, and sign. Keep the review cycle stated in each policy; auditors test that
> reviews actually happen.

---


## 1. Purpose
Protect data through standardized cryptographic controls.

## 2. Policy
- TLS 1.2+ for all data in transit; HSTS on web properties.
- AES-256 or stronger (or provider-managed KMS) at rest.
- Key management: centralized KMS/vault; keys rotated {{per schedule}};
  private keys never committed to code repositories.
- Certificates inventoried; expiry alerting enabled.

## 3. Review
Reviewed annually.
