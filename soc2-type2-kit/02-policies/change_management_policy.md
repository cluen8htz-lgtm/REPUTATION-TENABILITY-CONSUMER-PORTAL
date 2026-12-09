# Change Management Policy

**Owner:** DeShawn Binah Reilly Jr.  **Version:** 1.0  **Effective:** December 15, 2026

> Policy of Reputation Tenability LLC. Approved and signed by DeShawn Binah Reilly Jr., Owner, on adoption. Keep the review
> cycle stated below; auditors test that reviews actually happen.

---


## 1. Purpose
All production changes are authorized, tested, and traceable.

## 2. Policy
- Changes via pull request with at least one independent review; CI must pass.
- Emergency changes require retrospective review within 5 business days.
- Production deploys are logged (who, what, when, approval link).
- Segregation: the person approving a change cannot be its sole author
  (waived for solo teams — document compensating control: post-deploy review).
- Rollback plan required for material changes.

## 3. Records
Pull requests, tickets, and deploy logs are retained 1 year+ and are the
primary change-management evidence.

## 4. Review
Reviewed annually.
