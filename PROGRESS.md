# Progress

## Machine baseline (2026-12-25, before the build)

- Free on C: 43 GB of 238 GB. `docker_data.vhdx`: 11.06 GiB.
- Docker: 3 images (2.84 GB), 3 containers, 10 volumes (889 MB), 0 B build cache, network `kind` present, no kind cluster.
- Containers: `roblox-trend-analytics-postgres-1`, `casebook-embeddings`, `casebook-vector-db`.

## Phases

- [x] Phase 0, scaffold
- [ ] Phase 1, local
- [ ] Phase 2, cloud showcase
- [ ] Phase 3, destroy
- [ ] Phase 4, write-up

## Coverage (SPECS.md section 2)

- [ ] Node.js 26, TypeScript, native Temporal API: `apps/`, `apps/worker/src/workflows/deadline.ts`
- [ ] Temporal.io durable workflows: `apps/worker/src/workflows/`
- [ ] PostgreSQL JSONB, GIN index, state correlation: `db/migrations/`, `logs/explain.txt`
- [ ] REST, GraphQL and SOAP integration: `packages/adapters/`
- [ ] OIDC, OAuth 2.0, JWT and JWKS: `apps/api/src/auth.ts`, `logs/auth.txt`
- [ ] Retry, idempotency, outbox: `apps/worker/src/activities.ts`, drill log
- [ ] Automated integration tests: `tests/integration/`
- [ ] Real-time telemetry with SSE: `apps/api/src/events.ts`
- [ ] Angular and TypeScript: `apps/portal/`
- [ ] RxJS and Reactive Forms: `apps/portal/src/app/review/`
- [ ] OIDC in the browser, client-side RBAC: `apps/portal/src/app/core/`
- [ ] Data-dense dashboard with editing: `apps/portal/src/app/dashboard/`
- [ ] SCSS architecture, responsive, white label: `apps/portal/src/styles/`
- [ ] Playwright and unit tests: `tests/e2e/`, test reports
- [ ] Secure frontend practices: `apps/portal/nginx.conf.template`, `logs/headers.txt`
- [ ] Backend for frontend: `apps/api/`
- [ ] Migration from legacy MySQL: `tools/migrate/`, `logs/migration.txt`

## Phase 1 proof (SPECS.md section 9)

- [ ] `tests/`: Vitest, workflow and Playwright reports
- [ ] `logs/`: drill, migration counts, EXPLAIN plans, auth and security headers
- [ ] `screenshots/01-dashboard.png`
- [ ] `screenshots/02-temporal-history.png`
- [ ] `screenshots/03-review-form.png`
- [ ] `screenshots/04-tenant-a-theme.png`
- [ ] `screenshots/05-tenant-b-mobile.png`

## Phase 2 proof (SPECS.md section 10)

- [ ] `screenshots/01-cloud-dashboard.png`, `02-cloud-drill.png`
- [ ] `logs/cloud-drill.txt`, `resources.txt`

## Phase 3 (SPECS.md section 11)

- [ ] `scripts/destroy.sh`, `phase3-destroy/verify-destroyed.txt` with nothing left
