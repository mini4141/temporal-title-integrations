# CLAUDE.md — temporal-title-integrations

These are the engineering rules for Claude Code on this repository. You work **fully autonomously**. Don't stop to ask the user questions. When something is ambiguous, pick the simplest option that keeps every stack item in §2 covered. Record it in `docs/DECISIONS.md` (one line: date, decision, reason) and keep going. Read `SPECS.md` end to end before writing any code. It is the source of truth for features, architecture and proof.

## 1. Project at a glance

| | |
|---|---|
| Project | Temporal Title Integrations: a multitenant title-order platform where Node.js Temporal workflows call REST, GraphQL and SOAP providers, store normalised results in PostgreSQL JSONB and report progress to an Angular portal behind OIDC |
| Repo | public GitHub repo `temporal-title-integrations`. `origin` is already configured and the default branch is `main` |
| Target role | Senior TypeScript engineers (backend integrations and Angular frontend) for a remote B2B operations product: durable workflows, enterprise API adapters, multitenant PostgreSQL, OIDC single sign-on, data-dense Angular screens |
| Pitch | A title search depends on slow outside systems that speak different protocols and fail often. Temporal workflows call them through small adapters, normalise every answer against JSON Schema and stream progress to an Angular portal where staff correct and approve data. The one provable behaviour is that an order survives a provider outage and a worker crash and finishes exactly once. |
| Cloud | Azure |
| Priority | **Breadth of the tech stack beats depth of business logic.** Every technology in §2 must appear in running code and be visible in the proof. Full validation, edge cases and complete domain rules are out of scope. |

## 2. Mandatory tech stack

| Area | Technology |
|---|---|
| Languages | TypeScript (strict) on Node.js 26 with the native `Temporal` date-time API, SQL, SCSS, Bash |
| Workflows | Temporal.io TypeScript SDK (activities, retries, signals, timers, idempotent workflow ids) |
| API | Fastify REST with OpenAPI, GraphQL, Server-Sent Events, JSON Schema validation (Ajv) |
| Integrations | REST/JSON, GraphQL and legacy XML/SOAP adapters against local stub providers, notification router |
| Data | PostgreSQL 17 (JSONB, GIN indexes, row level security, immutable payload cache), one-time MySQL to PostgreSQL migration |
| Identity | OpenID Connect and OAuth 2.0 (Keycloak locally, Microsoft Entra ID in the cloud), JWT/JWKS validation, RBAC |
| Frontend | Angular 19 (Reactive Forms, RxJS, route guards), SCSS white-label theming, responsive layout |
| Testing | Vitest, Temporal test environment, Testcontainers, Playwright |
| Observability | OpenTelemetry, structured JSON logs, Azure Monitor in the cloud |
| Platform | Docker, Docker Compose |
| Cloud services | Azure Container Apps, ACR, Azure Database for PostgreSQL Flexible Server, Key Vault, Log Analytics |
| IaC and CI | Terraform (azurerm, azuread), GitHub Actions |
| Docs | Markdown, Mermaid |

Don't swap an item for an alternative. If a library is unavailable or broken, use the closest equivalent and log the swap in `docs/DECISIONS.md`.

## 3. Environment

- The host is a **Windows 11 PC**. Claude Code's shell is Git Bash, and the container runtime is Docker Desktop (WSL2 backend). Write automation as POSIX `bash` scripts under `scripts/` and use forward-slash paths. Add a `.gitattributes` with `* text=auto eol=lf` so scripts keep LF line endings.
- Prerequisites: Node.js 26 with pnpm, Temporal CLI, Docker Desktop, Terraform, Azure CLI. If one is missing, install it with `winget` or the official installer and record the version in `docs/DECISIONS.md`.
- The `gh` CLI is logged in to the owner's GitHub account. The AWS CLI v2 and Azure CLI are installed.
- Don't use Bitnami charts or images (their free catalogue has been retired). Use official upstream images and charts.

## 4. Cloud account rules

