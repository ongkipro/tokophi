# TokoΦ — Development Readiness

> **Scope — Decision:** This document is the canonical readiness and specification-ownership record for the TokoΦ platform documentation pack. It does not own product behavior, runtime architecture, database shape, API operations, privacy policy, telemetry design, or task priority.
>
> **Status — Decision:** Planning-ready is a controlled gate, not a claim that these documents are “perfect,” complete, or runtime proof. Code and runtime evidence remain authoritative for implemented behavior.
>
> **Owner — Decision:** Platform engineering owns this record. Unresolved cross-domain gates use the accountable role shown below.
>
> **Updated — Observed (2026-12-18):** Reconciled with root repository contracts (`AGENTS.md`, `CODEMAP.md`, `TASKS.md`, `STATUS.md`, `DECISIONS.md`) and current seven-surface production topology (`origin/main` `0744188e`).

## 1. Resolved context

| Item | Claim | Resolution | Evidence / review gate |
|---|---|---|---|
| Depth profile | **Decision** | `platform` | Four public/operator surfaces, shared multi-tenant data, money movement, public HTTP endpoints, scheduled jobs, and production infrastructure are evidenced by [`../PRD.md`](../PRD.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), and `docker-compose.coolify.yml`. Owner: platform engineering. |
| Product surfaces | **Observed** | Admin (`apps/admin`), super-admin (`apps/super-admin`), storefront (`apps/storefront`), landing (`apps/landing`), account (`apps/account`, dormant 503), affiliate (`apps/affiliate`), and docs (`apps/docs`) | `apps/admin`, `apps/super-admin`, `apps/storefront`, `apps/landing`, `apps/account`, `apps/affiliate`, `apps/docs`. |
| Activated overlays | **Decision** | `multi-tenant`, `identity`, `public-api`, `custom-domain`, `localized-ui`, `commerce`, `product-ui`, `personal-data`, `cross-border`, `high-availability`, `data-analytics`, `extension-plugin` (first-party compiled-in per `ADR 0021`, no marketplace) | Evidence: `packages/db/src/schema.ts`, `packages/ui/src/admin`, `design/admin-contract.json`, `apps/admin/app/api/public`, `apps/admin/lib/plugins`, `specs/docs/CUSTOM_DOMAIN.md`, `specs/docs/SLA-DRP.md`, and [`PRIVACY-COMPLIANCE.md`](PRIVACY-COMPLIANCE.md). Owner: platform engineering. |
| Inactive overlays | **Decision** | `regulated-sector`, `ai-system`, `mobile-desktop` (plus external third-party plugin marketplace — forbidden) | No canonical evidence activates regulated-sector processing, AI decisioning, native clients, or a third-party plugin marketplace. Re-evaluate before approving any triggering initiative. [TBD owner=product lead; due=before approving any triggering initiative] |

## 2. Truth hierarchy

**Decision:** Resolve contradictions in this order; lower levels must be corrected rather than maintained as competing facts.

1. Executed production/runtime evidence and current infrastructure state.
2. Current code, migrations, and `packages/db/src/schema.ts` on the reviewed branch.
3. Machine-readable contracts: observed public behavior in [`../openapi/storefront-api.yaml`](../openapi/storefront-api.yaml) and [`../openapi/admin-api.yaml`](../openapi/admin-api.yaml), explicitly proposed tenant/headless behavior in [`../openapi/headless.yaml`](../openapi/headless.yaml), and explicitly proposed central-account behavior in [`../openapi/account.yaml`](../openapi/account.yaml).
4. Canonical domain documents in the ownership matrix below.
5. Generated snapshots such as [`SCHEMA.md`](SCHEMA.md), when their generation date and source are current.
6. Status, queue, and handoff documents.
7. Historical/modeling aids, audit history, worklogs, screenshots, and root landing-feature documents.

