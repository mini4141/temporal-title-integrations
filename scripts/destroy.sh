#!/usr/bin/env bash
# Removes everything this project created in Azure and Entra ID. Safe to re-run, also after a failed deployment.
set -uo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
source scripts/lib-azure.sh
echo "destroy started $(date -u +%FT%TZ)"
if [ "$(az group exists -n "$RG" --subscription "$SUB")" = true ]; then
  for app in $(az containerapp list --subscription "$SUB" -g "$RG" --query '[].name' -o tsv 2>/dev/null); do
    revision deactivate "$app" 2>/dev/null &
  done
  wait
fi
for registry in $(az acr list --subscription "$SUB" -g "$RG" --query '[].name' -o tsv 2>/dev/null); do
  docker logout "$registry.azurecr.io" >/dev/null 2>&1
done
# shellcheck disable=SC2046
if [ -f infra/terraform.tfstate ]; then tf init -input=false >/dev/null; tf destroy -auto-approve -input=false $(tf_vars) -var=deploy_apps=true | grep -E '^(Destroy|Error|Plan)'; fi
# Whatever Terraform lost track of goes with the group.
if [ "$(az group exists -n "$RG" --subscription "$SUB")" = true ]; then az group delete -n "$RG" --subscription "$SUB" --yes; fi
for id in $(az ad app list --filter "startswith(displayName,'tti-')" --query "[?contains(tags, '$PROJECT')].id" -o tsv); do az ad app delete --id "$id"; done
# Deleted app registrations and vaults stay in a recycle bin. Purge the ones of this project.
for id in $(az rest --method get --url "https://graph.microsoft.com/v1.0/directory/deletedItems/microsoft.graph.application?\$select=id,displayName,tags" \
  --query "value[?starts_with(displayName, 'tti-') && contains(tags, '$PROJECT')].id" -o tsv); do
  az rest --method delete --url "https://graph.microsoft.com/v1.0/directory/deletedItems/$id"
done
for vault in $(az keyvault list-deleted --subscription "$SUB" --query "[?properties.tags.Project=='$PROJECT'].name" -o tsv); do
  az keyvault purge --subscription "$SUB" -n "$vault"
done
echo "destroy finished $(date -u +%FT%TZ)"
