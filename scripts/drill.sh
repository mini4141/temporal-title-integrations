#!/usr/bin/env bash
# Headline drill: the SOAP provider goes down, the worker is killed mid-order, both return, the order finishes once.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
ORDER="${DRILL_ORDER:-DRILL-$(date -u +%H%M%S)}"
say() { echo "$(date -u +%T) $*"; }
drill() { TOKEN="$TOKEN" node tests/drill/drill.ts "$1" "$ORDER"; }
TOKEN="$(local_token harbor-reviewer)"

say "stop the SOAP provider"
docker compose stop -t 1 court 2>/dev/null
drill start
drill wait-retry
say "SIGKILL the worker"
docker compose kill -s KILL worker 2>/dev/null
sleep 6
say "still down, nobody works on the order:"
drill status
say "start the SOAP provider and a new worker"
docker compose start court worker 2>/dev/null
drill finish
echo "workflow runs with this id: $(docker compose exec -T temporal temporal workflow list --query "WorkflowId='order-harbor-$ORDER'" -o json | json j.length)"