- Subscription: the one shown by `az account show`. Start Phase 2 with `az account show`. If it fails or shows no subscription, stop and write the reason at the top of `PROGRESS.md` (the owner must run `az login`). Pass `--subscription <id>` explicitly in every script.
- Region: **`southeastasia`**. Everything lives in one resource group **`rg-temporal-title-integrations`**, created by IaC.
- Tag the group and every resource with `Project=temporal-title-integrations`, `Ephemeral=true`, `ManagedBy=<tool>` and `Owner=alvieirvansyah`.
- Use Azure only. Where a requirement names another hyperscaler, use the equivalent stated in `SPECS.md`.
- IaC: Terraform (`infra/`). Don't create resources by hand in the console: every cloud resource comes from code in `infra/`. Keep IaC state local and gitignored.
- Deployment runs **from this PC via scripts** (`scripts/deploy.sh`, `scripts/destroy.sh`). GitHub Actions only builds and tests, and never holds cloud credentials.

## 5. Phases and gates

Work strictly in order. A phase is done only when its proof exists (§8) and its items are ticked in `PROGRESS.md`. Commit and push at the end of every phase.

1. **Phase 0, scaffold.** Set up the repo layout from `SPECS.md` §4. Create `README.md`, `PROGRESS.md` (copy every checklist item from `SPECS.md` §2 and §9–§11 into it), `docs/DECISIONS.md`, `.gitignore`, `.gitattributes`, `.env.example` and the CI workflow.
2. **Phase 1, local.** Build every feature in `SPECS.md` §5. Everything runs on this PC with Docker and local tooling, and makes **no cloud calls**: use the local stand-ins listed in `SPECS.md`. Run the full test suite, then capture proof into `proof/phase1-local/`. Phase 1 counts as "ready for next" only when `scripts/test-all.sh` is green, the CI run on `main` is green, and the proof index is complete.
3. **Phase 2, cloud showcase.** Deploy with `scripts/deploy.sh`, run the smoke/e2e tests against the cloud endpoints and capture proof into `proof/phase2-cloud/`. Keep the stack alive only as long as capturing takes, with a target of **under 2 hours**.
4. **Phase 3, destroy.** Right after capturing, run `scripts/destroy.sh` and then `scripts/verify-destroyed.sh`, and save the output to `proof/phase3-destroy/`. This phase is **mandatory even if Phase 2 partly failed**. Never end a session with cloud resources running.
5. **Phase 4, write-up.** Write `docs/PORTFOLIO.md`. It needs the problem, an architecture diagram (Mermaid), a stack → requirement table, the key screenshots (relative links into `proof/`), what was hard, the approximate cloud cost and how to reproduce. This file becomes a technical page on alvieirvansyah.com.

## 6. Engineering rules

- Keep it simple and conventional: idiomatic layout for each language, small modules, no premature abstraction, no dead code.
- Configure through environment variables, with a committed `.env.example`. Real `.env` files are gitignored.
- **Never commit secrets.** That includes credentials, IaC state, `.terraform/`, `cdk.out/`, kubeconfigs, private keys and certificates. Generate local dev keys and certs into a gitignored `.local/` folder.
- Every HTTP service exposes a health endpoint (`/healthz` or the framework idiom) and logs structured JSON to stdout.
- Pin versions: commit lockfiles and pin container images to at least a minor tag.
- Use one command for each job:
  - `scripts/dev-up.sh` starts everything locally and `scripts/dev-down.sh` stops it.
  - `scripts/seed.sh` loads demo data. Start-up may run it automatically so that demos never start empty.
  - `scripts/test-all.sh` runs every test layer.
  - `scripts/capture-proof.sh <phase>` captures the proof for a phase.
- Keep `README.md` current. It covers what the project is, the architecture diagram, a quickstart, deploy/destroy, a link to `proof/README.md` and `docs/PORTFOLIO.md`, and the CI badge.
- Leave the machine as you found it: when the work ends, remove this project's containers, volumes, images, kind clusters, build output and the cache growth, as in `guide/OPERATIONS-GUIDE.md` ("Disk stays the same"). Keep source, `proof/` and `docs/`.
- Don't put any hiring company's name anywhere in the repo. Describe the target role generically.
- `docs/AI_USAGE.md`: briefly note how AI coding tools were used and how their output was reviewed and tested.

## 7. Testing rules

