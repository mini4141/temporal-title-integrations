# Temporal Title Integrations

**A multitenant platform for title orders. Durable workflows ask three outside providers that speak REST, GraphQL and SOAP, and an Angular portal shows the progress live. Take a provider down and kill the worker in the middle of an order, and the order still finishes exactly once.**

Repository: https://github.com/mini4141/temporal-title-integrations

## The problem

A title search depends on systems that nobody on the team controls. One speaks REST, one GraphQL, one SOAP with US dates and amounts as text. They are slow, they go away for hours, and sometimes they answer in the wrong shape. Staff still need one report per order, and a customer must not get the same notice twice.

The one provable behaviour: **with the SOAP provider down and the worker killed mid-order, the order completes after both return, with one stored answer per provider and one notification per channel.** The providers are stubs written for this project, and all data is synthetic.

## Architecture

```mermaid
flowchart LR
  UI[Angular portal] -->|REST, GraphQL, SSE| API[Fastify API]
  UI -->|code flow with PKCE| IdP[Keycloak or Entra ID]
  API -->|JWKS| IdP
  API -->|start, signal| T[Temporal]
  T --> W[Worker]
  W -->|REST| P1[Tax]
  W -->|GraphQL| P2[Records]
  W -->|SOAP| P3[Court]
  W --> PG[(PostgreSQL)]
  PG -->|NOTIFY| API
  W -->|outbox| N[Email and webhook]
```

1. The API stores the order and starts a workflow whose id is built from tenant and order number.
2. The workflow asks the three providers at the same time. Each has its own retries, so a slow one does not hold up the others.
3. Each raw answer is stored once, turned into a common shape and checked against a JSON Schema.
4. The merged report waits for a reviewer. A timer escalates it at 17:00 on the next business day in the tenant's time zone.
5. The reviewer corrects fields, which creates a new version, and releases the report. That sends a signal to the workflow.
6. The release and its outbox rows are one transaction. Then each channel is notified.

## How an order finishes exactly once

- **Starting twice is starting once.** Temporal refuses a second run of the same workflow id. A repeated request gets the first order back.
- **A crash loses no progress.** Temporal keeps the history. A new worker replays it and continues at the step that was open.
- **Activities can repeat.** Every write is an upsert, a conditional update or ignored on conflict. A unique key allows one payload per provider and one outbox row per channel.
- **The count comes from the receiver.** The drill asks the webhook sink and the mail catcher how many messages arrived. It does not trust the sender's own tables.

One limit remains, as in any system that sends messages: a crash between sending and recording it would repeat that message. Every attempt therefore carries the same key, so a receiver can drop the copy.

## Tenants and sign-in

- PostgreSQL row level security separates tenants. The services connect with a role that sees nothing until a transaction names its tenant.
- Keycloak runs locally and Microsoft Entra ID in the cloud. Both put roles such as `harbor.reviewer` into the token, so tenant and role come from one signed claim and the API has one code path.
- The portal uses the authorization code flow with PKCE and keeps tokens in memory only. A strict content security policy with a nonce per request covers the rest.
- Each tenant brings two colours. All other brand shades are mixed from them in SCSS.

## Results

| Drill | Result |
|---|---|
| Laptop: provider stopped, worker killed with SIGKILL | the third attempt was lost with the worker; the fourth, by a new worker, succeeded |
| Azure: revisions of provider and worker deactivated | about a minute without a worker; the seventh attempt succeeded, 96 s from start to finish |
| Both | 3 stored answers, a repeated request starts nothing, 1 email and 1 webhook counted by the receiver |
| Move from MySQL | 60 of 60 orders for two tenants; a second run inserts none |
| JSON search over 20,000 documents | answered through the GIN index in under 1 ms |

In the cloud the API accepts only access tokens issued by Entra ID. The automated browser tests do not type a password there: they answer the redirect themselves and present a real token of a service client with the same role. A [separate check](../proof/phase2-cloud/screenshots/04-cloud-entra-sign-in.png) shows that the unmodified portal reaches the Entra ID sign-in page. A sign-in by a person in the cloud was not tested; locally it is, against Keycloak.

