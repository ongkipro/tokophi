# Architecture — tokophi

Updated: 2026-12-22
Expected stack: Existing repository — npm-workspaces monorepo: Next.js 16 (Seller, Super Admin) + Astro 7 SSR (Storefront, Account, Affiliate) + Astro 7 static (Landing, Panduan docs) over PostgreSQL 16 / Drizzle

> **This is the RECORD of what is built, not the design.** Design rationale and edges live in `specs/docs/ARCHITECTURE.md`, `specs/docs/SYSTEM_MAP.md`, `specs/PRD.md`, and `specs/decisions/`. Machine-checked code index: [`CODEMAP.md`](CODEMAP.md). Schema counts: [`specs/docs/SCHEMA.md`](specs/docs/SCHEMA.md). Ecosystem diagrams and open gaps: [`2026-12-22-ecosystem-gap-audit.md`](specs/docs/tasks/2026-12-22-ecosystem-gap-audit.md).

## Selected capabilities

| Capability | Decision | Proven operational |
|---|---|---|
| Database | PostgreSQL 16 + Drizzle (`packages/db`), RLS on store-scoped tables | Yes — `npm run verify-rls -w @tokophi/db` & `verify-rls-app` run in CI; schema head `0144` (`specs/docs/SCHEMA.md`) |
| Authentication | Seller: scrypt + jose HS256 JWT + optional TOTP / Google OAuth; Super Admin: `platform_admins` rank per request; Buyer: Google OAuth (`apps/account`, dormant); Affiliate: email/password + Cloudflare Email reset (`apps/affiliate`) | Yes — live in production (`app.`, `rich.`, `affiliate.`); `account.` deployed dormant (503) |
| Payments & Shipping | **Seller-Owned Money (`ADR 0023`)** & **Mengantar-only (`SOM-9`)**: direct bank transfer, opt-in BYOK payment plugins (`/plugin`), per-store Mengantar accounts (`SOM-7/8`), frozen read-only ledger (`SOM-6a`); platform AutoLaris for subscriptions only (`SOM-5`) | Yes — live on `tokophi.com`; Mengantar partner webhook (`0137`) deployed dormant awaiting Webhook Secret |
| Deployment target | Self-hosted: Cloudflare (edge/WAF/Email/SaaS) → Coolify/Traefik → Docker Compose (`docker-compose.coolify.yml`) on dedicated Vultr Singapore host (`ongkipro/tokophi-internal`) | Yes — live since 2026-07-13; dedicated host since 2026-11-01 (`specs/docs/DEPLOY.md`) |

## Current system

**Monorepo (7 deployable surfaces, 4 shared packages).**
- `apps/admin` (`@tokophi/admin`, `app.tokophi.com`): Next.js 16 Seller panel + hosts all `/api/public/*`, `/api/cron/*`, `/api/health/env`, and `/api/uploads/*` endpoints, plus the Seller MCP server (`/mcp`, `/oauth/*`, `ADR 0024`), dormant (404) until `MCP_ISSUER` is set.
- `apps/super-admin` (`@tokophi/super-admin`, `rich.tokophi.com`): Next.js 16 platform control plane, including the support inbox shared with Seller Bantuan (`0142`).
- `apps/storefront` (`@tokophi/storefront`, `<slug>.tokophi.id` + custom domains): one Astro 7 SSR container resolving tenant from the `Host` header in `src/middleware.ts` (`ADR 0009`); `<slug>.tokophi.com` 301s to `.tokophi.id`.
- `apps/landing` (`@tokophi/landing`, `tokophi.com`): Astro 7 static front door with zero DB dependency.
- `apps/docs` (`@tokophi/docs`, `panduan.tokophi.com`): Astro 7 + Starlight 0.42 static Seller guide (`PANDUAN_SPEC.md`).
- `apps/affiliate` (`@tokophi/affiliate`, `affiliate.tokophi.com`): Astro 7 SSR affiliate portal (`ADR 0022`), self-service email password reset (`0136`).
- `apps/account` (`@tokophi/account`, `account.tokophi.com`): Astro 7 SSR `Akun TokoΦ` buyer order hub (`ADR 0016`), deployed dormant (`503` until `BUYER-ACCOUNT-ENABLE`).
- Shared packages: `packages/db` (`@tokophi/db`), `packages/lib` (`@tokophi/lib`), `packages/ui` (`@tokophi/ui`, shadcn on Base UI + `@tokophi/ui/admin/*` + `design/admin-contract.json`), `packages/sections` (`@tokophi/sections`).
- Route & concern maps: [`CODEMAP.md`](CODEMAP.md), [`specs/docs/PAGE_MAP.md`](specs/docs/PAGE_MAP.md) (generated), [`specs/docs/CODE_MAP.md`](specs/docs/CODE_MAP.md), [`specs/docs/SYSTEM_MAP.md`](specs/docs/SYSTEM_MAP.md).

**Data layer.** Canonical schema in `packages/db/src/schema.ts` and hand-written idempotent migrations in `packages/db/drizzle/` (live counts in `specs/docs/SCHEMA.md`; never `npm run generate`). Money is `bigint` IDR (`_idr`). Two connection pools in `packages/db/src/client.ts` (`planPools()` in `db-identity.ts`):
- `db`: owner-mode pool (`DATABASE_URL`, backed in production by `PLATFORM_DATABASE_URL` = `tokophi_platform`, non-superuser with `BYPASSRLS` and no DDL privileges) for auth pre-session reads, `api/public/**`, cron sweeps, provisioning, Super Admin, Storefront, Account, and Affiliate.
- `appDb`: restricted pool (`APP_DATABASE_URL` = `tokophi_app`, non-superuser, no `BYPASSRLS`), enabled on `admin` via `DATABASE_RUNTIME_ROLE=app` and used exclusively by `withTenant()` / `withCurrentTenant()` (`SET LOCAL ROLE tokophi_app` + `app.store_id` GUC). Identity is verified against `pg_roles` once at startup before serving.

