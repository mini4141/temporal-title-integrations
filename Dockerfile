# deps: manifests and dependencies; app: api, worker, stubs and tools; portal: static files behind nginx
FROM node:26-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@12.3.4
WORKDIR /repo
ENV CI=true
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/portal/package.json apps/portal/
COPY packages/adapters/package.json packages/adapters/
COPY packages/platform/package.json packages/platform/
COPY packages/schemas/package.json packages/schemas/
COPY db/package.json db/
COPY stubs/package.json stubs/
COPY tools/migrate/package.json tools/migrate/
COPY tests/e2e/package.json tests/e2e/
COPY tests/integration/package.json tests/integration/

FROM base AS test
RUN pnpm install --frozen-lockfile
COPY . .

FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter="@title/api..." --filter="@title/worker..." --filter="@title/stubs..." --filter="@title/migrate..." --filter="@title/db..."

FROM node:26-bookworm-slim AS app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=prod-deps /repo ./
COPY packages packages
COPY db db
COPY stubs stubs
COPY tools tools
COPY apps/api apps/api
COPY apps/worker apps/worker
USER node

FROM test AS portal-build
RUN pnpm --filter @title/portal build

FROM nginx:1.29-alpine AS portal
COPY apps/portal/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=portal-build /repo/apps/portal/dist/portal/browser /usr/share/nginx/html