- Tests are **shallow by design**: one happy-path test per feature or flow is enough. Don't write exhaustive validation or edge-case tests.
- Required layers: Vitest unit tests (adapters, schema), Temporal workflow tests with time skipping, Testcontainers integration for row level security, Playwright end-to-end, and the headline outage-and-crash drill.
- `scripts/test-all.sh` runs every local layer and exits non-zero on failure. CI runs every layer that doesn't need the cloud.
- Save test output as files (JUnit XML, an HTML report or a plain log) under the current phase's `proof/.../tests/`.

## 8. Proof rules

Proof is the deliverable. Use this folder layout:

```
proof/
  README.md                 # index: each artifact on one line, with what it proves
  phase1-local/
    screenshots/            # PNG, named NN-what-it-shows.png
    logs/                   # captured service logs and CLI output
    tests/                  # test reports
  phase2-cloud/
    screenshots/  logs/  tests/
    resources.txt           # deployed cloud resources (from IaC outputs / describe calls)
  phase3-destroy/
    verify-destroyed.txt
```

- Capture screenshots with a script (`scripts/capture-proof.sh`, driving Playwright headless), never by hand, so they can be reproduced. The screenshots listed in `SPECS.md` are the minimum.
- There is no cloud console login, so render cloud-side visuals from the CLI (metric graph images where the CLI offers them, otherwise `describe`/`list` output saved as logs).
- Before saving logs or CLI output, redact account/subscription/project IDs, access keys, tokens, passwords and the deployer's public IP.
- Proof must show the system **working**, with real data flowing through it, and not just "deployed".

## 9. Cost and safety guardrails

- Use the smallest viable sizes: Container Apps consumption plan (API, worker, portal, stubs, self-hosted Temporal dev server), PostgreSQL Flexible Server Burstable B1ms, ACR Basic, Key Vault standard.
- **No NAT gateways or firewall appliances.** Also no HA or multi-zone databases, provisioned IOPS, reserved capacity, domains, or Marketplace subscriptions.
- Databases: delete protection off, skip the final snapshot, minimal backup retention. Buckets and registries are force-destroyable. Log retention 1 day, created by IaC so it is destroyed with it.
- Public app endpoints are fine for the showcase. Keep databases private. Don't open SSH or database ports to the internet and don't use SSH at all.
- Don't send real emails or SMS, and don't call paid third-party APIs. Anything external is mocked unless `SPECS.md` says otherwise.
- `scripts/destroy.sh` must be idempotent and safe to re-run. It first removes anything that would block the destroy (scale the container apps to 0, delete the Entra app registrations made by this project and purge the Key Vault).
- `scripts/verify-destroyed.sh` checks `az group exists -n rg-temporal-title-integrations` is false and runs the specific checks in `SPECS.md` §11. It exits non-zero if anything billable remains. Tag/label indexes can lag by minutes, so confirm each hit with a direct describe call before failing.

## 10. Git and CI

- Use Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `infra:`, `chore:`). Commit small and often, and push to `origin main` at least at the end of every phase.
- `.github/workflows/ci.yml` runs build, lint and the cloud-free tests on every push and pull request. Keep it green.
- Never force-push `main`. Never commit build output, dependency folders (`node_modules`, `target`, `bin`, `obj`, `.venv`) or state files.

## 11. Project-specific rules

- Headline: with the SOAP provider down and the worker killed mid-order, the order completes after both return, with one stored result per provider and one notification per channel.
- Workflow ids come from tenant and order number so that a repeated request never starts a second run; activities are idempotent.
- Raw provider payloads are stored once, unchanged; normalised documents are versioned and validated against JSON Schema.
- Every query runs with the tenant set for row level security; a test proves one tenant cannot read another.
- If the subscription cannot create Entra app registrations, keep Keycloak in the cloud too, and record it in `docs/DECISIONS.md`.

## 12. Definition of done

- [ ] Every stack item in §2 is used in running code. Cross-check with the coverage matrix in `SPECS.md` §2 and tick each row in `PROGRESS.md`.
- [ ] Phase 1 proof is complete, and all tests are green locally and in CI.
- [ ] Phase 2 proof is complete: cloud screenshots, a cloud test run and the resource list.
- [ ] Phase 3: everything is destroyed and `verify-destroyed.txt` shows nothing billable left.
- [ ] `docs/PORTFOLIO.md` and `README.md` are written, and everything is committed and pushed.
