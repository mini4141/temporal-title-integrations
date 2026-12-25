#!/usr/bin/env bash
# Stops the stack and removes its data.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
make_env
docker compose --profile '*' down -v --remove-orphans
rm -f .local/migration.txt
