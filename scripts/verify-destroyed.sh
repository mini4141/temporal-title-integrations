#!/usr/bin/env bash
# Exits non-zero if anything from this project is still in the subscription or in Entra ID.
set -uo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
source scripts/lib-azure.sh
FAIL=0
check() {  # check <label> <command...>: the command must succeed and print nothing
  local label="$1" result
  shift
  if ! result="$(set -o pipefail; "$@" 2>&1)"; then echo "ERROR $label: $result" | redact; FAIL=1
  elif [ -z "$result" ]; then echo "ok    $label"
  else echo "FAIL  $label: $result" | redact; FAIL=1; fi
}
tagged() {  # the tag index can lag, so every hit is confirmed with a direct call
  local ids id
  ids="$(az resource list --subscription "$SUB" --tag "Project=$PROJECT" --query '[].id' -o tsv)" || return 1
  for id in $ids; do az resource show --ids "$id" --query id -o tsv 2>/dev/null || true; done
}
echo "verify-destroyed $(date -u +%FT%TZ)"
EXISTS="$(az group exists -n "$RG" --subscription "$SUB")"
if [ "$EXISTS" = false ]; then echo "ok    az group exists -n $RG: false"; else echo "FAIL  az group exists -n $RG: $EXISTS"; FAIL=1; fi
check "resources tagged Project=$PROJECT" tagged
check "managed resource group of the Container Apps environment" az group list --subscription "$SUB" --query "[?starts_with(name, 'ME_cae-tti')].name" -o tsv
check "PostgreSQL servers" az postgres flexible-server list --subscription "$SUB" --query "[?starts_with(name, 'psql-tti-')].name" -o tsv
check "container registries" az acr list --subscription "$SUB" --query "[?starts_with(name, 'acrtti')].name" -o tsv
check "Log Analytics workspaces" az monitor log-analytics workspace list --subscription "$SUB" --query "[?starts_with(name, 'law-tti-')].name" -o tsv
check "soft-deleted Key Vaults" az keyvault list-deleted --subscription "$SUB" --query "[?starts_with(name, 'kv-tti-')].name" -o tsv
check "app registrations" az ad app list --filter "startswith(displayName,'tti-')" --query '[].displayName' -o tsv
check "deleted app registrations" az rest --method get --url "https://graph.microsoft.com/v1.0/directory/deletedItems/microsoft.graph.application?\$select=id,displayName" --query "value[?starts_with(displayName, 'tti-')].displayName" -o tsv
if [ "$FAIL" = 0 ]; then echo "verify-destroyed: nothing left"; else echo "verify-destroyed: something remains"; fi
exit "$FAIL"