**Observed:** [`DATA_MODEL.md`](DATA_MODEL.md) is a historical/modeling aid; `packages/db/src/schema.ts` plus [`SCHEMA.md`](SCHEMA.md) are the current database truth. **Observed:** repository-root contracts ([`../../PRD.md`](../../PRD.md), [`../../TASKS.md`](../../TASKS.md), [`../../STATUS.md`](../../STATUS.md), [`../../ARCHITECTURE.md`](../../ARCHITECTURE.md), [`../../DECISIONS.md`](../../DECISIONS.md), [`../../CODEMAP.md`](../../CODEMAP.md)) are the concise platform navigation & execution canon alongside [`../PRD.md`](../PRD.md) (detailed platform spec) and [`tasks/OPEN.md`](tasks/OPEN.md) (engineering handoff notes).

## 3. Canonical ownership matrix

| Fact domain | Canonical owner | Supporting evidence; non-owner boundary | Accountable owner |
|---|---|---|---|
| Observable platform behavior and NFRs | [`../PRD.md`](../PRD.md) | [`REQUIREMENTS.md`](REQUIREMENTS.md) provides verifiable statements but must not redefine product scope. | Product lead |
| Business outcomes and unresolved commercial choices | [`PROD_PLAN.md`](PROD_PLAN.md) and accepted ADRs | Product requirements link decisions; they do not invent commercial policy. | Product lead |
| System, container, trust, and deployment boundaries | [`ARCHITECTURE.md`](ARCHITECTURE.md) | [`SYSTEM_MAP.md`](SYSTEM_MAP.md), [`UML.md`](UML.md), and `docker-compose.coolify.yml` support the current shape. | Platform architect |
| Database schema, constraints, and migrations | `packages/db/src/schema.ts` and [`SCHEMA.md`](SCHEMA.md) | [`DATA_MODEL.md`](DATA_MODEL.md) is historical/modeling guidance only. | Data/platform engineering |
| Identity and authorization | [`SECURITY.md`](SECURITY.md) | `apps/admin/lib/auth.ts`, `apps/admin/lib/rbac-policy.ts`, RLS migrations, and super-admin equivalents are implementation evidence. | Security owner |
| Public HTTP operations and compatibility | [`../openapi/storefront-api.yaml`](../openapi/storefront-api.yaml) and [`../openapi/admin-api.yaml`](../openapi/admin-api.yaml); proposed tenant/headless surface: [`../openapi/headless.yaml`](../openapi/headless.yaml); proposed central account surface: [`../openapi/account.yaml`](../openapi/account.yaml) | Route handlers remain implementation authority; both proposed files are explicitly not deployed. | API owner |
| Headless storefront behavior | [`HEADLESS_STOREFRONT_SPEC.md`](HEADLESS_STOREFRONT_SPEC.md) | Proposed requirements remain unimplemented until their named rollout evidence exists. | Storefront product owner |
| Global buyer-account product and UX behavior | [`TOKOPHI_ACCOUNT_SPEC.md`](TOKOPHI_ACCOUNT_SPEC.md) and [ADR 0016](../decisions/0016-global-buyer-account.md) | `SECURITY.md` owns controls, privacy owns legal/applicability gates, schema owns implemented storage, and [`../openapi/account.yaml`](../openapi/account.yaml) owns proposed HTTP operations. | Buyer product owner |
| Privacy applicability, inventory, rights, retention, and transfers | [`PRIVACY-COMPLIANCE.md`](PRIVACY-COMPLIANCE.md) | Security owns technical controls; data schema owns storage shape. | Privacy owner |
| Threats, security controls, encryption, and secrets | [`SECURITY.md`](SECURITY.md) | Privacy maps controls but does not claim their sufficiency. | Security owner |
| SLI/SLO/SLA and recovery | [`SLA-DRP.md`](SLA-DRP.md) | Observability owns signals and alert delivery, not contractual promises. | Service owner |
| Telemetry, alerts, rate limits, and operational signal boundaries | [`OBSERVABILITY.md`](OBSERVABILITY.md) | [`DEPLOY.md`](DEPLOY.md) owns procedures; scripts are executable evidence. | Service owner |
| Release, deploy, rollback, and migration procedure | [`DEPLOY.md`](DEPLOY.md) | [`ENVIRONMENT-PARITY.md`](ENVIRONMENT-PARITY.md) owns parity checks. | Release owner |
| Active implementation queue | Repository-root [`TASKS.md`](../../TASKS.md) | [`tasks/OPEN.md`](tasks/OPEN.md) is the short handoff; `NEXT.md`, audit directories, and worklogs preserve history. | Engineering lead |

