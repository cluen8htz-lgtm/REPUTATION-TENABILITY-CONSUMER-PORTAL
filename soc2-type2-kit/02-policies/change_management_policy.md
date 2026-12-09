# Change Management Policy

**Owner:** {owner}  **Version:** 1.0  **Effective:** {date}

> Template — replace {{placeholders}}, adopt through {{company}} management review,
> version, and sign. Keep the review cycle stated in each policy; auditors test that
> reviews actually happen.

---


## 1. Purpose
All production changes are authorized, tested, and traceable.

## 2. Policy
- Changes via pull request with at least one independent review; CI must pass.
- Emergency changes require retrospective review within {{5 business days}}.
- Production deploys are logged (who, what, when, approval link).
- Segregation: the person approving a change cannot be its sole author
  (waived for solo teams — document compensating control: post-deploy review).
- Rollback plan required for material changes.

## 3. Records
Pull requests, tickets, and deploy logs are retained {{1 year}}+ and are the
primary change-management evidence.

## 4. Review
Reviewed annually.
