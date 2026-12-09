# System Description — Reputation Tenability Client Portal (Section III of the SOC 2 report)

**Prepared by:** DeShawn Binah Reilly Jr., Owner  **As of:** December 15, 2026

Auditors test the system as described here, so keep it accurate and bounded tightly to
what is in scope for the report. Items marked `[TODO: …]` or `[ASSUMED: …]` must be confirmed before this
is given to the CPA firm.

## 1. Company overview
- **Legal entity:** Reputation Tenability LLC.
- **Services in scope:** the Reputation Tenability Client Portal and website
  (www.reputation-tenability.com), the private client workspace used for a credit-repair
  and financial-consulting business. It covers debt-collection case organization,
  credit-report review (Metro 2 audit), credit-card billing-error analysis under the Fair
  Credit Billing Act, self-help repossession review (Florida and California), dispute
  tracking, and call recording for collection calls. The portal produces screening and
  drafting work product for review by a licensed attorney. It does not give legal advice
  and does not send anything automatically. The RT Scanner Android app uses the same
  server through `/api/mobile/*` and is in scope as a client of the portal API.
- **Infrastructure:**
  - Application: a single Docker container hosted on **Railway** (PaaS), deployed from
    the `main` branch of the GitHub repository, with health checks at `/api/health`.
  - Database: **MySQL 8** on Railway.
  - File storage: client documents, exhibits and call recordings in private storage
    on a Railway persistent volume mounted at `/data` (the default and the setup
    DEPLOY.md recommends). `[ASSUMED: Railway volume, not S3 — confirm in Railway's
    Variables tab that S3_BUCKET is not set]`
  - HTTPS: TLS certificates issued and terminated by Railway.
- **Software:** TypeScript throughout. Front end: React 19, Vite 7, Tailwind,
  TanStack Query. API: Hono with tRPC 11. Data: Drizzle ORM with versioned SQL
  migrations applied automatically on deploy. Documents: `pdf-lib` and `unpdf` for
  annotated PDFs, `fflate` for ZIP bundles. Rule engines (FCBA, repossession, Metro 2)
  are deterministic, unit-tested code. AI is used only to extract facts and polish
  drafts.
- **People:** one person. `[ASSUMED: no staff or contractors with access — confirm]`
  DeShawn Binah Reilly Jr. is the Owner and
  Security Lead, and the sole administrator of production, the GitHub repository and
  the Railway project. Clients use the portal through invitation-only accounts.
- **Procedures:**
  - *Change management:* every change goes through a GitHub pull request. CI
    (`.github/workflows/ci.yml`) must pass before merge: type checks, lint, unit tests,
    database migrations, integration tests against MySQL, and a production build.
    Railway deploys `main` after merge. See the change management policy.
  - *Access:* staff (admin) accounts are limited to the addresses in `OWNER_EMAIL`.
    Open registration is off, so staff create client accounts. Passwords are hashed
    with scrypt, sign-in and registration are rate-limited, and sessions use 30-day
    HttpOnly, `SameSite=Lax` cookies. Optional Google sign-in. See the access control
    policy.
  - *Incident management:* per the incident response policy, with SEV1–SEV4 levels.
- **Data:**
  - *Categories:* client identity and contact details; credit reports and tradeline
    data; credit-card statements and billing disputes; court case records; repossession
    notices, vehicle and loan records; collection-call logs, call recordings and
    transcripts; uploaded documents and generated letters, exhibits and PDFs. All client
    data is classified **Confidential** under the data classification policy.
  - *Where stored:* MySQL (structured records) and private file storage (documents and
    recordings), both in the production environment above. Downloads stream through
    `/api/files/*` and re-check the session and record ownership on every request.
    There are no public or presigned links.
  - *Retention:* `[TODO: retention periods, set with legal counsel per the data
    classification policy]`. Clients can delete their account from the portal.

## 2. Trust Services Criteria categories in scope
- [x] Security (Common Criteria — mandatory)
- [ ] Availability
- [ ] Processing Integrity
- [ ] Confidentiality
- [ ] Privacy

`[TODO: confirm categories with the CPA firm.]` Because the portal holds sensitive
client financial data, Confidentiality is a common addition. Adding a category adds
criteria the auditor will test.

## 3. Subservice organizations (carved out)
The portal relies on these providers. Their own controls are excluded from this report
(carve-out method). Reputation Tenability LLC monitors them under the vendor management
policy, for example by reviewing each provider's SOC 2 report each year.

| Provider | Used for | In use? |
|---|---|---|
| Railway | Application hosting, MySQL database, persistent volume, TLS | Yes |
| GitHub | Source code, pull requests, CI (GitHub Actions) | Yes |
| Anthropic (Claude API) | Reading uploaded statements and notices; polishing drafts | `[ASSUMED: in use — confirm]` |
| Twilio | Recording line for collection calls; optional transcription | `[ASSUMED: in use — confirm]` |
| Google (OAuth) | Optional "Continue with Google" sign-in | `[ASSUMED: in use — confirm]` |
| USPS APIs | Optional certified-mail tracking | `[ASSUMED: in use — confirm]` |
| S3-compatible storage (AWS S3, Cloudflare R2, etc.) | File storage, if used instead of the Railway volume | No `[ASSUMED — confirm; delete this row if not used]` |

Rows marked `[ASSUMED: in use]` are listed to be safe: delete any that are not turned on in
production (check Railway's Variables tab for each service's keys). The code also
contains an optional legacy Kimi sign-in and storage integration. If it is not used in
production, say so here and turn it off.

## 4. Complementary user-entity controls (dependent on clients)
- Clients keep their portal passwords confidential, change the one-time temporary
  password at first sign-in, and secure the devices they use to access the portal.
- Clients tell Reputation Tenability LLC promptly when someone with access to their
  account should no longer have it, or if they suspect their account is compromised.
- Clients review the accuracy of the documents and figures they upload.
- Clients have any draft letter, complaint or other work product reviewed by a licensed
  attorney before using it. The portal never sends anything automatically.
- Clients who register a phone for call recording comply with recording-consent laws
  that apply to their calls.

## 5. Exclusions and boundaries
- **Subservice organizations' internal controls** (section 3), carved out.
- **Client devices and accounts** outside the portal, such as email, phones and the
  client's own copies of downloaded documents.
- **Attorneys' systems:** work product is reviewed by licensed attorneys who are not
  part of this system.
- **Credit bureaus, creditors and courts** that receive letters or filings, which are
  sent outside the portal.
- **RT Scanner Android app distribution** (app stores and device management). The app's
  use of the portal API is in scope; the app's separate repository and build pipeline
  are `[TODO: in or out of scope]`.
- **Development and local environments**, except as part of change management.