## 4. Included and omitted artifacts

### Included

| Artifact | Claim | Reason / state |
|---|---|---|
| PRD, requirements, architecture, system map, flows, UML | **Observed** | Activated by the platform profile and multiple runtime/trust boundaries; paths are listed above. |
| Schema/data model | **Observed** | Persistent multi-tenant commerce and identity data exist; canonical split is explicit in §3. |
| Security, custom domain, SLA/DRP, deploy/parity | **Observed** | Identity, custom domains, production operation, recovery, and release concerns are evidenced. |
| Privacy/compliance and observability | **Decision** | Activated by personal-data, cross-border, and production-service overlays; canonical records are this suite’s new documents. |
| Storefront, admin, headless, and account OpenAPI | **Observed / Proposal** | `storefront-api.yaml` and `admin-api.yaml` record implemented public boundaries; `headless.yaml` defines proposed tenant `/api/v1`; `account.yaml` defines the separate proposed central identity/order-hub surface. All four are OpenAPI 3.1 contracts. Redocly reports one deliberate warning for the browser `/authorize` operation's correct `302` response. |
| Headless storefront specification | **Proposal** | Defines the additional renderer contract, accepted invariants, explicit v1 non-goals, phased rollout, and owner-gated Unknowns. |
| TokoΦ Account specification and ADR | **Accepted direction / Proposal** | Defines one global buyer subject with isolated per-store customer/order projections, guest-first behavior, central authorization handoff, UX contracts, non-goals, and named implementation gates. |

### Omitted as standalone canonical artifacts

| Artifact | Claim | Reason and review gate |
|---|---|---|
| BRD | **Decision** | Existing product/production planning and accepted ADRs currently carry business decisions; creating a second summary would duplicate facts. [TBD owner=product lead; due=before an external commercial or regulatory commitment requires a dedicated BRD] |
| Standalone billing specification | **Decision** | Money behavior is currently owned by [`FINANCE.md`](FINANCE.md), [`PRICING.md`](PRICING.md), schema (`0128`–`0135`), requirements, and [`0023-mengantar-shipping-autolaris-payment.md`](../decisions/0023-mengantar-shipping-autolaris-payment.md). [TBD owner=finance/product owner; due=before changing plans, custody, settlement, tax, refund, or payout policy] |
| Standalone IAM specification | **Decision** | Current identity policy is consolidated in `SECURITY.md` and code. [TBD owner=security owner; due=before adding a new identity provider, service identity, or authorization model] |
| Standalone design-system specification | **Decision** | `@tokophi/ui` (`packages/ui`, including `@tokophi/ui/admin/*`), [`../../design/admin-contract.json`](../../design/admin-contract.json), [`PATTERN_UIUX.md`](PATTERN_UIUX.md), and [`THEME_EDITOR_SPEC.md`](../THEME_EDITOR_SPEC.md) are sufficient current owners. |
| Localization specification | **Decision** | The localized-UI overlay is active, but current Bahasa Indonesia/IDR behavior is owned by PRD and UI code. [TBD owner=product lead; due=before a second locale or currency] |
| AI-system specification | **Decision** | No AI decision/runtime system is evidenced. [TBD owner=product lead; due=before processing user data with an AI system] |
| Native mobile/desktop and third-party extension marketplace specifications | **Decision** | No such product contracts are evidenced (first-party plugins follow `ADR 0021`). [TBD owner=product lead; due=before approving either surface] |

## 5. Evidence-backed gaps

