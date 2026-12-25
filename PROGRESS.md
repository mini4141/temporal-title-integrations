# Progress

Cloud window: 2026-12-25 10:21 to 11:08 UTC, 47 minutes. Verified empty afterwards.

## Machine baseline (2026-12-25, before the build)

- Free on C: 43 GB of 238 GB. `docker_data.vhdx`: 11.06 GiB.
- Docker: 3 images (2.84 GB), 3 containers, 10 volumes (889 MB), 0 B build cache, network `kind` present, no kind cluster.
- Containers: `roblox-trend-analytics-postgres-1`, `casebook-embeddings`, `casebook-vector-db`.

## Phases

- [x] Phase 0, scaffold
- [x] Phase 1, local
- [x] Phase 2, cloud showcase
- [x] Phase 3, destroy
- [x] Phase 4, write-up

## Coverage (SPECS.md section 2)

- [x] Node.js 26, TypeScript, native Temporal API: `apps/`, `apps/worker/src/workflows/deadline.ts`
- [x] Temporal.io durable workflows: `apps/worker/src/workflows/`
- [x] PostgreSQL JSONB, GIN index, state correlation: `db/migrations/`, `logs/explain.txt`
- [x] REST, GraphQL and SOAP integration: `packages/adapters/`
- [x] OIDC, OAuth 2.0, JWT and JWKS: `apps/api/src/auth.ts`, `logs/auth.txt`
- [x] Retry, idempotency, outbox: `apps/worker/src/activities.ts`, drill log
- [x] Automated integration tests: `tests/integration/`
- [x] Real-time telemetry with SSE: `apps/api/src/events.ts`
- [x] Angular and TypeScript: `apps/portal/`
- [x] RxJS and Reactive Forms: `apps/portal/src/app/review/`
- [x] OIDC in the browser, client-side RBAC: `apps/portal/src/app/core/`
- [x] Data-dense dashboard with editing: `apps/portal/src/app/dashboard/`
- [x] SCSS architecture, responsive, white label: `apps/portal/src/styles/`
- [x] Playwright and unit tests: `tests/e2e/`, test reports
- [x] Secure frontend practices: `apps/portal/nginx.conf.template`, `logs/headers.txt`
- [x] Backend for frontend: `apps/api/`
- [x] Migration from legacy MySQL: `tools/migrate/`, `logs/migration.txt`

## Phase 1 proof (SPECS.md section 9)

- [x] `tests/`: Vitest, workflow and Playwright reports
- [x] `logs/`: drill, migration counts, EXPLAIN plans, auth and security headers
- [x] `screenshots/01-dashboard.png`
- [x] `screenshots/02-temporal-history.png`
- [x] `screenshots/03-review-form.png`
- [x] `screenshots/04-tenant-a-theme.png`
- [x] `screenshots/05-tenant-b-mobile.png`

## Phase 2 proof (SPECS.md section 10)

- [x] `screenshots/01-cloud-dashboard.png`, `02-cloud-drill.png`
- [x] `logs/cloud-drill.txt`, `resources.txt`

## Phase 3 (SPECS.md section 11)

- [x] `scripts/destroy.sh`, `phase3-destroy/verify-destroyed.txt` with nothing left
