# Cryptography Policy

**Owner:** DeShawn Binah Reilly Jr.  **Version:** 1.0  **Effective:** December 15, 2026

> Policy of Reputation Tenability LLC. Approved and signed by DeShawn Binah Reilly Jr., Owner, on adoption. Keep the review
> cycle stated below; auditors test that reviews actually happen.

---


## 1. Purpose
Protect data through standardized cryptographic controls.

## 2. Policy
- TLS 1.2+ for all data in transit; HSTS on web properties.
- AES-256 or stronger (or provider-managed KMS) at rest.
- Key management: centralized KMS/vault; keys rotated at least annually, and immediately if compromise is suspected;
  private keys never committed to code repositories.
- Certificates inventoried; expiry alerting enabled.

## 3. Review
Reviewed annually.
