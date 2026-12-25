#!/usr/bin/env bash
# Builds and starts everything. Portal: http://localhost:8088, users ana, rio and cora, password in .local/.env
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
make_env
docker compose build --quiet api portal
docker compose up -d --wait --no-build
scripts/seed.sh
echo "portal http://localhost:8088  temporal http://localhost:8233  mail http://localhost:8025  traces http://localhost:16686"