**Identity & authorization.** Merchant: `apps/admin/lib/auth.ts` (`session` cookie, `store_users.role` re-read per request) + `requireCapability()` (`lib/rbac.ts`, `lib/rbac-policy.ts`). Platform: `apps/super-admin/lib/platform-session.ts` (`platform_admins` rank re-read per request, `support < admin < owner`, `platformRouteGate()` + `platformGate()`). Impersonation: one-time 256-bit exchange via `impersonation_grants` (`0098`). Buyer (`apps/account`): Google OAuth + `buyer_sessions`. Affiliate (`apps/affiliate`): scrypt + `affiliate_sessions` (`0125`) + email reset tokens (`0136`). Second factor (TOTP + recovery codes, `0139`) covers Seller and Super Admin. AI assistants (dormant): opaque OAuth tokens bound to one store membership (`0144`).

**Providers & money (`ADR 0021`, `ADR 0023`).**
- Shipping + COD: Mengantar-only via per-store Mengantar seller accounts (`packages/db/src/mengantar-account.ts`, `packages/lib/src/mengantar*.ts`, `apps/admin/lib/shipping-quote.ts`, `apps/admin/lib/cod.ts`, `apps/admin/lib/mengantar-shipping.ts`, `apps/admin/lib/mengantar-tracking.ts`), Partner API 2.2 webhook (`/api/public/mengantar/webhook`, `0137`). KiriminAja runtime was removed in `SOM-9`; static reference tables (`kiriminaja_areas`, `kelurahan`) stay read-only.
- Buyer payments: direct bank transfer (`transfer`, Rp0 platform fee, `0128`), COD (`3,33%` incl. PPN settled through seller's Mengantar wallet), or opt-in per-store plugins (`apps/admin/lib/plugins/`, e.g. `autolaris` BYOK + `kelola` CRM, `store_plugins`). Platform AutoLaris (`platform_payment_channels`) bills TokoΦ subscriptions only (`SOM-5`, `createSubscriptionInvoice()`). `ledger_entries`, `payouts`, and `refunds` are frozen read-only (`SOM-6a`). Money map: [`specs/docs/FINANCE.md`](specs/docs/FINANCE.md).

**Deploy topology.** Cloudflare edge (proxied, Origin CA wildcard, Cloudflare for SaaS on `.tokophi.cc`, Cloudflare Email Sending on `cf-bounce.tokophi.com`) → Coolify/Traefik on dedicated Vultr Singapore VPS (`ongkipro/tokophi-internal`) → `docker-compose.coolify.yml`: `postgres`, `migrate` (exits 0), `seed` (exits 0), 7 slim multi-stage app containers (`admin`, `super-admin`, `storefront`, `landing`, `docs`, `account`, `affiliate`), **7** cron sidecars (`cron`, `cron-tracking`, `cron-tracking-events`, `cron-plugins`, `cron-order-expiry`, `cron-payment-advice`, `cron-domains`), `backup`, and `backup-offsite` (rclone → R2). Runbook: [`specs/docs/DEPLOY.md`](specs/docs/DEPLOY.md); DR: [`specs/docs/SLA-DRP.md`](specs/docs/SLA-DRP.md).

## Threats and controls

Detailed trust boundaries, encryption at rest (`INTEGRATION_TOKEN_KEY` AES-256-GCM), rate limits, webhook verification, and open security gaps live in [`specs/docs/SECURITY.md`](specs/docs/SECURITY.md):
- Tenant isolation: RLS via `appDb` + explicit `store_id` checks on un-RLS'd child tables (`AGENTS.md` child-table rule) and tenant-validated IDs on `api/public/**` (`storeSlug` selector).
- Public write surface (`apps/admin/app/api/public/**`): 7 routes (`ongkir`, `order`, `promo`, `pay/retry`, `pay/callback`, `pay/callback/[plugin]/[handle]`, `mengantar/webhook`), body-capped with `readPublicBody()`, signed callbacks (`?cb=` HMAC / `x-callback-token` / Mengantar HMAC + 5-min window), and header-only `CRON_SECRET` (`lib/cron-auth.ts`).
- Residual risks tracked in `SECURITY.md` & `TASKS.md`: in-process rate-limit fallback (Cloudflare WAF at edge), Coolify panel / origin-by-IP hardening (`Task 8.8`), and optional secret-header deprecation on legacy `?token=` callbacks until vendor confirms headers.

## Data & Decisions

- Authoritative store: Postgres (`tokophi-pgdata` volume); schema truth in `packages/db/src/schema.ts` and `specs/docs/SCHEMA.md`; migrations via `npm run migrate -w @tokophi/db` (hand-written, idempotent; `npm run verify-migrations -w @tokophi/db`).
- Decision index: [`DECISIONS.md`](DECISIONS.md) → [`specs/decisions/`](specs/decisions/).

## Verification

`npm test` (offline Vitest + 4 Astro checks) · `npm run test:release` (`verify-migrations`, `test:db` against `_test`, `verify-rls`, `verify-rls-app`, storefront `verify` 8/8) · `npm run verify:guards` (`verify:source-size`, `verify:openapi`, `verify:doc-authority`, `verify:traceability`, `verify-migrations`, `verify-rls`) · `codemap --check` · `node scripts/gen-page-map.mjs --check` · `npm run build:all` · `npm run lint`.
