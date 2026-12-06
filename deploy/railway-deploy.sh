#!/usr/bin/env bash
# railway-deploy.sh — manual portal deploy to Railway, gated on the auto-deploy trigger check (see DEPLOY.md).
#
#   RAILWAY_TOKEN=… RAILWAY_SERVICE_ID=… RAILWAY_ENVIRONMENT_ID=… deploy/railway-deploy.sh --check-only
#   RAILWAY_TOKEN=… RAILWAY_SERVICE_ID=… RAILWAY_ENVIRONMENT_ID=… deploy/railway-deploy.sh <40-char commit sha>
#
# The token is read from the environment only; never put it in this file, a commit or a chat.
# Exit codes: 0 deployed (or check passed) · 2 auto-deploy trigger found, nothing deployed ·
#             3 trigger list unreadable or deploy failed · 4 bad input.
set -euo pipefail

: "${RAILWAY_TOKEN:?Set RAILWAY_TOKEN (Railway account or team token) in the environment.}"
: "${RAILWAY_SERVICE_ID:?Set RAILWAY_SERVICE_ID (the portal app service).}"
: "${RAILWAY_ENVIRONMENT_ID:?Set RAILWAY_ENVIRONMENT_ID (production).}"
API="${RAILWAY_API:-https://backboard.railway.com/graphql/v2}"  # override only for the local test (deploy/test-railway-deploy.sh)

gql() {
  python3 -c 'import json,sys; print(json.dumps({"query": sys.argv[1]}))' "$1" \
    | curl -sS "$API" -H "Authorization: Bearer $RAILWAY_TOKEN" -H "Content-Type: application/json" --data @-
}

# Prints the trigger count, then one line per trigger.
triggers() {
  gql "query{service(id:\"$RAILWAY_SERVICE_ID\"){repoTriggers{edges{node{branch repository environmentId}}}}}" \
    | python3 -c '
import json, sys
d = json.load(sys.stdin)
if d.get("errors"):
    sys.exit("Railway API error: " + "; ".join(e.get("message", "?") for e in d["errors"]))
e = d["data"]["service"]["repoTriggers"]["edges"]
print(len(e))
for x in e:
    n = x["node"]
    print("  trigger:", n["repository"], "branch", n["branch"], "env", n["environmentId"])'
}

# Sets N to the trigger count and prints any triggers; stops (exit 3) if the list can't be read.
check() {
  local out
  if ! out="$(triggers)" || ! [[ "$(head -1 <<<"$out")" =~ ^[0-9]+$ ]]; then
    echo "STOP: could not read the Railway trigger list (check RAILWAY_TOKEN and RAILWAY_SERVICE_ID). Nothing deployed." >&2
    exit 3
  fi
  N="$(head -1 <<<"$out")"
  tail -n +2 <<<"$out"
}

echo "== Auto-deploy trigger check (before)"
check
n="$N"
if [ "$n" != "0" ]; then
  echo "STOP: $n auto-deploy trigger(s) on the portal service. Nothing deployed. Ask the owner before going further." >&2
  exit 2
fi
echo "OK: no auto-deploy triggers (deploys are manual)."
[ "${1:-}" = "--check-only" ] && exit 0

SHA="${1:-}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: $0 <full 40-char commit sha> | --check-only" >&2; exit 4; }

echo "== Deploying $SHA"
D="$(gql "mutation{serviceInstanceDeployV2(serviceId:\"$RAILWAY_SERVICE_ID\", environmentId:\"$RAILWAY_ENVIRONMENT_ID\", commitSha:\"$SHA\")}" \
  | grep -o '[0-9a-f-]\{36\}' | head -1 || true)"
[ -n "$D" ] || { echo "Deploy request failed." >&2; exit 3; }
echo "deployment $D"
status=""
for _ in $(seq 1 45); do
  status="$(gql "query{deployment(id:\"$D\"){status}}" | grep -o '"status": *"[A-Z_]*"' || true)"
  echo "$status"
  case "$status" in *SUCCESS*|*FAILED*|*CRASHED*|*REMOVED*) break;; esac
  sleep 20
done
gql "query{deploymentLogs(deploymentId:\"$D\", limit:200){message}}" | grep -o '"message": *"[^"]*"' \
  | grep -iE "migrations|Server running|error" | head || true
[[ "$status" == *SUCCESS* ]] || { echo "Deploy did not succeed: $status" >&2; exit 3; }

echo "== Auto-deploy trigger check (after)"
check
n="$N"
[ "$n" = "0" ] && echo "OK: still no auto-deploy triggers." || echo "WARNING: $n trigger(s) appeared during the deploy. Tell the owner." >&2
