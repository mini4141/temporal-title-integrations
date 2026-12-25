#!/usr/bin/env bash
# Captures the proof of a phase: capture-proof.sh phase1-local | phase2-cloud
# phase1-local expects the running stack and the reports of scripts/test-all.sh in the same folder.
set -euo pipefail
cd "$(dirname "$0")/.."
PHASE="${1:?phase1-local or phase2-cloud}"
source scripts/lib.sh
OUT="proof/$PHASE"
mkdir -p "$OUT/logs" "$OUT/screenshots" "$OUT/tests"
export OUT_DIR="$OUT" SHOTS=screenshots

status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
# auth_checks <portal url> <token function>
auth_checks() {
  local reviewer admin cove
  reviewer="$($2 harbor-reviewer)"; admin="$($2 harbor-admin)"; cove="$($2 cove-reviewer)"
  echo "# claims of the access token the API verified against the JWKS of the identity provider"
  node -e 'const c=JSON.parse(Buffer.from(process.argv[1].split(".")[1],"base64url"));const h=JSON.parse(Buffer.from(process.argv[1].split(".")[0],"base64url"));console.log(JSON.stringify({alg:h.alg,iss:c.iss,aud:c.aud,roles:c.roles},null,1))' "$reviewer"
  echo "# requests"
  echo "no token                      GET /api/orders         $(status "$1/api/orders")"
  echo "changed signature             GET /api/orders         $(status -H "Authorization: Bearer ${reviewer%????????}AAAAAAAA" "$1/api/orders")"
  echo "harbor reviewer               GET /api/orders         $(status -H "Authorization: Bearer $reviewer" "$1/api/orders")"
  echo "harbor reviewer               GET /api/admin/summary  $(status -H "Authorization: Bearer $reviewer" "$1/api/admin/summary")"
  echo "harbor admin                  GET /api/admin/summary  $(status -H "Authorization: Bearer $admin" "$1/api/admin/summary")"
  echo "# the same endpoint answers per tenant"
  local who token
  for who in reviewer cove; do
    token="${!who}"
    curl -fsS -H "Authorization: Bearer $token" "$1/api/me" | json '`${j.tenant.name}: role ${j.role}`'
    curl -fsS -H "Authorization: Bearer $token" "$1/api/orders" | json '`  ${j.length} orders, numbers shared with the other tenant are never listed`'
  done
}

if [ "$PHASE" = phase1-local ]; then
  export DRILL_ORDER="DRILL-$(date -u +%H%M%S)"
  scripts/drill.sh | tee "$OUT/logs/drill.txt"
  scripts/seed.sh >/dev/null 2>&1  # a second run must insert nothing
  { echo "# first run, then a repeated run"; grep legacy-migrate .local/migration.txt; } > "$OUT/logs/migration.txt"
  sql < db/explain.sql > "$OUT/logs/explain.txt"
  auth_checks http://localhost:8088 local_token | redact > "$OUT/logs/auth.txt"
  curl -sI http://localhost:8088/ | redact > "$OUT/logs/headers.txt"
  curl -fsS http://localhost:8088/api/openapi.json | json 'JSON.stringify(j,null,1)' > "$OUT/logs/openapi.json"
  docker compose logs --no-log-prefix worker | grep "$DRILL_ORDER" | redact > "$OUT/logs/worker.txt"
  scripts/playwright.sh proof.capture.ts
else
  source scripts/lib-azure.sh
  cloud_env
  resources | redact > "$OUT/resources.txt"
  curl -sI "$BASE_URL/" | redact > "$OUT/logs/headers.txt"
  auth_checks "$BASE_URL" cloud_token | redact > "$OUT/logs/auth.txt"
  scripts/cloud-drill.sh | tee "$OUT/logs/cloud-drill.txt"
  JUNIT=tests/playwright.xml scripts/playwright.sh portal.spec.ts
  scripts/playwright.sh proof.capture.ts
  log_analytics | redact > "$OUT/logs/log-analytics.txt"
fi
rm -f "$OUT/tests/ignore.xml"
echo "proof written to $OUT"
