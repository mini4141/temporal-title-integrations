#!/usr/bin/env bash
# Deploys to Azure: platform, images, apps, migrations, smoke test. Safe to re-run.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
source scripts/lib-azure.sh
say() { echo "== $(date -u +%T) $*"; }

say "platform: network, PostgreSQL, registry, vault, Entra ID, Container Apps environment"
tf init -input=false >/dev/null
APPS=false
if tf state list 2>/dev/null | grep -q '^azurerm_container_app\.main'; then APPS=true; fi # never remove running apps
# shellcheck disable=SC2046
tf apply -auto-approve -input=false $(tf_vars) -var=deploy_apps=$APPS | grep -E '^(Apply|Error|Plan)' 

say "images"
REGISTRY="$(out registry)"
az acr login --subscription "$SUB" -n "$REGISTRY" >/dev/null
make_env
docker compose build --quiet api portal
PIDS=()
for image in app portal; do
  docker tag "tti/$image:local" "$REGISTRY.azurecr.io/tti/$image:$IMAGE_TAG"
  docker push -q "$REGISTRY.azurecr.io/tti/$image:$IMAGE_TAG" & PIDS+=($!)
done
for image in temporalio/temporal:1.11.0 temporalio/ui:2.61.0 axllent/mailpit:v1.28; do
  az acr import --subscription "$SUB" -n "$REGISTRY" --source "docker.io/$image" --image "$image" --force >/dev/null & PIDS+=($!)
done
for pid in "${PIDS[@]}"; do wait "$pid"; done

say "container apps"
# shellcheck disable=SC2046
tf apply -auto-approve -input=false $(tf_vars) -var=deploy_apps=true | grep -E '^(Apply|Error|Plan)'

say "migrations"
RUN="$(az containerapp job start --subscription "$SUB" -g "$RG" -n db-migrate --query name -o tsv)"
for _ in $(seq 60); do
  STATE="$(az containerapp job execution show --subscription "$SUB" -g "$RG" -n db-migrate --job-execution-name "$RUN" --query properties.status -o tsv)"
  case "$STATE" in Succeeded) break ;; Failed) echo "migration failed" >&2; exit 1 ;; esac
  sleep 5
done
[ "$STATE" = Succeeded ]

say "smoke test"
URL="$(out portal_url)"
for _ in $(seq 60); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$URL/api/config")" = 200 ] && break
  sleep 5
done
curl -fsS -H "Authorization: Bearer $(cloud_token harbor-admin)" "$URL/api/me"
echo; say "deployed: $URL"
