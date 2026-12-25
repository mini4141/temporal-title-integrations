# Temporal Title Integrations

[![CI](https://github.com/mini4141/temporal-title-integrations/actions/workflows/ci.yml/badge.svg)](https://github.com/mini4141/temporal-title-integrations/actions/workflows/ci.yml)

A multitenant platform for title orders. A durable workflow asks three outside providers that speak REST, GraphQL and SOAP, checks and merges their answers, and streams the progress to an Angular portal where a reviewer corrects and releases the report.

**The point:** an order survives a provider outage and a worker crash, and finishes exactly once. See the [drill log](proof/phase1-local/logs/drill.txt).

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

## Quickstart

Needs Docker, Bash and Node.js 22 or newer (for the scripts; the services run on Node.js 26 in containers).

```bash
scripts/dev-up.sh      # build, start, move the legacy orders
scripts/test-all.sh    # types, lint, unit, workflow, database, browser, drill
scripts/dev-down.sh    # stop and remove the data
```

Portal: <http://localhost:8088>. Users: `ana` (Harbor, admin), `rio` (Harbor, reviewer), `cora` (Cove, admin). The password is `DEMO_PASSWORD` in `.local/.env`. Temporal UI: <http://localhost:8233>. Mail: <http://localhost:8025>. Traces: <http://localhost:16686>.

A parcel number that starts with `BAD` makes the court provider answer in the wrong shape.

## Layout

| Path | Content |
|---|---|
| `apps/api` | Fastify: REST with OpenAPI, GraphQL, Server-Sent Events, token checks |
| `apps/worker` | Temporal workflow and activities |
| `apps/portal` | Angular 19 portal behind nginx |
| `packages/adapters`, `packages/schemas` | One adapter per protocol, JSON Schemas |
| `db`, `tools/migrate` | Migrations with row level security, move from MySQL |
| `stubs` | The three providers and the webhook sink |
| `infra` | Terraform for Azure and Entra ID |

## Azure

```bash
az login
scripts/deploy.sh
scripts/capture-proof.sh phase2-cloud
scripts/destroy.sh && scripts/verify-destroyed.sh
```

More: [proof index](proof/README.md), [technical write-up](docs/PORTFOLIO.md), [decisions](docs/DECISIONS.md).
