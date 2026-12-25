#!/usr/bin/env bash
# Formats the code with the Biome version of the lockfile, inside the test image.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
docker build -q --target test -t tti/test:local . >/dev/null
docker run --rm -e NO_COLOR=1 -v "$(host_path "$PWD"):/src" tti/test:local bash -c '
  pnpm biome check --write . ; code=$?
  tar cf - --exclude=node_modules apps packages db stubs tools tests keycloak *.json vitest.config.ts | tar xf - -C /src; exit $code'
