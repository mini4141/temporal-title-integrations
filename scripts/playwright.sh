#!/usr/bin/env bash
# Runs Playwright in its container: playwright.sh <spec> [arguments]. JUNIT and SHOTS_DIR are paths in the repo.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
ARGS=(--rm --ipc host --label project=temporal-title-integrations -v "$(host_path "$PWD"):/repo:ro" -v tti-e2e:/e2e -w /e2e)
[ "${TARGET:-local}" = cloud ] || ARGS+=(--network tti_default -e "DEMO_PASSWORD=$(local_env DEMO_PASSWORD)")
mkdir -p ci-out
docker run "${ARGS[@]}" -v "$(host_path "$PWD/${OUT_DIR:-ci-out}"):/out" \
  -e TARGET -e BASE_URL -e TOKENS -e DRILL_ORDER -e TEMPORAL_UI_URL -e SHOTS_DIR=/out${SHOTS:+/$SHOTS} -e JUNIT="/out/${JUNIT:-tests/ignore.xml}" \
  "$PLAYWRIGHT_IMAGE" bash -c '
    cp /repo/tests/e2e/*.ts /repo/tests/e2e/package.json . &&
    { [ -d node_modules/@playwright/test ] || npm install --no-audit --no-fund --silent; } &&
    NPM_CONFIG_UPDATE_NOTIFIER=false npx playwright test "$@"' _ "$@"
