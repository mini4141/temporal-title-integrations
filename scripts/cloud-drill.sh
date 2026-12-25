#!/usr/bin/env bash
# The headline drill in Azure: the SOAP provider and the worker go away by deactivating their revisions.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
source scripts/lib-azure.sh
cloud_env
TOKEN="$(json 'j["harbor-reviewer"]' <<<"$TOKENS")"
say() { echo "$(date -u +%T) $*"; }
drill() { TOKEN="$TOKEN" node tests/drill/drill.ts "$1" "$DRILL_ORDER"; }
gone() { for _ in $(seq 40); do [ "$(replicas "$1")" = 0 ] && return 0; sleep 3; done; echo "$1 still runs" >&2; return 1; }

say "deactivate the SOAP provider"
revision deactivate court
gone court
drill start
drill wait-retry
say "deactivate the worker"
revision deactivate worker
gone worker
say "no worker is running:"
drill status
say "activate both"
revision activate court
revision activate worker
drill finish
