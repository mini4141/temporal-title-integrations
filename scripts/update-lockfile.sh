#!/usr/bin/env bash
# Rewrites pnpm-lock.yaml with the Node and pnpm versions of the images, so the PC needs neither.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh
docker run --rm -v "$(host_path "$PWD"):/src" node:26-bookworm-slim bash -c '
  mkdir /w && cd /src && tar cf - pnpm-lock.yaml pnpm-workspace.yaml $(find . -name package.json -not -path "*/node_modules/*") | tar xf - -C /w
  cd /w && npm install -g --silent pnpm@12.3.4 && pnpm install --lockfile-only && cp pnpm-lock.yaml /src/'
