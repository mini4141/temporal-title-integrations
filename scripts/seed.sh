#!/usr/bin/env bash
# Moves the legacy orders into PostgreSQL. The two tenants come with the database migration.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
docker compose run --rm --no-deps legacy-migrate | tee -a .local/migration.txt
