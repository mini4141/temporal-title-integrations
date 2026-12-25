# Decisions

| Date | Decision | Reason |
|---|---|---|
| 2026-12-25 | Node.js 26, pnpm, the Temporal CLI and Playwright run in containers; nothing is installed on the host. | The PC stays unchanged and every machine gets the same versions. |
| 2026-12-25 | Backend code runs as TypeScript directly on Node.js 26 (type stripping); `tsc` only checks. | No build step for the API, worker, stubs and tools. The portal still needs the Angular build. |
| 2026-12-25 | Workflow code uses `Date.now()` plus the `Temporal` types, never `Temporal.Now`. | The Temporal SDK replays `Date` inside workflows; `Temporal.Now` would read the real clock and break determinism. |
| 2026-12-25 | Tenant and role come from one token claim, for example `harbor.reviewer`. | Keycloak realm roles and Entra ID app roles produce the same claim, so the API has one code path. |
| 2026-12-25 | `search_documents()` is a security definer function that filters by tenant itself. | PostgreSQL runs row level security before operators that are not leakproof, such as JSONB `@>`, so the restricted role could never use the GIN index (`logs/explain.txt`). |
| 2026-12-25 | Server-Sent Events are read with `fetch`, not `EventSource`. | `EventSource` cannot send an Authorization header, and a token must not appear in a URL. |
| 2026-12-25 | Tokens are kept in memory; a reload signs in again through the session at the identity provider. | Nothing in browser storage for a script to steal. |
| 2026-12-25 | A malformed answer is stored, rejected and not retried; the order continues without it. | Asking again returns the same answer. The reviewer completes that part by hand. |
| 2026-12-25 | Notifications carry the same key on every attempt. | A crash between sending and marking as sent can repeat a delivery; the receiver can then drop it. |
| 2026-12-25 | The mail catcher reports each message to the webhook sink, which counts all deliveries. | A container app exposes one port, so the count must be readable without the mail catcher's own page. |
| 2026-12-25 | OpenTelemetry stays on major version 1. | The Temporal interceptors need it, and the Azure exporter 1.0.0-beta.31 is the last one that fits. |
| 2026-12-25 | Jaeger was added to the local stack. | It shows one trace across API, workflow, activities and providers. |
| 2026-12-25 | Biome does linting and formatting. | One tool for TypeScript, HTML, SCSS and JSON; it does not depend on the TypeScript compiler version. |
| 2026-12-25 | Azure PostgreSQL uses `GP_Standard_D2ds_v4` instead of Burstable B1ms. | B1ms is refused in southeastasia for this subscription; the server lives for the showcase only. |
| 2026-12-25 | In the cloud the browser tests do not type a password into Entra ID. They answer the redirect themselves and use an access token that Entra ID issued to a service client with the same role. | No user accounts or passwords are created in the directory. The API still checks a real Entra ID token. |
| 2026-12-25 | Log Analytics keeps 30 days. | The lowest value the SKU accepts; the workspace is destroyed with the stack. |
| 2026-12-25 | Application logs are read through `az rest`, not `az monitor log-analytics query`. | The CLI command needs a preview extension on the PC. |
| 2026-12-25 | The worker compiles its workflow bundle at start. | It takes about three seconds and saves a build step. |
