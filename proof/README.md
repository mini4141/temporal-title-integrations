# Proof index

Everything here is produced by `scripts/test-all.sh` and `scripts/capture-proof.sh`. Ids, tokens, passwords and addresses are redacted.

## Phase 1: local

| Artifact | What it proves |
|---|---|
| [screenshots/01-dashboard.png](phase1-local/screenshots/01-dashboard.png) | Orders of one tenant with live state, a rejected provider and migrated legacy orders |
| [screenshots/02-temporal-history.png](phase1-local/screenshots/02-temporal-history.png) | The drill order in Temporal: four attempts at the court provider, the release signal, the review timer |
| [screenshots/03-review-form.png](phase1-local/screenshots/03-review-form.png) | Validation in the review editor |
| [screenshots/04-tenant-a-theme.png](phase1-local/screenshots/04-tenant-a-theme.png) | Brand A, on the admin page |
| [screenshots/05-tenant-b-mobile.png](phase1-local/screenshots/05-tenant-b-mobile.png) | Brand B at phone size |
| [screenshots/06-drill-order.png](phase1-local/screenshots/06-drill-order.png) | The drill order in the portal, with every attempt and one message per channel |
| [screenshots/07-trace.png](phase1-local/screenshots/07-trace.png) | One OpenTelemetry trace across API, workflow, activities and database |
| [logs/drill.txt](phase1-local/logs/drill.txt) | The headline: provider down, worker killed, order finished exactly once |
| [logs/worker.txt](phase1-local/logs/worker.txt) | Structured JSON logs of the worker about the drill order |
| [logs/auth.txt](phase1-local/logs/auth.txt) | Token claims, refused and accepted requests, tenants kept apart |
| [logs/explain.txt](phase1-local/logs/explain.txt) | GIN index used by the search function, and not usable under row level security |
| [logs/migration.txt](phase1-local/logs/migration.txt) | MySQL and PostgreSQL row counts match; a second run inserts nothing |
| [logs/headers.txt](phase1-local/logs/headers.txt) | Content security policy and the other security headers |
| [logs/openapi.json](phase1-local/logs/openapi.json) | The OpenAPI document of the running API |
| [logs/ci-run.txt](phase1-local/logs/ci-run.txt) | The CI run on `main` |
| [tests/unit.xml](phase1-local/tests/unit.xml) | Adapters against the stub providers, JSON Schemas, form mapping |
| [tests/workflow.xml](phase1-local/tests/workflow.xml) | Retry, signal, timer and rejected payload with skipped time |
| [tests/integration.xml](phase1-local/tests/integration.xml) | Row level security, idempotency, roles, versions and events on a real PostgreSQL |
| [tests/playwright.xml](phase1-local/tests/playwright.xml) | Sign-in, create, correct, release; roles; no token in browser storage |

## Phase 2: Azure

| Artifact | What it proves |
|---|---|
| [screenshots/01-cloud-dashboard.png](phase2-cloud/screenshots/01-cloud-dashboard.png) | The portal on Container Apps with live orders |
| [screenshots/02-cloud-drill.png](phase2-cloud/screenshots/02-cloud-drill.png) | The cloud drill order: outage, gap without a worker, recovery, one message per channel |
| [screenshots/03-cloud-temporal-history.png](phase2-cloud/screenshots/03-cloud-temporal-history.png) | The same order in Temporal, worked on by two workers |
| [screenshots/04-cloud-entra-sign-in.png](phase2-cloud/screenshots/04-cloud-entra-sign-in.png) | The portal's own redirect is accepted by Entra ID |
| [logs/cloud-drill.txt](phase2-cloud/logs/cloud-drill.txt) | Provider and worker revisions deactivated, order finished exactly once |
| [logs/auth.txt](phase2-cloud/logs/auth.txt) | Tokens issued by Entra ID: claims, refused and accepted requests |
| [logs/log-analytics.txt](phase2-cloud/logs/log-analytics.txt) | Worker logs and OpenTelemetry spans read back from Azure Monitor |
| [logs/headers.txt](phase2-cloud/logs/headers.txt) | Security headers of the public portal |
| [tests/playwright.xml](phase2-cloud/tests/playwright.xml) | The browser tests against Azure, with Entra ID tokens of service clients |
| [resources.txt](phase2-cloud/resources.txt) | Deployed resources, app registrations, names of the vault secrets |

## Phase 3: destroy

| Artifact | What it proves |
|---|---|
| [verify-destroyed.txt](phase3-destroy/verify-destroyed.txt) | Resource group, tagged resources, vault and app registrations are gone, also from the recycle bins |
