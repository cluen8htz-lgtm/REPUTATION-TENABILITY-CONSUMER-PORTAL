# Deploying the portal

The app is one Docker container plus a MySQL 8 database. On startup it applies
any pending database migrations automatically (`RUN_MIGRATIONS=false` turns this off). It also starts the daily
retention job, which deletes client files closed in the back office more than 90 days ago, except those on legal hold
(`RETENTION_JOB=off` turns it off).

## Option A — Railway (recommended)

1. Create an account at railway.com and a **New Project → Deploy from GitHub repo**, choosing
   `cluen8htz-lgtm/REPUTATION-TENABILITY-CONSUMER-PORTAL` (branch `main`). Railway reads `railway.json`
   and builds the `Dockerfile`.
2. In the project, **+ New → Database → MySQL**.
3. On the app service, **Variables**:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `${{MySQL.MYSQL_URL}}` (reference to the MySQL service) |
   | `APP_SECRET` | output of `openssl rand -base64 48` |
   | `OWNER_EMAIL` | your staff email(s), comma-separated |
   | `ALLOW_REGISTRATION` | `false` (invitation-only) |
   | `ANTHROPIC_API_KEY` | your Claude API key (optional) |
   | `PUBLIC_URL` | `https://<your domain>` |

4. **Files must survive redeploys:** on the app service, **+ Volume**, mount path `/data`.
   (Or set `S3_BUCKET`, `S3_REGION` and AWS credentials to use S3/R2 instead.)
5. **Settings → Networking → Generate Domain**, or add your own domain (Railway issues HTTPS automatically).
6. Deploy. When the health check at `/api/health` passes, open
   `https://<your domain>/login?setup=1` and create the first staff account with an `OWNER_EMAIL` address.
7. Invite clients from **Staff review → Clients → Create account**. Each gets a one-time temporary
   password to share by phone or in person; they change it under **Account**.
8. Turn on **two-factor sign-in** for every staff account under **Account → Two-factor sign-in**
   (authenticator app + recovery codes), and encourage clients to do the same. Staff can turn it off
   for someone who lost their phone from **Staff review → Clients → Turn off 2FA**, after confirming
   who they are by phone.

   > **`APP_SECRET` also protects two-factor keys and recovery codes.** Changing it signs everyone out
   > *and* breaks two-factor for every account that has it on: those people can't sign in until staff
   > turn their two-factor off and they set it up again. Only rotate it if it may have leaked.

## Google sign-in (optional)

1. In Google Cloud Console, open **APIs & Services → OAuth consent screen**. Choose **External**,
   then add the app name, support email, your logo and domain, and publish the app.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized JavaScript origin: `https://<your domain>`
   - Authorized redirect URI: `https://<your domain>/api/oauth/google/callback`
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the app service, along with `PUBLIC_URL`
   set to the same domain. Redeploy; "Continue with Google" then appears on the sign-in and sign-up pages.

A Google sign-in with the same verified email as an existing account signs into that account.

## Automatic USPS tracking (optional)

Proof of service can follow each certified letter on USPS by itself: about every hour the server asks USPS about
every letter not yet delivered, moves its status, and on delivery records the delivery date (which starts the
response clocks) and files the USPS tracking record as the delivery confirmation exhibit.

1. Create a free account at **developers.usps.com** and add an app. Its **Consumer Key** and **Consumer Secret**
   are the credentials. Tracking is included in the default app products.
2. Set `USPS_CLIENT_ID` (Consumer Key) and `USPS_CLIENT_SECRET` (Consumer Secret) on the app service and redeploy.
   The log then says `usps: automatic tracking on (hourly)`, and each Proof of service entry gets **Check USPS now**.

Without them, tracking stays manual and nothing else changes.

## Option B — your own Linux server (VPS)

Requires Docker and a DNS record pointing your domain at the server.

```bash
git clone https://github.com/cluen8htz-lgtm/REPUTATION-TENABILITY-CONSUMER-PORTAL.git && cd REPUTATION-TENABILITY-CONSUMER-PORTAL
cp .env.example .env.production     # set APP_SECRET, OWNER_EMAIL, ANTHROPIC_API_KEY, ALLOW_REGISTRATION=false
export DOMAIN=portal.example.com MYSQL_PASSWORD=$(openssl rand -hex 24) MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)
docker compose -f deploy/docker-compose.vps.yml --env-file .env.production up -d --build
```

Caddy obtains and renews the HTTPS certificate. Back up the `db-data` and `uploads` volumes.

## Releasing changes (manual only)

Nothing reaches clients automatically. A merge to `main` runs CI (checks only); it does not deploy the portal
or publish the Android app. Each step below needs the owner's explicit go-ahead, given separately:

| Step | Go-ahead | How |
|---|---|---|
| Merge a pull request | "merge it" | Squash-merge after CI passes. |
| Deploy the portal | "deploy it" | `deploy/railway-deploy.sh <commit sha>` (checklist below). |
| Publish the Android app | "release the app" | Scanner repo → Actions → **Android build** → Run workflow on `main` with **publish** ticked. |

### Portal deploy checklist

1. **Trigger check first.** Railway must have no auto-deploy trigger on the portal service, so that merges never
   deploy by themselves. `deploy/railway-deploy.sh` checks this before deploying and **stops without deploying** if
   it finds one (exit code 2). If that happens, ask the owner before changing anything in Railway.
2. Deploy the exact merged commit (full 40-character SHA), never "latest".
3. Wait for `SUCCESS`, then confirm the logs show `database migrations up to date` and `Server running`.
4. The script checks the trigger list again afterwards and warns if a trigger appeared during the deploy.
5. Run a live check of what changed, using a throwaway `@example.test` account that is deleted at the end.
6. Report what was verified and what wasn't. Don't call anything "live" or "fixed" without evidence.

The script needs `RAILWAY_TOKEN`, `RAILWAY_SERVICE_ID` and `RAILWAY_ENVIRONMENT_ID` in the environment. Keep the token
out of files, commits and chat. `deploy/railway-deploy.sh --check-only` runs step 1 alone.

`bash deploy/test-railway-deploy.sh` tests the stop paths (trigger found, unreadable trigger list, bad SHA) against a
local fake Railway API, with no network or credentials. CI runs it on every pull request.

## After any deploy

- `GET /api/health` returns `{"ok":true}`.
- Sign in as staff, upload a test statement, and download its annotated PDF.
- Back up the database daily (Railway: MySQL service → Backups; VPS: `mysqldump` cron).