## Stack and requirements

| Requirement in the target role | Where it is shown |
|---|---|
| Node.js 26, TypeScript, native `Temporal` dates | Backend runs as TypeScript without a build step; review deadline across weekends and clock changes |
| Durable workflows | Temporal.io activities, retries, signal, timer, idempotent ids, tests with skipped time |
| REST, GraphQL and SOAP integration | One adapter per protocol, tested over HTTP |
| PostgreSQL | JSONB with a GIN index, row level security, insert-only payloads, `EXPLAIN` plans |
| OIDC, OAuth 2.0, JWT | Keycloak and Entra ID, JWKS validation, roles in API and portal |
| Real-time updates | PostgreSQL `NOTIFY` to Server-Sent Events |
| Angular, RxJS, Reactive Forms | Orders grid, review editor built from a section list, route guards and a role directive |
| SCSS and white label | Design tokens, two brands, tables that become cards on a phone |
| Legacy migration | MySQL to PostgreSQL with checked counts, safe to repeat |
| Testing | Vitest, Temporal test environment, Testcontainers, Playwright, outage drill in CI |
| Observability | OpenTelemetry traces across API, workflow and activities; JSON logs; Azure Monitor |
| Azure and infrastructure as code | Terraform for Container Apps, PostgreSQL Flexible Server, Key Vault, ACR, Entra ID, Log Analytics |

## Screenshots

| | |
|---|---|
| Orders with live state | ![Dashboard](../proof/phase1-local/screenshots/01-dashboard.png) |
| The drill order in Temporal | ![Temporal history](../proof/phase1-local/screenshots/02-temporal-history.png) |
| The same order in the portal | ![Drill order](../proof/phase1-local/screenshots/06-drill-order.png) |
| Validation in the review editor | ![Review form](../proof/phase1-local/screenshots/03-review-form.png) |
| Second brand on a phone | ![Mobile](../proof/phase1-local/screenshots/05-tenant-b-mobile.png) |
| One trace across all services | ![Trace](../proof/phase1-local/screenshots/07-trace.png) |
| The portal on Azure | ![Cloud dashboard](../proof/phase2-cloud/screenshots/01-cloud-dashboard.png) |

## What was hard

- **Row level security switches the JSON index off.** PostgreSQL runs the tenant filter before any operator that could leak data, and JSONB `@>` counts as one. The restricted role could therefore never use the GIN index. A small function owned by the schema owner applies the tenant filter itself and gets the index back. The [query plans](../proof/phase1-local/logs/explain.txt) show both cases.
- **A clock that must not be read.** Workflow code runs again on every replay, so it may not ask for the real time. The SDK replaces `Date`, but not the new `Temporal.Now`. The deadline is therefore calculated from `Date.now()` with `Temporal` types.
- **An email that seemed lost.** The first drill counted one webhook and no email. The mail had arrived; the mail catcher's report about it was dropped, because a setting that looked like a rate limit was a minimum pause between reports.
- **One port per container app.** Temporal and the mail catcher each serve two. The Temporal UI became its own app, and the mail catcher reports every message to the webhook sink.

## Cloud cost

The stack existed for 47 minutes, 28 of them spent on deletion, mostly waiting for the Container Apps environment. The estimate from public hourly prices is about US$0.40, and under US$1 with rounding. It covers one two-core PostgreSQL server, ten small container apps, a Basic registry, a Key Vault and the logs. There is no NAT gateway, and every resource is removed by one script and checked by another.

## How to reproduce

```bash
scripts/dev-up.sh            # portal on http://localhost:8088
scripts/drill.sh             # outage, crash, recovery
scripts/test-all.sh          # every test layer
scripts/deploy.sh            # Azure, after az login
scripts/capture-proof.sh phase2-cloud
scripts/destroy.sh && scripts/verify-destroyed.sh
```

The [proof index](../proof/README.md) lists every artifact.
