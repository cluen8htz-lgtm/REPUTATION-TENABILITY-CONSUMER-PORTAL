#!/usr/bin/env bash
# test-railway-deploy.sh — exercises deploy/railway-deploy.sh against a local fake Railway API, so the stop paths can
# be tested without adding a real auto-deploy trigger in Railway. No network, no credentials.
#
#   bash deploy/test-railway-deploy.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
PORT=$((20000 + RANDOM % 20000))

cat > "$WORK/fake_railway.py" <<'PY'
import json, os, sys
from http.server import BaseHTTPRequestHandler, HTTPServer

port, workdir = int(sys.argv[1]), sys.argv[2]

def mode():
    return open(os.path.join(workdir, "mode")).read().strip()

class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        q = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["query"]
        with open(os.path.join(workdir, "requests.log"), "a") as f:
            f.write(q.split("{", 2)[1].split("(")[0] + "\n")  # e.g. "service", "serviceInstanceDeployV2"
        m = mode()
        trig = {"node": {"branch": "main", "repository": "owner/portal", "environmentId": "env-test"}}
        if m == "error":
            body = {"errors": [{"message": "Not Authorized"}]}
        elif "repoTriggers" in q:
            deployed = os.path.exists(os.path.join(workdir, "deployed"))
            edges = [trig] if m == "trigger" or (m == "trigger-after" and deployed) else []
            body = {"data": {"service": {"repoTriggers": {"edges": edges}}}}
        elif "serviceInstanceDeployV2" in q:
            open(os.path.join(workdir, "deployed"), "w").close()
            body = {"data": {"serviceInstanceDeployV2": "11111111-2222-3333-4444-555555555555"}}
        elif "deploymentLogs" in q:
            body = {"data": {"deploymentLogs": [{"message": "database migrations up to date"}, {"message": "Server running on http://localhost:3000/"}]}}
        elif "deployment(" in q:
            body = {"data": {"deployment": {"status": "SUCCESS"}}}
        else:
            body = {"errors": [{"message": "unexpected query"}]}
        out = json.dumps(body, separators=(",", ":")).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

HTTPServer(("127.0.0.1", port), H).serve_forever()
PY

python3 "$WORK/fake_railway.py" "$PORT" "$WORK" &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -rf "$WORK"' EXIT
for _ in $(seq 1 50); do (echo > "/dev/tcp/127.0.0.1/$PORT") 2>/dev/null && break; sleep 0.1; done

export RAILWAY_API="http://127.0.0.1:$PORT/graphql/v2" RAILWAY_TOKEN=test-token RAILWAY_SERVICE_ID=svc-test RAILWAY_ENVIRONMENT_ID=env-test
export NO_PROXY="127.0.0.1,localhost" no_proxy="127.0.0.1,localhost"
SHA=0123456789abcdef0123456789abcdef01234567
fails=0

run() { # name, mode, expected exit, expected deploy request (yes/no), expected output pattern, args...
  local name="$1" m="$2" want="$3" deploy="$4" pattern="$5"; shift 5
  echo "$m" > "$WORK/mode"; rm -f "$WORK/requests.log" "$WORK/deployed"
  local out code sent=no
  out="$(bash "$HERE/railway-deploy.sh" "$@" 2>&1)"; code=$?
  grep -q '^serviceInstanceDeployV2$' "$WORK/requests.log" 2>/dev/null && sent=yes
  if [ "$code" = "$want" ] && [ "$sent" = "$deploy" ] && grep -q "$pattern" <<<"$out"; then
    echo "PASS  $name (exit $code, deploy requested: $sent)"
  else
    echo "FAIL  $name: exit $code (want $want), deploy requested: $sent (want $deploy), pattern '$pattern'"
    sed 's/^/      /' <<<"$out"
    fails=$((fails + 1))
  fi
}

run "trigger found → stop, nothing deployed"        trigger       2 no  "STOP: 1 auto-deploy trigger" "$SHA"
run "trigger found → stop in --check-only"           trigger       2 no  "trigger: owner/portal branch main" --check-only
run "trigger list unreadable → stop"                 error         3 no  "could not read the Railway trigger list" "$SHA"
run "no trigger → check passes"                      none          0 no  "OK: no auto-deploy triggers" --check-only
run "no trigger → deploys the exact SHA"             none          0 yes "OK: still no auto-deploy triggers" "$SHA"
run "trigger appears during deploy → warn"           trigger-after 0 yes "WARNING: 1 trigger(s) appeared" "$SHA"
run "malformed SHA → stop, nothing deployed"         none          4 no  "usage:" not-a-sha

echo
[ "$fails" = 0 ] && echo "All deploy-gate tests passed." || { echo "$fails test(s) failed."; exit 1; }
