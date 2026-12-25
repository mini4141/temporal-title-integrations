# SPECS.md: Temporal Title Integrations

## 1. Summary

Staff at a title company open an order for a property; the system gathers records from several outside providers, merges them and lets a reviewer fix fields and release the report. Each customer organisation has its own branding, users and data. Notifications go to email and webhook sinks.

**Demo story:**
1. Sign in with single sign-on as a tenant admin and as a reviewer.
2. Create an order; progress streams live into the portal.
3. Stop the SOAP provider and kill the worker.
4. Restart both; the order finishes once.
5. The reviewer corrects a field in a validated form and releases the report.

## 2. Requirement coverage matrix

Each row is a requirement found in the mapped jobs, in generic words (no company names). `Covered by` points to code or config. `Proof` points to a file in `proof/`.

| Requirement | Covered by | Proof |
|---|---|---|
| Node.js 22 to 26 and TypeScript, native Temporal API | `api/`, `worker/` | `phase1-local/tests/` |
| Temporal.io durable workflows | `worker/workflows/` | Temporal UI screenshot |
| PostgreSQL JSONB, GIN indexes, state correlation tables | `db/` | `logs/explain.txt` |
| REST, GraphQL and XML/SOAP integration | `adapters/` | adapter test report |
| OIDC and OAuth 2.0 federation (Entra ID), JWT/JWKS | `api/auth/` | `logs/auth.txt` |
| Distributed-system patterns (retry, idempotency, outbox) | worker and API | drill log |
| Automated integration test suites | Testcontainers | test reports |
| Real-time telemetry with SSE | `api/events` | screenshot |
| Angular and TypeScript | `portal/` | screenshots |
| RxJS and Reactive Forms | review editor | screenshot |
| OIDC in the single-page app and client-side RBAC | guards and directives | Playwright report |
| Data-dense dashboard with editing workflows | orders grid | screenshot |
| CSS/SCSS architecture, responsive, white-label themes | `portal/styles/` | two-tenant screenshots |
| Playwright and unit testing | `tests/e2e` | report |
| Secure frontend practices | CSP, in-memory tokens, PKCE | `logs/headers.txt` |
| Node.js backend-for-frontend with Angular | `api/` | architecture |
| Migration from a legacy MySQL store | `tools/migrate/` | `logs/migration.txt` |

Mapped jobs (internal, kept out of the repo): 9, 17. Headline items: Temporal with Node.js 26, PostgreSQL JSONB, OIDC, Angular.

## 3. Architecture

```mermaid
flowchart LR
  UI[Angular portal] -->|REST, GraphQL, SSE| API[Fastify API]
  API --> IdP[Keycloak or Entra ID]
  API -->|start, signal| T[Temporal]
  T --> W[Worker]
  W -->|REST| P1[Tax stub]
  W -->|GraphQL| P2[Records stub]
  W -->|SOAP| P3[Legacy court stub]
  W --> PG[(PostgreSQL JSONB)]
  W --> N[Notification router]
```

## 4. Repository layout

```
apps/api/  apps/worker/  apps/portal/
packages/adapters/  packages/schemas/
stubs/  db/  tools/migrate/
tests/e2e/
infra/  scripts/  docs/  proof/
```

## 5. Features (end-to-end)

### F1: Sign-in and tenants
- Authorization code with PKCE; API validates tokens against JWKS; roles admin and reviewer.
- **Accept:** a reviewer cannot open the admin screen or call its API.

### F2: Order workflow
- Workflow fans out to three providers with retries, waits for reviewer release by signal, escalates on a timer computed with the `Temporal` API.
- **Accept:** the Temporal history shows retries and the signal.

### F3: Provider adapters and normalisation
- One adapter per protocol; JSON Schema validation; raw payload cached immutably.
- **Accept:** a malformed payload is rejected and shown in the portal.

### F4: Orders dashboard and review editor
- Filterable grid, live status by SSE, dynamic Reactive Form with validation, GraphQL order detail.
- **Accept:** the Playwright test edits and releases an order.

### F5: Branding and responsive layout
- SCSS tokens per tenant; phone and desktop layouts.
- **Accept:** two screenshots show two brands.

### F6: Notifications and migration
- Router sends to a mail catcher and a webhook sink with an outbox; script moves legacy MySQL orders into PostgreSQL with counts checked.
- **Accept:** each order notifies once; row counts match.

## 6. Data model

- `tenants(id, slug, theme jsonb)`
- `orders(id, tenant_id, number, state, workflow_id)`
- `provider_payloads(id, order_id, provider, raw jsonb, received_at)` insert-only
- `documents(order_id, version, body jsonb)` with a GIN index
- `outbox(id, order_id, channel, sent_at)`

## 7. Interfaces

- **REST:** `/api/orders`, `/api/orders/:id/release`, `/api/events` (SSE).
- **GraphQL:** `order(id)`, `searchDocuments(filter)`.
- **UI:** dashboard, order review, tenant admin.

## 8. Test plan

| Layer | Test |
|---|---|
| unit | adapters and schema validation |
| workflow | time-skipping test of retry, signal and timer |
| integration | row level security and idempotent start on Testcontainers |
| e2e | Playwright sign-in, create, review, release |
| headline | provider outage plus worker crash drill |

## 9. Phase 1: Local

`docker compose` runs PostgreSQL, MySQL (legacy source), Temporal dev server, Keycloak, the three stubs, a mail catcher, API, worker and portal.

- [ ] `tests/`: Vitest, workflow and Playwright reports
- [ ] `logs/`: drill, migration counts, EXPLAIN plans, auth and security headers
- [ ] `screenshots/`:
  - `01-dashboard.png` orders with live status
  - `02-temporal-history.png` retries during the outage
  - `03-review-form.png` validation in the editor
  - `04-tenant-a-theme.png` brand A
  - `05-tenant-b-mobile.png` brand B on a phone size

## 10. Phase 2: Cloud (Azure)

| Local | Azure |
|---|---|
| Compose services | Container Apps |
| PostgreSQL container | PostgreSQL Flexible Server |
| Keycloak | Microsoft Entra ID app registrations |
| `.env` | Key Vault |
| container logs | Log Analytics |

`scripts/deploy.sh`:
1. Apply Terraform.
2. Build and push images to ACR.
3. Run migrations and seed two tenants.
4. Run the smoke test, Playwright and the drill (deactivate the worker revision).

- [ ] `screenshots/01-cloud-dashboard.png`, `02-cloud-drill.png`
- [ ] `logs/cloud-drill.txt`, `resources.txt`

## 11. Phase 3: Destroy

`scripts/destroy.sh` runs `terraform destroy`, removes app registrations and purges Key Vault. `verify-destroyed.sh` checks `az group exists` is false, no leftover app registration and no soft-deleted vault.

## 12. Out of scope

No real public records, payments, document OCR or production mail.