| Priority | Claim | Gap and evidence | Owner / closure gate |
|---|---|---|---|
| P0 | **Resolved 2026-08-16** | The pack validator scanned 128 specification files, 65 declarations, and 12 recognized task contracts with **0 findings** at both `ready` and `verified` stages after the broken link, malformed tables, unresolved requirement references, ownership gaps, and invalid task primaries were repaired or explicitly demoted as history. | Documentation owner; rerun `check-traceability.py` after contract changes. |
| P0 | **Unknown** | Alert recipient and delivery channel are undecided; `ops/tokophi-probe.sh::notify()` emits stdout but does not send Telegram or SMTP. | [TBD owner=service owner; due=before production-readiness approval] |
| P1 | **Observed** | Privacy retention, deletion execution, legal-role assignments, and the Singapore transfer mechanism are unresolved in [`PRIVACY-COMPLIANCE.md`](PRIVACY-COMPLIANCE.md). | [TBD owner=privacy owner; due=before legal/privacy review sign-off] |
| P1 | **Observed** | Scheduled jobs expose `cron_runs` and container logs, but stale/failing runs do not page an owner; backup and deploy-currency signals also require pull-based inspection. Evidence: `apps/admin/app/api/cron/record-run.ts`, `docker-compose.coolify.yml`, `ops/check-deploy-currency.sh`. | [TBD owner=service owner; due=before production-readiness approval] |
| P1 | **Observed** | Repository-root [`TASKS.md`](../../TASKS.md) records deployment, backup, security, and operational risks; [`tasks/OPEN.md`](tasks/OPEN.md) is its short handoff. Readiness documentation does not close those implementation risks. | Engineering lead; triage at each release gate. |
| P2 | **Observed** | Historical documents still contain stale snapshots and future/mock wording; explicit banners and the truth hierarchy prevent them from outranking code but do not make every paragraph current. | Documentation owner; correct when touched or when a contradiction affects planning. |
| P2 | **Done (partial) / Proposal** | Release & documentation guards (`verify:guards`, `release-guards.test.ts`, `doc-counts.test.ts`, `.github/workflows/ci.yml`, `.github/workflows/uptime.yml`) are now wired in CI; remaining observability gaps (`8.1`, `8.2`) are tracked in [`../../TASKS.md`](../../TASKS.md) and [`../../OBSERVABILITY.md`](../../OBSERVABILITY.md). | Documentation owner; tracked in [`../../TASKS.md`](../../TASKS.md) & [`../../OBSERVABILITY.md`](../../OBSERVABILITY.md). |

## 6. Planning-ready gate

**Decision:** A planning package is ready only when all of the following are true:

1. Scope names the `platform` profile, activated overlays, surfaces, and explicit non-goals.
2. Every proposed behavior traces to one canonical owner; supporting documents link rather than restate competing facts.
3. P0 validator findings are fixed or carry an explicit disposition, owner, and gate.
4. API-dependent planning points to accepted machine-readable contracts; headless-dependent planning points to an accepted headless specification.
5. Privacy/security/commerce/legal Unknowns remain Unknown and have qualified owner gates; no document claims legal compliance.
6. Data changes are checked against `packages/db/src/schema.ts`, migrations, and current [`SCHEMA.md`](SCHEMA.md).
7. Operational acceptance names an observable signal, evidence command, failure boundary, runbook, and recipient; an stdout-only alert does not satisfy recipient delivery.
8. The plan checks current code/runtime evidence immediately before approval and records the reviewed revision/environment.

**Decision:** Passing this gate means the selected work is sufficiently bounded for planning. It does **not** mean the documentation is perfect, the implementation exists, production is healthy, or legal/privacy review is complete.

## 7. Verification commands — offline checks vs release evidence

Two commands, two different claims. They are not interchangeable (Task 6.1, NF-18).

| Command | What it proves | Boundary |
|---|---|---|
| `npm test` | The **offline** suite: vitest + `astro check` for storefront and landing. | DB-coupled suites (the ledger/money suites, RLS-role tests) **SKIP with a banner** when no `<DATABASE_URL>_test` database is reachable — a green run on a laptop without Docker is not release evidence. The script prints this boundary on every run. |
| `npm run test:release` | The **release** evidence: `verify-migrations` → `test:db` (`TEST_DB_REQUIRED=1`, a skipped DB suite is a **failure**) → `verify-rls` → `verify-rls-app` → storefront `verify` (six browser/HTTP checks). | Requires `docker compose up -d db`, a built storefront (the runner builds when stale) and Playwright chromium. Composes only scripts the repository already defines; `.github/workflows/ci.yml` runs the same set. |

