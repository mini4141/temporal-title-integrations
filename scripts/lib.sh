#!/usr/bin/env bash
# Shared helpers. Sourced by the other scripts from the repo root.
export MSYS_NO_PATHCONV=1
export COMPOSE_ENV_FILES=.local/.env
PLAYWRIGHT_IMAGE=mcr.microsoft.com/playwright:v1.66.1-noble

host_path() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
local_env() { grep "^$1=" .local/.env | cut -d= -f2-; }
sql() { docker compose exec -T postgres psql -U title -d title -v ON_ERROR_STOP=1 "$@"; }
# json <javascript expression over j>, reads JSON on stdin
json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(eval(process.argv[1]))})' "$1"; }

make_env() {
  mkdir -p .local
  [ -f .local/.env ] && return 0
  local name
  for name in POSTGRES_PASSWORD APP_DB_PASSWORD MYSQL_PASSWORD KEYCLOAK_ADMIN_PASSWORD DEMO_PASSWORD SVC_SECRET; do
    echo "$name=$(node -p 'require("crypto").randomBytes(18).toString("hex")')"
  done > .local/.env
}

# local_token <harbor-admin|harbor-reviewer|cove-reviewer>: client credentials token from Keycloak
local_token() {
  curl -fsS http://localhost:8089/realms/title/protocol/openid-connect/token \
    -d grant_type=client_credentials -d "client_id=svc-$1" -d "client_secret=$(local_env SVC_SECRET)" | json j.access_token
}

# Removes what must not be published from text on stdin.
redact() {
  sed -E -e 's/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/<id>/gI' \
    -e 's/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/<token>/g' \
    -e 's#(postgres(ql)?://[^:]+:)[^@]+@#\1<password>@#g' \
    -e 's#([0-9]{1,3}\.){3}[0-9]{1,3}(/32)#<deployer-ip>\2#g'
}
