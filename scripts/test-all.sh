#!/usr/bin/env bash
# Runs the local test layers and exits non-zero on failure. Without arguments: all of them.
# Layers: static unit workflow integration (need Docker only), e2e drill (need scripts/dev-up.sh)
# Reports go to ci-out/tests, or to $OUT_DIR/tests.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
OUT="${OUT_DIR:-ci-out}"
mkdir -p "$OUT/tests"
[ $# -gt 0 ] || set -- static unit workflow integration e2e drill

node_run() {
  docker run --rm --label project=temporal-title-integrations -v "$(host_path "$PWD/$OUT/tests"):/out" \
    -v /var/run/docker.sock:/var/run/docker.sock --add-host host.docker.internal:host-gateway \
    -e TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal -e TEST_OUT=/out -e TEST_LAYER -e NO_COLOR=1 -e FORCE_COLOR=0 tti/test:local bash -c "$1"
}
layer() {
  case "$1" in
    static) node_run 'pnpm typecheck && pnpm lint && pnpm --filter @title/portal typecheck' ;;
    unit) TEST_LAYER=unit node_run 'pnpm vitest run packages apps/portal' ;;
    workflow) TEST_LAYER=workflow node_run 'pnpm vitest run apps/worker' ;;
    integration) TEST_LAYER=integration node_run 'pnpm vitest run tests/integration' ;;
    e2e) JUNIT=tests/playwright.xml scripts/playwright.sh portal.spec.ts ;;
    drill) scripts/drill.sh ;;
    *) echo "unknown layer $1" >&2; return 2 ;;
  esac
}

if [[ " $* " =~ \ (static|unit|workflow|integration)\  ]]; then docker build -q --target test -t tti/test:local . >/dev/null; fi
# The container layers share nothing, so they run at the same time. e2e and the drill use one stack, so they take turns.
declare -A PIDS
FAILED=()
for name in "$@"; do
  case "$name" in static | unit | workflow | integration) layer "$name" > "$OUT/tests/$name.log" 2>&1 & PIDS[$name]=$! ;; esac
done
for name in "$@"; do
  echo "== $name"
  if [ -n "${PIDS[$name]:-}" ]; then
    wait "${PIDS[$name]}" || FAILED+=("$name")
    tail -n "${LINES_SHOWN:-15}" "$OUT/tests/$name.log"
  else
    layer "$name" || FAILED+=("$name")
  fi
done
[ ${#FAILED[@]} = 0 ] || { echo "FAILED: ${FAILED[*]}"; exit 1; }
echo "all layers passed: $*"
