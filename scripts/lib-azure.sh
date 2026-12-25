#!/usr/bin/env bash
# Azure helpers. Sourced after lib.sh.
RG=rg-temporal-title-integrations
PROJECT=temporal-title-integrations
IMAGE_TAG="${IMAGE_TAG:-v1}"
az() { command az "$@" | tr -d '\r'; }
SUB="$(az account show --query id -o tsv)"
TENANT="$(az account show --query tenantId -o tsv)"
[ -n "$SUB" ] || { echo "Azure CLI is not logged in: run az login" >&2; exit 2; }

tf() { terraform -chdir=infra "$@"; }
tf_vars() {
  echo "-var=subscription_id=$SUB -var=tenant_id=$TENANT -var=image_tag=$IMAGE_TAG -var=deployer_ip=${DEPLOYER_IP:=$(curl -fsS https://api.ipify.org)}"
}
out() { tf output -raw "$1" | tr -d '\r'; }

# Addresses of the deployed stack for the tests.
cloud_env() {
  BASE_URL="$(out portal_url)"; API_URL="$BASE_URL"; SINK_URL="$(out sink_url)"; TEMPORAL_UI_URL="$(out temporal_ui_url)"
  export TARGET=cloud BASE_URL API_URL SINK_URL TEMPORAL_UI_URL
  export DRILL_ORDER="${DRILL_ORDER:-CLOUD-$(date -u +%H%M%S)}"
  TOKENS="$(for c in harbor-admin harbor-reviewer cove-reviewer; do printf '%s %s\n' "$c" "$(cloud_token "$c")"; done |
    node -e 'const t=require("fs").readFileSync(0,"utf8").trim().split("\n").map(l=>l.split(" "));console.log(JSON.stringify(Object.fromEntries(t)))')"
  export TOKENS
}

# cloud_token <harbor-admin|harbor-reviewer|cove-reviewer>: token issued by Entra ID to that service client
cloud_token() {
  local client
  client="$(az keyvault secret show --subscription "$SUB" --vault-name "$(out key_vault)" -n "svc-$1" --query value -o tsv)"
  curl -fsS "https://login.microsoftonline.com/$TENANT/oauth2/v2.0/token" -d grant_type=client_credentials \
    -d "client_id=$(json j.id <<<"$client")" --data-urlencode "client_secret=$(json j.secret <<<"$client")" \
    --data-urlencode "scope=$(out api_scope)" | json j.access_token
}

# revision <activate|deactivate> <app>
revision() {
  local name
  name="$(az containerapp show --subscription "$SUB" -g "$RG" -n "$2" --query properties.latestRevisionName -o tsv)"
  az containerapp revision "$1" --subscription "$SUB" -g "$RG" -n "$2" --revision "$name" -o none
}
replicas() {
  az containerapp replica list --subscription "$SUB" -g "$RG" -n "$1" --query 'length(@)' -o tsv 2>/dev/null || echo 0
}

resources() {
  echo "# Captured $(date -u +%FT%TZ)"
  echo "# Resources in $RG"
  az resource list --subscription "$SUB" -g "$RG" --query '[].{kind:type,name:name}' -o table
  echo; echo "# Container apps"
  az containerapp list --subscription "$SUB" -g "$RG" --query '[].{app:name,state:properties.runningStatus,external:properties.configuration.ingress.external,transport:properties.configuration.ingress.transport}' -o table
  echo; echo "# PostgreSQL"
  az postgres flexible-server list --subscription "$SUB" -g "$RG" --query '[].{name:name,version:version,sku:sku.name,state:state,publicAccess:network.publicNetworkAccess}' -o table
  echo; echo "# Entra ID app registrations"
  az ad app list --filter "startswith(displayName,'tti-')" --query '[].{name:displayName,roles:length(appRoles),spaRedirects:length(spa.redirectUris)}' -o table
  echo; echo "# Key Vault secrets (names only)"
  az keyvault secret list --subscription "$SUB" --vault-name "$(out key_vault)" --query '[].name' -o tsv
}

# query <KQL>: tab separated rows. Uses the REST API, because the CLI command needs a preview extension.
query() {
  az rest --method post --resource https://api.loganalytics.io --url "https://api.loganalytics.io/v1/workspaces/$(out workspace_id)/query" \
    --body "$(node -p 'JSON.stringify({query: process.argv[1]})' "$1")" |
    json '[j.tables[0].columns.map(c=>c.name),...j.tables[0].rows].map(r=>r.join("\t")).join("\n")'
}
log_analytics() {
  echo "# Console logs of the worker about order $DRILL_ORDER"
  query "ContainerAppConsoleLogs_CL | where ContainerAppName_s == 'worker' and Log_s has '$DRILL_ORDER' | order by TimeGenerated asc | project TimeGenerated, Log_s | take 30"
  echo; echo "# Spans per service and operation from Application Insights"
  query "union AppRequests, AppDependencies | summarize spans=count(), avg_ms=round(avg(DurationMs),1) by service=AppRoleName, Name | order by spans desc | take 25"
}