Stage 7 of [`TASKS.md`](../../TASKS.md) runs `npm test` first, then `npm run test:release`; a release is not evidenced by the first alone. No build script runs lint.

The remaining Stage 7 steps have root scripts since 2026-09-09 (Tasks 5.13, 5.14, 5.15 and the guard half of 6.6). Each guard is plain Node, adds no dependency, exits non-zero with a diff-style report, and is proved RED against a mutated copy of its input by `test/release-guards.test.ts` (so a guard cannot be green for want of matching anything).

| Stage 7 step | Command | What it proves |
|---|---|---|
| 1 | `npm run lint` | ESLint in the two workspaces that declare a `lint` script (`@tokophi/admin`, `@tokophi/super-admin`); the Astro apps have `astro check` instead, which `npm test` already runs. Measured 2026-09-09 on the shared worktree (other streams' edits included): **exit 0 — 0 errors**, 14 warnings (admin) + 4 warnings (super-admin); the 28 errors of 2026-07-31 are gone. |
| 3 | `npm run build:all` | `next build` for admin and super-admin, `astro build` for storefront and landing, in that order; stops at the first red. |
| 5 | `npm run verify:source-size` | `checkout.astro` and `product-editor.tsx` are at or under the ceiling measured on 2026-09-09 (2864 / 1582 lines in the working tree; 2841 at HEAD) — they may not GROW while Task 6.6's split waits (`scripts/verify-source-size.mjs` header: the ceiling and the upgrade path). |
| 5 | `npm run verify:openapi` | Every operation in `specs/openapi/*.yaml` exists on disk, and every public route in `specs/docs/page-map.json` is documented or named — with a reason — in the spec's own `x-tokophi-route-exemptions`; structural validation of each spec (`operationId`, `responses`, `$ref`s). No route names live in the script. |
| 5 | `npm run verify:doc-authority` | Every link in `specs/README.md`, `AGENTS.md`'s docs table, `specs/docs/tasks/OPEN.md` and the root `STATUS.md`/`ARCHITECTURE.md`/`DECISIONS.md`/`OBSERVABILITY.md`/`RELEASE.md` resolves; the authority table has one owner per concern; exactly one file is the execution queue (root `TASKS.md`; `docs/TASKS.md` is the epic ledger, encoded as data in the README table). |
| 5 | `npm run verify:traceability` | Every MET row in `REQUIREMENTS.md` names evidence that exists (a path, a migration, a package script, a BUILD-LOG date); no row names a dead path; every active task's `Requirement:`/`Tracing:` ids resolve to REQUIREMENTS or an audit document. Orphans both ways are printed (`~`), not failed. |
| 5 | `npm run verify:guards` | The four above plus `verify-migrations` and `verify-rls` (`@tokophi/db`), in one command. RLS needs the local Docker database. |

Step 4 (browser matrices) and step 6 (P0 reproductions) remain manual; step 2's `npm run test:release` is unchanged.

Recorded run (2026-09-08, `feat/sweep-0907`, local Docker db, tree carrying other streams' uncommitted edits): **exit 1 in 45 s**. `verify-migrations` passed; `test:db` ran 146 files / 1163 tests with **no DB suite skipped** (1159 passed) and failed 3 files — `test/page-map-fresh.test.ts` (page map stale against in-flight storefront page edits), `apps/admin/lib/product-editor-controls.test.ts` (new `savedSnapshot` state not yet censused), `apps/storefront/src/lib/checkout-search-states.test.ts` — all owned by edits in progress on that branch, not by the command. The chain stops at the first red as designed, so `verify-rls`, `verify-rls-app` and storefront `verify` did not run in that invocation; run separately afterwards, `verify-rls` and `verify-rls-app` both exit 0.
