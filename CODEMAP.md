# Code Map — TokoΦ

The table of contents of this repository: where each surface, package, route boundary, data model, job, and guard lives, and the rule that holds there. Development records (`TASKS.md`, `STATUS.md`, `DECISIONS.md`, `RELEASE.md`, `OBSERVABILITY.md`, `BUILD-LOG.md`) keep their own files, indexed by `AGENTS.md` and `specs/README.md`; deeper module and edge narratives live in `specs/docs/CODE_MAP.md`, `specs/docs/SYSTEM_MAP.md`, and generated `specs/docs/PAGE_MAP.md`.

- **Find before scanning:** `codemap --find <terms>` (from anywhere in the repository) ranks the entries below; open the named path instead of scanning the tree.
- **Keep it current:** after a task, `codemap --changed <base>` lists the entries whose paths changed (re-read their notes) and the changed paths no entry covers (add one). `codemap --check` fails on an unlinked member, a broken link, or an entry without a note. Describe only what the code does today.

<!-- codemap:coverage
*
apps/*
apps/*/*
packages/*
packages/*/*
scripts/*
design/*
ops/*
test/*
specs/openapi/*
!**/.*
!**/*.md
!**/*.lock
!**/package-lock.json
!**/*.tsbuildinfo
!**/next-env.d.ts
!**/node_modules
!**/public
!**/data
!**/*.test.*
-->

<!-- codemap:inventory:start (rendered by codemap; do not edit) -->

| Coverage pattern | Members |
|---|---|
| `*` | 11 |
| `apps/*` | 7 |
| `apps/*/*` | 50 |
| `packages/*` | 4 |
| `packages/*/*` | 17 |
| `scripts/*` | 7 |
| `design/*` | 1 |
| `ops/*` | 20 |
| `test/*` | 5 |
| `specs/openapi/*` | 5 |

<!-- codemap:inventory:end -->

## Quick find

- **Where docs, specs, ADRs, and tasks live:** [specs/README.md](specs/README.md): one authority per concern; root [TASKS.md](TASKS.md) is the single active queue and [DECISIONS.md](DECISIONS.md) indexes ADRs.
- **Checkout, shipping quote, and COD eligibility:** [apps/admin/lib/shipping-quote.ts](apps/admin/lib/shipping-quote.ts): single quote producer (`op:"rates"` / `/api/public/order` re-quote); [apps/admin/lib/cod.ts](apps/admin/lib/cod.ts) owns the COD agreement chain and [apps/storefront/src/pages/checkout.astro](apps/storefront/src/pages/checkout.astro) hosts shopper checkout.
- **Order lifecycle, status transitions, and frozen ledger:** [apps/admin/lib/order-status.ts](apps/admin/lib/order-status.ts): single `orders.status` writer (`applyOrderStatusChange`); [apps/admin/lib/ledger-credit.ts](apps/admin/lib/ledger-credit.ts) keeps `ledger_entries` and `refunds` frozen read-only under SOM-6a.
- **Seller auth, RBAC, and tenant RLS isolation:** [apps/admin/lib/rbac.ts](apps/admin/lib/rbac.ts): every mutating server action starts with `requireCapability()`; [packages/db/src/rls.ts](packages/db/src/rls.ts) runs `withTenant()` over `appDb` (`tokophi_app` + `app.store_id`).
- **Super Admin rank, route floors, and impersonation:** [apps/super-admin/lib/platform-session.ts](apps/super-admin/lib/platform-session.ts): resolves operator rank from `platform_admins` per request; `platformGate()` and `platformRouteGate()` fail closed and impersonation uses one-time `impersonation_grants`.
- **Subscription billing and platform AutoLaris:** [packages/db/src/subscription-invoice.ts](packages/db/src/subscription-invoice.ts): sole `createSubscriptionInvoice()` path using `@tokophi/lib` `subscriptionCharge()` and platform AutoLaris for subscriptions only.
- **First-party plugins (Kelola CRM and AutoLaris BYOK):** [apps/admin/lib/plugins/registry.ts](apps/admin/lib/plugins/registry.ts): compiled-in opt-in plugins per store (`store_plugins`) with post-commit hooks and per-store payment callback at [apps/admin/app/api/public/pay/callback/[plugin]/[handle]/route.ts](apps/admin/app/api/public/pay/callback/[plugin]/[handle]/route.ts).
- **Mengantar Partner API, per-store shipping, and webhook:** [packages/db/src/mengantar-account.ts](packages/db/src/mengantar-account.ts): per-store Mengantar seller accounts (Partner API 2.2); [apps/admin/lib/mengantar-shipping.ts](apps/admin/lib/mengantar-shipping.ts) books/cancels and [apps/admin/app/api/public/mengantar/webhook/route.ts](apps/admin/app/api/public/mengantar/webhook/route.ts) triggers pull-based tracking refresh.
- **Storefront host routing, custom domains, and cache:** [apps/storefront/src/middleware.ts](apps/storefront/src/middleware.ts): resolves tenant from `Host` header (`<slug>.tokophi.id` canonical, custom domains via Cloudflare for SaaS in [apps/admin/lib/cloudflare-saas.ts](apps/admin/lib/cloudflare-saas.ts)).
- **Store Builder templates and section contract:** [packages/sections/src/registry.ts](packages/sections/src/registry.ts): shared section schema/types pairing Seller `/tema` (`puck-config`) with Storefront's Astro renderer (narrow palette, never renderer).
- **Buyer account (`Akun TokoΦ`) and Affiliate (`Affiliate TokoΦ`):** [apps/account/src](apps/account/src): dormant Google-only buyer order hub (`503` until enabled); [apps/affiliate/src](apps/affiliate/src): live affiliate portal with self-service email password reset.
- **Conversion tracking, CAPI, and product catalog feeds:** [packages/lib/src](packages/lib/src): `tracking-ids.ts` defines `retailerId()` shared by feeds, deferred `MarketingPixels`, and [apps/admin/lib/tracking-events.ts](apps/admin/lib/tracking-events.ts) (`event_id = purchase:{order_number}`, goods-only `value`).
- **Database schema, hand-written migrations, and prod-copy rule:** [packages/db/src/schema.ts](packages/db/src/schema.ts): canonical Drizzle schema; migrations in [packages/db/drizzle](packages/db/drizzle) are hand-written idempotent SQL (never `npm run generate`).
- **UI component library and size contract:** [packages/ui/src](packages/ui/src): the sole shadcn/Base UI primitive & admin pattern library (`render` prop, no `asChild`), pinned by [design/admin-contract.json](design/admin-contract.json).
- **All URLs across surfaces and OpenAPI contracts:** [specs/docs/PAGE_MAP.md](specs/docs/PAGE_MAP.md): generated URL-to-file index; public HTTP endpoints are contracted in [specs/openapi/storefront-api.yaml](specs/openapi/storefront-api.yaml) and checked by [scripts/verify-openapi.mjs](scripts/verify-openapi.mjs).

## System and development

- [AGENTS.md](AGENTS.md): working agreement, multi-agent rules, Base UI rules, domain invariants, and references to `specs/docs/rules/`.
- [CLAUDE.md](CLAUDE.md): symlink to `AGENTS.md` for Claude CLI sessions.
- [README.md](README.md): repository overview, quickstart warnings (local DB is prod copy), and environment summary.
- [PRD.md](PRD.md): product scope entrypoint pointing to `specs/PRD.md`, feature specs, and non-goals.
- [ARCHITECTURE.md](ARCHITECTURE.md): as-built system topology, trust boundaries, data pools, and threat-model pointers.
- [STATUS.md](STATUS.md): delivery state machine, current production commit/state pointer, blockers, and next verified action.
- [DECISIONS.md](DECISIONS.md): canonical decision register indexing `specs/decisions/0001`–`0023` and `DEC-001`–`DEC-014`.
- [RELEASE.md](RELEASE.md): current production release manifest, base/rollback SHAs, and rollback procedure.
- [OBSERVABILITY.md](OBSERVABILITY.md): public probe contract (`Probe:` lines), L1/L2/in-app signal layers, and runbook links.
- [BUILD-LOG.md](BUILD-LOG.md): append-only execution log with timestamps, modified files, and verification outputs.
- [CHANGELOG.md](CHANGELOG.md): historical release and change notes.
- [TASKS.md](TASKS.md): the single active execution queue (Stages ≥ 4 open/blocked items; completed tasks archived under `docs/archive/`).
- [specs/README.md](specs/README.md): documentation authority map and development-kit concern mapping.
- [specs](specs): product specifications, ADRs (`decisions/`), OpenAPI contracts (`openapi/`), domain rules (`docs/rules/`), and design/status docs.

## Entry points

- [apps](apps): deployable application surfaces (Next.js Seller & Super Admin plus Astro storefront, landing, account, affiliate, and docs).
- [apps/admin](apps/admin): Next.js 16 Seller panel (`app.tokophi.com`) + hosts `/api/public/*`, `/api/cron/*`, `/api/health/env`, `/api/uploads/*`.
- [apps/admin/app](apps/admin/app): Next.js App Router pages for `(admin)` Seller screens, auth/impersonate, and API route handlers.
- [apps/admin/middleware.ts](apps/admin/middleware.ts): edge JWT session gate for Seller routes (allows public/cron/impersonate exact exemptions).
- [apps/admin/next.config.ts](apps/admin/next.config.ts): Next.js standalone build config and security headers for Seller.
- [apps/super-admin](apps/super-admin): Next.js 16 platform control plane (`rich.tokophi.com`) connecting cross-tenant with per-request rank check.
- [apps/super-admin/app](apps/super-admin/app): Super Admin App Router pages under `(platform)` (protected by `platformRouteGate()`).
- [apps/super-admin/middleware.ts](apps/super-admin/middleware.ts): edge gate for Super Admin routes before server-side rank verification.
- [apps/super-admin/next.config.ts](apps/super-admin/next.config.ts): Next.js standalone build config and security headers for Super Admin.
- [apps/storefront](apps/storefront): Astro 7 SSR multi-tenant storefront (`<slug>.tokophi.id` + custom domains) resolved from `Host`.
- [apps/storefront/src](apps/storefront/src): Astro storefront pages (`/`, `/produk/*`, `/kategori/*`, `/promo/*`, `/lp/*`, `/checkout*`), layouts, and middleware.
- [apps/storefront/src/middleware.ts](apps/storefront/src/middleware.ts): resolves tenant store from `Host` header, handles `.tokophi.com` → `.tokophi.id` redirects and CSP report-only headers.
- [apps/landing](apps/landing): Astro 7 static marketing front door (`tokophi.com`) with zero database dependency.
- [apps/landing/src](apps/landing/src): marketing pages, `/harga`, `/fitur`, `/cara-kerja`, `/pembayaran-pengiriman`, and SEO/AI-visibility guards.
- [apps/account](apps/account): Astro 7 SSR `Akun TokoΦ` buyer order hub (`account.tokophi.com`, ADR 0016; deployed dormant `503` until owner steps complete).
- [apps/account/src](apps/account/src): Google OAuth buyer session routes, `/klaim` order claim flow, and `/belum-dibuka` dormant gate.
- [apps/affiliate](apps/affiliate): Astro 7 SSR `Affiliate TokoΦ` portal (`affiliate.tokophi.com`, ADR 0022; email/password + self-service reset).
- [apps/affiliate/src](apps/affiliate/src): affiliate auth, `/lupa-sandi`/`/atur-sandi` email reset flow, store apply/invitations, and commission dashboard.
- [apps/docs](apps/docs): Astro 7 + Starlight static Panduan (`panduan.tokophi.com`) with zero database dependency.
- [apps/docs/src](apps/docs/src): Indonesian Seller documentation MDX content, custom components, screenshots, and Starlight layout overrides.

## Apps and modules

- [apps/admin/components](apps/admin/components): Seller UI shell (`AdminChrome`, sidebar, topbar) and screen-specific components (`admin/`, `theme/`).
- [apps/admin/lib](apps/admin/lib): Seller business logic, RBAC, tenancy helper (`withCurrentTenant`), shipping/COD, tracking, CAPI, and plugins.
- [apps/admin/lib/data](apps/admin/lib/data): RLS-scoped server read selectors (`withCurrentTenant`) backing Seller screens.
- [apps/admin/lib/actions](apps/admin/lib/actions): `"use server"` mutations starting with `requireCapability()` and `withTenant()`.
- [apps/admin/lib/plugins](apps/admin/lib/plugins): first-party opt-in plugin registry (`kelola` CRM + `autolaris` BYOK payment gateway).
- [apps/admin/scripts](apps/admin/scripts): Seller responsive-audit Playwright runner (`audit-responsive.mjs`) and test stubs.
- [apps/super-admin/components](apps/super-admin/components): Super Admin shared UI fragments (`CredentialRevealDialog`, `RouteDenied`, `bits`).
- [apps/super-admin/lib](apps/super-admin/lib): platform auth/rank (`platform-session.ts`, `route-roles.ts`), Mengantar ops, billing KPIs, and actions.
- [apps/storefront/design](apps/storefront/design): storefront visual brief and reference snapshots (`DESIGN.md` owns rules).
- [apps/storefront/scripts](apps/storefront/scripts): storefront CI verification suite (`run-checks.mjs` + 8 registered `check-*.mjs`, `audit-responsive.mjs`, `gen-image-widths.mjs`).
- [apps/landing/design](apps/landing/design): landing visual brief and reference snapshots (`apps/landing/DESIGN.md` owns rules).
- [apps/docs/design](apps/docs/design): Panduan design references (`apps/docs/DESIGN.md` owns rules).
- [apps/docs/scripts](apps/docs/scripts): Panduan build-time validators (`check-routes.mjs`, `check-seo.mjs`, `check-links.mjs`).
- [apps/account/scripts](apps/account/scripts): buyer account UI browser check script (`check-ui.mjs`).
- [design](design): shared machine-checked design contracts across operator panels.
- [design/admin-contract.json](design/admin-contract.json): machine-checked Seller & Super Admin geometry contract (sizes, radii, fonts, KPI rules).

## Shared packages

- [packages](packages): shared npm workspaces (`db`, `lib`, `ui`, `sections`) consumed across all 7 apps.
- [packages/db](packages/db): `@tokophi/db` Drizzle schema, pools, RLS helper (`withTenant`), migrations, seeds, and DB verifiers.
- [packages/db/src](packages/db/src): `schema.ts`, `client.ts` (`db`/`appDb`), `rls.ts`, `provider-config.ts`, `mengantar-account.ts`, `subscription-invoice.ts`, and `verify-*.ts`.
- [packages/db/scripts](packages/db/scripts): reference-data builders for `kelurahan` courier IDs and area coordinates.
- [packages/lib](packages/lib): `@tokophi/lib` shared pure domain logic (billing, fees, finance, validation, Mengantar/AutoLaris clients, crypto, CSP).
- [packages/lib/src](packages/lib/src): subpath-exported modules for money, auth helpers, provider clients, formatting, and tracking IDs.
- [packages/ui](packages/ui): `@tokophi/ui` shared Tailwind v4 design tokens (`styles.css`) and shadcn/Base UI primitives + admin patterns.
- [packages/ui/src](packages/ui/src): `components/ui/*`, `components/admin/*` (`page-header`, `confirm-delete`, `page-skeleton`, etc.), and UI contract guards.
- [packages/sections](packages/sections): `@tokophi/sections` Store Builder section types/registry keeping admin editor and storefront in sync.
- [packages/sections/src](packages/sections/src): `index.ts` and `registry.ts` (`SECTION_TYPES`, `SECTIONS_BY_TEMPLATE_TYPE`, defaults).

## Data

- [packages/db/drizzle](packages/db/drizzle): hand-written idempotent SQL migrations and Drizzle `meta/_journal.json`; see `specs/docs/SCHEMA.md` and `specs/docs/rules/migrations.md`.

## API and contracts

- [specs/openapi/storefront-api.yaml](specs/openapi/storefront-api.yaml): OpenAPI 3.1 contract for public storefront, BYOK pay callback, and Mengantar partner webhook routes.
- [specs/openapi/admin-api.yaml](specs/openapi/admin-api.yaml): OpenAPI 3.1 contract for Seller-authenticated HTTP routes and exemptions.
- [specs/openapi/account.yaml](specs/openapi/account.yaml): OpenAPI 3.1 contract documenting `apps/account` browser-navigation exemptions.
- [specs/openapi/affiliate.yaml](specs/openapi/affiliate.yaml): OpenAPI 3.1 contract documenting `apps/affiliate` form routes and exemptions.
- [specs/openapi/headless.yaml](specs/openapi/headless.yaml): stub OpenAPI file marked `x-tokophi-status: not-written`.
- [scripts/gen-page-map.mjs](scripts/gen-page-map.mjs): generates `specs/docs/PAGE_MAP.md` and `page-map.json` across surfaces (verified by `test/page-map-fresh.test.ts`).
- [scripts/page-descriptions.json](scripts/page-descriptions.json): curated route descriptions consumed by `gen-page-map.mjs`.

## Jobs, ops and deploy

- [docker-compose.coolify.yml](docker-compose.coolify.yml): production Coolify stack (Postgres, migrate, seed, 7 app services, 7 cron sidecars, backup, offsite R2 backup).
- [docker-compose.yml](docker-compose.yml): local Docker Postgres 16 container (`tokophi-db` on port `5433`).
- [.env.coolify.example](.env.coolify.example): production Coolify environment variable contract mirroring `docker-compose.coolify.yml`.
- [.env.example](.env.example): local workstation environment variable template.
- [ops](ops): production probes, VPS watchdog/cleanup shell scripts, SQL parity/repair helpers, and Mengantar E2E scripts.
- [scripts](scripts): repository doc-authority, OpenAPI, source-size, traceability, page-map, and IndexNow scripts.
- [scripts/indexnow.mjs](scripts/indexnow.mjs): submits landing/docs URL updates to IndexNow endpoints.
- [ops/tokophi-probe.sh](ops/tokophi-probe.sh): L2 off-box production probe (HTTP hosts, Postgres `ongkir` search, demo store `ongkir` rates, optional SSH disk/heartbeat).
- [ops/tokophi-watchdog.sh](ops/tokophi-watchdog.sh): L1 on-VPS watchdog restarting `created`/`exited` app containers and writing heartbeat.
- [ops/tokophi-docker-cleanup.sh](ops/tokophi-docker-cleanup.sh): L1b on-VPS hourly Docker disk broom.
- [ops/check-deploy-currency.sh](ops/check-deploy-currency.sh): compares Coolify deploy queue SHA against running container image tags.
- [ops/mengantar-attach-own-key.ts](ops/mengantar-attach-own-key.ts): operator script attaching an owner Mengantar API key to a store.
- [ops/mengantar-live-hooks.mjs](ops/mengantar-live-hooks.mjs): helper probing live Mengantar webhook/hook registration.
- [ops/mengantar-sandbox-e2e.ts](ops/mengantar-sandbox-e2e.ts): end-to-end Mengantar sandbox partner registration and shipping probe.
- [ops/mengantar-sandbox-idempotency.ts](ops/mengantar-sandbox-idempotency.ts): tests Mengantar sandbox booking idempotency behavior.
- [ops/uat-sheet-render.mjs](ops/uat-sheet-render.mjs): renders shipping UAT evidence sheets.
- [ops/tokophi-catalog-category-repair.sql](ops/tokophi-catalog-category-repair.sql): one-off SQL repair script for store catalog category values.
- [ops/tokophi-db-parity-screen.sql](ops/tokophi-db-parity-screen.sql): read-only SQL parity screen comparing migration counts/stamps and row health.
- [ops/tokophi-legacy-credit-correction.sql](ops/tokophi-legacy-credit-correction.sql): one-off SQL correction for historical pre-SOM ledger credits.
- [ops/tokophi-n33-product-dimensions.sql](ops/tokophi-n33-product-dimensions.sql): SQL backfill/audit script for N33 product dimensions/weights.
- [ops/tokophi-orphan-cleanup.sql](ops/tokophi-orphan-cleanup.sql): SQL script inspecting/cleaning orphaned historical rows.
- [ops/tokophi-storefront-monochrome-reset.sql](ops/tokophi-storefront-monochrome-reset.sql): SQL script resetting store theme palette tokens to monochrome defaults.
- [ops/tokophi-com-to-id-redirect.yaml](ops/tokophi-com-to-id-redirect.yaml): Traefik/proxy reference rule redirecting `<slug>.tokophi.com` to `.tokophi.id`.
- [ops/tokophi-custom-domains.yaml](ops/tokophi-custom-domains.yaml): Traefik/proxy reference routing for merchant custom domains.
- [ops/tokophi-id-platform-redirect.yaml](ops/tokophi-id-platform-redirect.yaml): Traefik/proxy reference redirecting platform subdomains on `.tokophi.id`.
- [ops/tokophi-stores-id.yaml](ops/tokophi-stores-id.yaml): Traefik/proxy reference routing `<slug>.tokophi.id` to storefront.
- [ops/tokophi-www-apex-redirect.yaml](ops/tokophi-www-apex-redirect.yaml): Traefik/proxy reference redirecting `www.tokophi.com` to apex.
- [.github/workflows/ci.yml](.github/workflows/ci.yml): PR and `main` CI running migrations verify, `npm test` (`TEST_DB_REQUIRED=1`), storefront verify, RLS verifiers, tsc, lint, and 6 app builds.
- [.github/workflows/uptime.yml](.github/workflows/uptime.yml): scheduled 10-min off-box `ops/tokophi-probe.sh` uptime monitor (`TOKOPHI_PROBE_SKIP_SSH=1`).

## Configuration and build

- [package.json](package.json): root npm workspaces manifest and cross-repo scripts (`test`, `test:db`, `test:release`, `verify:guards`, `build:all`).
- [vitest.config.ts](vitest.config.ts): root Vitest configuration running unit and DB-coupled suites with `test/db-setup.ts`.
- [.dockerignore](.dockerignore): excludes local env, git, and build caches from Docker image contexts.
- [.gitignore](.gitignore): ignores `node_modules`, build artifacts, `.env*` secrets, and uploaded media.
- [apps/account/astro.config.mjs](apps/account/astro.config.mjs): Astro 7 Node SSR adapter config for `apps/account`.
- [apps/account/Dockerfile](apps/account/Dockerfile): multi-stage slim production container build for `apps/account`.
- [apps/account/package.json](apps/account/package.json): scripts and dependencies for `@tokophi/account`.
- [apps/account/tsconfig.json](apps/account/tsconfig.json): TypeScript compiler config for `apps/account`.
- [apps/admin/AGENTS.md](apps/admin/AGENTS.md): Next.js 16 breaking-changes guide for `apps/admin`.
- [apps/admin/CLAUDE.md](apps/admin/CLAUDE.md): symlink/pointer to `apps/admin/AGENTS.md`.
- [apps/admin/Dockerfile](apps/admin/Dockerfile): multi-stage standalone production container build for `@tokophi/admin`.
- [apps/admin/eslint.config.mjs](apps/admin/eslint.config.mjs): ESLint + React Compiler lint rules for Seller.
- [apps/admin/package.json](apps/admin/package.json): scripts (`dev`, `build`, `lint`) and dependencies for `@tokophi/admin`.
- [apps/admin/postcss.config.mjs](apps/admin/postcss.config.mjs): PostCSS + Tailwind v4 plugin config for Seller.
- [apps/admin/README.md](apps/admin/README.md): short readme for `@tokophi/admin`.
- [apps/admin/tsconfig.json](apps/admin/tsconfig.json): TypeScript compiler config for `@tokophi/admin`.
- [apps/affiliate/astro.config.mjs](apps/affiliate/astro.config.mjs): Astro 7 Node SSR adapter config for `apps/affiliate`.
- [apps/affiliate/Dockerfile](apps/affiliate/Dockerfile): multi-stage slim production container build for `apps/affiliate`.
- [apps/affiliate/package.json](apps/affiliate/package.json): scripts and dependencies for `@tokophi/affiliate`.
- [apps/affiliate/tsconfig.json](apps/affiliate/tsconfig.json): TypeScript compiler config for `apps/affiliate`.
- [apps/docs/astro.config.mjs](apps/docs/astro.config.mjs): Starlight 0.42 configuration and sidebar definition for Panduan.
- [apps/docs/Dockerfile](apps/docs/Dockerfile): multi-stage nginx production container build for `@tokophi/docs`.
- [apps/docs/nginx.conf](apps/docs/nginx.conf): nginx static serving, caching, and 404 config for Panduan.
- [apps/docs/package.json](apps/docs/package.json): scripts (`dev`, `build`, `check`) and dependencies for `@tokophi/docs`.
- [apps/landing/astro.config.mjs](apps/landing/astro.config.mjs): Astro 7 static config for `tokophi.com`.
- [apps/landing/Dockerfile](apps/landing/Dockerfile): multi-stage slim production container build for `@tokophi/landing`.
- [apps/landing/package.json](apps/landing/package.json): scripts and dependencies for `@tokophi/landing`.
- [apps/landing/tsconfig.json](apps/landing/tsconfig.json): TypeScript compiler config for `@tokophi/landing`.
- [apps/storefront/astro.config.mjs](apps/storefront/astro.config.mjs): Astro 7 Node SSR adapter config for multi-tenant storefront.
- [apps/storefront/Dockerfile](apps/storefront/Dockerfile): multi-stage slim production container build for `@tokophi/storefront`.
- [apps/storefront/package.json](apps/storefront/package.json): scripts (`dev`, `build`, `verify`, `audit:responsive`) for `@tokophi/storefront`.
- [apps/storefront/tsconfig.json](apps/storefront/tsconfig.json): TypeScript compiler config for `@tokophi/storefront`.
- [apps/super-admin/AGENTS.md](apps/super-admin/AGENTS.md): Next.js 16 notes for `apps/super-admin`.
- [apps/super-admin/Dockerfile](apps/super-admin/Dockerfile): multi-stage standalone production container build for `@tokophi/super-admin`.
- [apps/super-admin/eslint.config.mjs](apps/super-admin/eslint.config.mjs): ESLint config for Super Admin.
- [apps/super-admin/package.json](apps/super-admin/package.json): scripts (`dev`, `build`, `lint`) and dependencies for `@tokophi/super-admin`.
- [apps/super-admin/postcss.config.mjs](apps/super-admin/postcss.config.mjs): PostCSS + Tailwind v4 plugin config for Super Admin.
- [apps/super-admin/tsconfig.json](apps/super-admin/tsconfig.json): TypeScript compiler config for `@tokophi/super-admin`.
- [packages/db/Dockerfile](packages/db/Dockerfile): `db-jobs` image bundling Drizzle migrations, seeds, and DB verifiers.
- [packages/db/drizzle.config.ts](packages/db/drizzle.config.ts): Drizzle kit config pointing at `src/schema.ts` and `drizzle/`.
- [packages/db/package.json](packages/db/package.json): `@tokophi/db` exports and verifier scripts (`verify-rls`, `verify-rls-app`, `verify-migrations`, `verify-ledger`, `seed:recent`).
- [packages/db/tsconfig.json](packages/db/tsconfig.json): TypeScript compiler config for `@tokophi/db`.
- [packages/lib/package.json](packages/lib/package.json): `@tokophi/lib` subpath exports map.
- [packages/lib/tsconfig.json](packages/lib/tsconfig.json): TypeScript compiler config for `@tokophi/lib`.
- [packages/sections/package.json](packages/sections/package.json): `@tokophi/sections` exports map.
- [packages/sections/tsconfig.json](packages/sections/tsconfig.json): TypeScript compiler config for `@tokophi/sections`.
- [packages/ui/components.json](packages/ui/components.json): shadcn Base UI registry config (`rsc`, CSS variables, alias paths).
- [packages/ui/package.json](packages/ui/package.json): `@tokophi/ui` exports map (`./styles.css`, `./<primitive>`, `./admin/*`).
- [packages/ui/tsconfig.json](packages/ui/tsconfig.json): TypeScript compiler config for `@tokophi/ui`.

## Tests and guards

- [test](test): root Vitest guard suites (DB setup, release guards, hygiene, compose env, source-code AST helper).
- [scripts/verify-source-size.mjs](scripts/verify-source-size.mjs): prevents `checkout.astro` and `product-editor.tsx` from exceeding line ceilings.
- [scripts/verify-openapi.mjs](scripts/verify-openapi.mjs): ensures every documented OpenAPI route exists on disk and every public route is documented or exempted.
- [scripts/verify-doc-authority.mjs](scripts/verify-doc-authority.mjs): enforces canonical entry links, one owner per concern, and a single execution queue (`TASKS.md`).
- [scripts/verify-traceability.mjs](scripts/verify-traceability.mjs): checks `REQUIREMENTS.md` MET evidence pointers against disk and validates task requirement/tracing IDs.
- [test/db-setup.ts](test/db-setup.ts): Vitest setup creating and migrating `<DATABASE_URL>_test` (refuses non-`_test` targets; fails on unreachable when `TEST_DB_REQUIRED=1`).
- [test/source-code.ts](test/source-code.ts): comment/string-stripping AST helpers (`codeOnly()`, `textWithoutComments()`) for source-reading guard tests.
- [test/compose-env.ts](test/compose-env.ts): shared parser reading `docker-compose.coolify.yml` env definitions for compose guard suites.
- [test/platform-finance-lock.ts](test/platform-finance-lock.ts): test lock/helper serializing suites mutating singleton `platform_finance`.
- [test/stubs](test/stubs): test stubs (such as `server-only.ts`) mapped in `vitest.config.ts`.
