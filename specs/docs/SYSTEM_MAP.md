# TokoΦ — SYSTEM MAP

> **Provenance.** Refreshed **2026-12-22** against `origin/main` `404605a1`, **source tree only** (no database
> queried): **109 tables**, **151 migrations** (`0000`–`0150`). Numbers that can only come from a database are marked
> *as of <date>, not re-measured*. What earlier refreshes corrected is in this file's git history.
>
> **For any route-level fact — which URL is which file, what it reads, what gates it — read
> [`PAGE_MAP.md`](./PAGE_MAP.md)**, which is generated from the tree and pinned fresh by a test. This file keeps
> the surfaces, the boundaries, the diagrams and the *why*. Companion docs: [`FLOWS.md`](./FLOWS.md) (sequence
> diagrams), [`STATUS.md`](./STATUS.md) (what is real vs. seeded), [`SECURITY.md`](./SECURITY.md) (trust boundaries).

---

## 1. The seven surfaces

TokoΦ is an npm-workspaces monorepo: **seven deployable apps, four shared packages, one Postgres**.
Every app is a service in `docker-compose.coolify.yml`, routed by Traefik on one host.

| # | Surface (UI name) | Package | Framework | Port | Prod host | Owns |
|---|---|---|---|---|---|---|
| 1 | **admin** ("Seller") | `@tokophi/admin` | Next.js 16.4 (App Router, RSC + server actions) | 3000 | `app.tokophi.com` | The merchant panel. **Also hosts every public HTTP endpoint** (`/api/public/*`), the cron routes (`/api/cron/*`) and the local media store (`/api/uploads/*`). |
| 2 | **super-admin** ("Super Admin") | `@tokophi/super-admin` | Next.js 16.4 | 3001 | `rich.tokophi.com` | The platform control plane. Cross-tenant on an owner-mode connection, deliberately outside RLS. |
| 3 | **storefront** | `@tokophi/storefront` | Astro 7 SSR (`output: "server"`, `@astrojs/node` standalone) | 4327 | `<slug>.tokophi.id` (+ `toko.tokophi.com`, custom domains) | The shopper site. **One container serves every tenant**, resolved from the `Host` header (ADR 0009). The `<slug>.tokophi.com` alias answers 301 → `.tokophi.id` (AGENTS.md, measured 2026-10-12, not re-measured). |
| 4 | **landing** | `@tokophi/landing` | Astro 7 static (`output: "static"`, node adapter only to serve `dist/`) | 4328 | `tokophi.com` (`www.` 301 → apex) | The marketing site, 10 pages; production entry `serve.mjs` adds the security headers. **No `@tokophi/db`, no `DATABASE_URL`** — the front door must serve when everything behind it is down. |
| 5 | **docs** ("Panduan") | `@tokophi/docs` | Astro 7 static + Starlight | 4339 | `panduan.tokophi.com` | The Seller help center (`specs/docs/PANDUAN_SPEC.md`). No DB. |
| 6 | **account** ("Akun TokoΦ") | `@tokophi/account` | Astro 7 SSR | 4329 | `account.tokophi.com` | The buyer account (ADR 0016): save an order after buying, per-store consent. **Not tenant-resolved.** Deployed **dormant**: every page answers 503 "belum dibuka" until Google sign-in is configured (`src/lib/availability.ts`; DEPLOY.md). |
| 7 | **affiliate** ("Affiliate TokoΦ") | `@tokophi/affiliate` | Astro 7 SSR | 4330 | `affiliate.tokophi.com` | Store affiliates' OWN accounts (ADR 0022, email + password — never the buyer account). Not tenant-resolved. Switch = `AFFILIATE_APP_URL` (empty = 503 "belum dibuka"); opened on production 2026-11-14 (BUILD-LOG). |

`account`, `affiliate`, `panduan` (and `www`, `app`, `rich`, `admin`, `api`, `toko`, …) are in
`RESERVED_SLUGS` (`packages/lib/src/store-slug.ts`), so no store can claim those subdomains; their Traefik routers
carry priority 100 over the store wildcard (`tokophi-stores`, priority 1).

| Package | What it is | Consumed by |
|---|---|---|
| `@tokophi/db` | Drizzle schema (`src/schema.ts`, 109 tables, 48 enums), the two pools `db` / `appDb` (`src/client.ts`), **`withTenant()`** (`src/rls.ts`), hand-written migrations, seed, verifiers (`verify-rls`, `verify-migrations`, `verify-ledger`), the provider-config loader, `mengantar-account`, `second-factor` and `mcp-grants`. Server-only. | admin, super-admin, storefront, account, affiliate |
| `@tokophi/lib` | Shared logic, 58 subpath exports (`packages/lib/package.json`, counted 2026-12-22): `format`, `billing`, `validate`, `cache` (rate limit + login streak), `provider-config`, provider clients (`autolaris`, `mengantar`, `mengantar-partner`), `mail`, `date-range`, `tracking-ids`, `recovery`, `impersonation`, `claim-token`, `affiliate`, `signup-code`, `store-slug`, `features`, … | every app except docs |
| `@tokophi/ui` | One UI library: 25 shadcn primitives on **Base UI** (not Radix) at `@tokophi/ui/<name>`, 24 composed patterns at `@tokophi/ui/admin/<name>`, and the one token stylesheet `@tokophi/ui/styles.css` that each app's global CSS `@import`s. | admin, super-admin, account, affiliate |
| `@tokophi/sections` | The Store-Builder section contract: `SECTION_TYPES`, `SECTION_DEFAULTS`, `SECTIONS_BY_TEMPLATE_TYPE`, `StoredTemplateData` (the shape of `page_templates.sections`). No dependencies. | admin (Puck editor) **and** storefront (Astro renderer) — this is what stops the two from drifting. |

### 1.1 The whole system

```mermaid
graph TB
    subgraph Public["Public internet"]
        Shopper["Shopper"]
        Merchant["Merchant (Seller)"]
        Affiliate["Store affiliate"]
        Operator["Platform operator (us)"]
        AL["AutoLaris (PSP: VA / QRIS / e-wallet)"]
        AI["AI assistant (MCP client)"]
        MG["Mengantar (courier aggregator,<br/>per-store seller accounts, partner API)"]
    end

    subgraph Surfaces["Seven surfaces"]
        LANDING["landing + docs (Astro static)<br/>tokophi.com · panduan.<br/>NO DB"]
        SF["storefront (Astro SSR)<br/>&lt;slug&gt;.tokophi.id<br/>tenant = Host header"]
        ADM["admin / Seller (Next.js)<br/>app.tokophi.com<br/>+ ALL public API + cron routes"]
        SA["super-admin (Next.js)<br/>rich.tokophi.com"]
        ACC["account (Astro SSR)<br/>account.tokophi.com<br/>dormant 503"]
        AFF["affiliate (Astro SSR)<br/>affiliate.tokophi.com"]
        CRON["7 cron sidecars (wget loops)"]
    end

    subgraph Data["Data layer"]
        TENANT["withTenant / withCurrentTenant<br/>appDb (tokophi_app) + app.store_id GUC"]
        OWNER["owner-mode pool<br/>tokophi_platform (bypassrls)"]
        PG[("PostgreSQL 16<br/>109 tables · 151 migrations (0000–0150)")]
        DISK["admin public/uploads<br/>(volume; MinIO deferred)"]
    end

    Merchant --> LANDING
    Merchant --> ADM
    Operator --> SA
    Shopper --> SF
    Shopper -. "claim link (after the order)" .-> ACC
    Affiliate --> AFF

    SF -- "POST /api/public/{ongkir,order,promo,pay/retry}" --> ADM
    SF -- "img src /api/uploads/*" --> ADM
    SF -- "own routes: /api/track, /api/ref, /api/checkout-session<br/>(store_id from Host)" --> OWNER
    SA -- "one-time grant → /impersonate?grant=…" --> ADM
    CRON -- "GET /api/cron/* (x-cron-secret header)" --> ADM

    ADM -- "Seller reads + writes<br/>(lib/data/*, lib/actions/*)" --> TENANT
    ADM -- "auth · public API · cron · provisioning" --> OWNER
    SF -- "catalog reads" --> OWNER
    SA -- "cross-tenant, by design" --> OWNER
    ACC -- "filtered on the signed-in buyer" --> OWNER
    AFF -- "filtered on the signed-in affiliate" --> OWNER
    TENANT --> PG
    OWNER --> PG
    ADM --> DISK

    AI -. "/mcp + /oauth/* (dormant without MCP_ISSUER)" .-> ADM
    ADM -- "subscription invoices only (SOM-5)" --> AL
    AL -- "POST /api/public/pay/callback<br/>(signed ?cb= / header / legacy ?token=)" --> ADM
    ADM -- "estimate / create order / cancel / pay-unpaid / tracking pull<br/>(each store's OWN seller key)" --> MG
    MG -- "POST /api/public/mengantar/webhook (0137)<br/>signed → trigger a pull, never a write" --> ADM
    SA -- "partner: register / rotate / list sellers (KYC)" --> MG
```

RLS coverage is not in the diagram on purpose: it can only be derived by asking Postgres. Run
`npm run verify-rls -w @tokophi/db` and believe its output. *As of 2026-12-21 (`SCHEMA.md`, a test DB migrated to
`0144`): 63 of 64 store-scoped tables with RLS, the exception `platform_activity` — not re-measured.*

### 1.2 Who talks to whom (the cross-surface edges)

| Edge | Mechanism | File |
|---|---|---|
| storefront → admin (API) | `fetch` to `ONGKIR_API` / `ORDER_API` / `PROMO_API` / `PAY_RETRY_API`, all derived from `PUBLIC_ONGKIR_API` + `PUBLIC_ORDER_API` (defaults `http://localhost:3000/api/public/…`); the storefront CSP lists that origin | `apps/storefront/src/lib/public-api.ts` |
| storefront → admin (images) | `ADMIN_BASE = new URL(PUBLIC_ONGKIR_API).origin` — **a load-bearing coupling**: change the ongkir URL and uploaded product images move with it | `apps/storefront/src/data/catalog.ts` |
| super-admin → admin | "Buka Dashboard Seller" (`impersonateStore`, **owner** rank) writes an `impersonation_grants` row (only the sha256 of a 256-bit handle, 120 s TTL) and returns `${ADMIN_URL}/impersonate?grant=…`; the admin route spends it with ONE conditional UPDATE and sets a 30-minute merchant `session` cookie on its own domain (cookies do not cross subdomains). `/impersonate/exit` ends it. | `apps/super-admin/lib/actions.ts` → `apps/admin/app/impersonate/route.ts` + `apps/admin/lib/impersonation.ts`; constants in `packages/lib/src/impersonation.ts` |
| cron sidecars → admin | seven `wget` loops in compose, header `x-cron-secret` (a `?secret=` request is refused and logged) | `docker-compose.coolify.yml`, `apps/admin/lib/cron-auth.ts` |
| AutoLaris → admin | webhook `POST /api/public/pay/callback` | `apps/admin/app/api/public/pay/callback/route.ts` |
| Mengantar → admin | partner webhook `POST /api/public/mengantar/webhook` (0137): one URL for every seller TokoΦ registered, HMAC over the raw body with the env's Webhook Secret, dormant (404) without it; the body only names an order, which is then PULLED with that store's own key | `apps/admin/app/api/public/mengantar/webhook/route.ts` → `refreshMengantarFromWebhook` in `apps/admin/lib/mengantar-tracking.ts` |
| admin / super-admin → Mengantar | per-store Public API (quote, book, cancel, pay-unpaid, track — the key sits in the URL path, redacted everywhere) and the partner API (register, key, rotate, list sellers incl. KYC) | `packages/lib/src/mengantar.ts`, `packages/lib/src/mengantar-partner.ts`, `packages/db/src/mengantar-account.ts` |
| admin / super-admin / affiliate → Cloudflare Email | transactional mail through the one sender `sendMail()`; off (no network call) while `CF_EMAIL_ACCOUNT_ID` / `CF_EMAIL_TOKEN` are unset. Buyer order emails are queued in `order_emails` inside the order transaction and drained by `/api/cron/tracking-events` | `packages/lib/src/mail.ts`, `apps/admin/lib/order-email.ts` |
| AI assistant → admin | Seller MCP (ADR 0024): OAuth (`/oauth/*`, `/.well-known/oauth-*`) then read-only tools at `/mcp`; every route answers 404 while `MCP_ISSUER` is unset | `apps/admin/app/mcp/route.ts`, `apps/admin/lib/mcp/` |
| storefront → account / affiliate | links only: the claim link on `/checkout/sukses` (`ACCOUNT_APP_URL`, token minted by `/api/public/order` with `ACCOUNT_CLAIM_SECRET`, HMAC, 30 days) and the store's `/affiliate` page → `affiliate.tokophi.com/gabung?toko=<slug>` (`AFFILIATE_APP_URL`) | `apps/storefront/src/lib/{account-link,affiliate-link}.ts`, `packages/lib/src/claim-token.ts` |

Everything else is **through the database**. There is no service mesh, no internal RPC, no queue. Work that must
happen after a commit runs in Next's `after()` (the plugin order hook in `/api/public/order`) or in a cron route.

---

## 2. The tenant boundary (where RLS actually sits)

- Every store-scoped table carries the same policy, first written in `0012`:
  `USING (store_id = app_current_store_id()) WITH CHECK (store_id = app_current_store_id())`, where
  `app_current_store_id()` reads the transaction-local GUC `app.store_id`. `stores` itself is keyed by `id`, so its
  policy (`0058_rls_stores.sql`) reads `id = app_current_store_id()` — and `verify-rls` cannot see it.
- **Three database roles** (compose + `SECURITY.md`): `tokophi` (bootstrap; only `migrate`/`seed` use it),
  **`tokophi_platform`** (`nosuperuser` + `bypassrls` + DML — the `DATABASE_URL` of every app surface) and
  **`tokophi_app`** (restricted; the admin's `APP_DATABASE_URL`, where policies enforce).
- `platform_activity` has a `store_id` and no RLS, deliberately (platform audit log, owner-mode only).
- Tables with **no `store_id`** (`order_line_items`, `product_media`, `menu_items`, `collection_products`, …) are not
  covered by a policy; `verify-rls` prints the current list. Writing to them follows the child-table rule in
  `rules/database-rls.md`: read the parent back inside the same `withTenant` txn first.

`withTenant()` (`packages/db/src/rls.ts`) is the whole mechanism:

```ts
export async function withTenant<T>(storeId: string, fn: (tx: typeof db) => Promise<T>): Promise<T> {
  await assertRestrictedDbIdentity();
  try {
    return await appDb.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as typeof db);
    });
  } catch (e) {
    throw scrubQueryError(e);
  }
}
```

`appDb` is the restricted pool where `DATABASE_RUNTIME_ROLE=app` (admin in production) and the owner pool
elsewhere; `SET LOCAL ROLE` enforces RLS either way. `withTenant()` is the only caller of `appDb`.

| Caller | Connection | Why |
|---|---|---|
| admin **reads** (`lib/data/*`) | `withCurrentTenant()` (`apps/admin/lib/tenant.ts`) → session → `withTenant` | An unauthenticated call passes the **nil UUID**, which matches no rows → fails closed. A table without `store_id` (`stores`) still needs an explicit `WHERE`. |
| admin **writes** (`lib/actions/*`) | `requireCapability(cap)` → `withTenant(session.storeId, …)` | RBAC first (throws `ForbiddenError` / `SuspendedError`), then RLS. |
| admin **auth** (`lib/auth.ts`, `lib/actions/auth.ts`), **provisioning** (`lib/provision.ts`) | owner-mode | Reads `store_users` before a session exists; under RLS it would lock everyone out. |
| admin **public API** (`/api/public/*`) | owner-mode + an **explicit** `store_id` resolved from `storeSlug` in the body | The shopper has no session, so there is no GUC to set. Tenant correctness on the checkout path rests on application code. `storeSlug` in the body is correct here (AGENTS.md). |
| admin **cron** (`/api/cron/*`, 7 routes) and the **plugin worker** | owner-mode | Iterate every store by design; `lib/plugins/**` scopes every query by an explicit `store_id`. |
| **storefront** | owner-mode | Resolves the tenant from `Host`, reads that store's catalog, and **writes with a Host-derived `store_id`**: `analytics_events` (`/api/track`), `affiliate_clicks` (`/api/ref`), `checkout_sessions` (`/api/checkout-session`) and the chat tables (`/api/chat/*`, all 404 while `CHAT_ENABLED = false` in `@tokophi/lib/features`). The client never names a store. |
| **super-admin** | owner-mode | Cross-tenant by definition. `withTenant` has zero call sites in `apps/super-admin` (grepped 2026-12-22). |
| **account**, **affiliate** | owner-mode | Zero `withTenant` call sites; every query filters on the signed-in buyer / affiliate account (`mine()` in `apps/account/src/data/orders.ts`; `account_id = me` in `apps/affiliate/src/data/affiliate.ts`). |

---

## 3. Core domain — ER diagram

Only the load-bearing tables. Money is `bigint` IDR throughout; all names are snake_case. `analytics_daily` still
exists in the schema but is **retired** (unread, unwritten); money on screens is derived from `orders` live.

```mermaid
erDiagram
    accounts ||--o{ stores : owns
    stores ||--o{ store_users : "has members"
    users ||--o{ store_users : "belongs to"
    stores ||--|| store_settings : "1:1 (bank_*, cod_enabled, sender_*, affiliate_enabled)"
    stores ||--|| store_stats : "1:1"
    signup_codes ||--o{ stores : "signup_code (0117)"
    stores ||--o{ store_mengantar_accounts : "per env (0116)"

    stores ||--o{ products : ""
    products ||--o{ product_variants : ""
    product_variants ||--o{ inventory_levels : "available (per location)"
    locations ||--o{ inventory_levels : ""

    stores ||--o{ customers : ""
    customers ||--o{ orders : "placed"
    stores ||--o{ checkout_sessions : "abandoned checkout (0044)"
    checkout_sessions ||--o| orders : "recovered_order_id"
    orders ||--o{ order_line_items : ""
    orders ||--|| order_financials : "immutable money split"
    orders ||--o{ shipment_bookings : "courier bookings"

    orders ||--o{ payments : "1..n (pay retry adds attempts)"
    payments ||--o| ledger_entries : "kind=sale (1 per payment)"
    orders   ||--o{ ledger_entries : "kind=sale | retur"
    shipment_bookings ||--o{ ledger_entries : "kind=adjustment, component"
    payouts  ||--o{ ledger_entries : "kind=payout | adjustment"
    stores   ||--o{ payouts : "withdrawal requests"
    orders   ||--o{ refunds : "buyer refunds (0112)"

    stores ||--o{ analytics_events : "funnel events"
    stores ||--o{ invoices : "subscription billing"

    orders {
        uuid id PK
        uuid store_id FK
        text number
        enum status "baru|diproses|dikirim|selesai|batal|retur"
        enum financial_status "pending|dibayar|refund_sebagian|refund"
        enum channel "meta_ads|tiktok_ads|google_ads|organic|other"
        bigint subtotal_idr
        bigint shipping_idr
        bigint tax_idr
        bigint total_idr
        text awb
        text ka_order_id
        text shipping_provider "NULL = historic KiriminAja order (read-only); mengantar"
        text mg_order_id
        text pay_token_hash "sha256 of the pay-retry secret (0118)"
    }

    payments {
        uuid id PK
        uuid order_id FK
        uuid store_id FK
        enum method "transfer|qris|ovo|gopay|dana|va|cod"
        enum status "menunggu|berhasil|gagal"
        bigint amount_idr
        bigint total "amount + gateway admin fee"
        text provider
        text trx_id
        text reff_id
        timestamptz expires_at "0118"
        timestamptz paid_at
    }

    ledger_entries {
        uuid id PK
        uuid store_id FK
        uuid order_id FK
        uuid payment_id FK
        uuid shipment_booking_id FK
        text component
        uuid payout_id FK
        enum kind "sale|retur|payout|adjustment"
        enum status "pending|available"
        bigint amount_idr "SIGNED, negative = money out"
        timestamptz available_at
    }

    payouts {
        uuid id PK
        uuid store_id FK
        bigint amount_idr
        enum status "menunggu|diproses|selesai|gagal"
        text bank_name "SNAPSHOT at request time"
        text bank_account
        text bank_holder
        text note
    }
```

**The ledger holds only historic balances** (see the note below), and a balance is DERIVED, never stored:
`saldo tersedia = Σ amount_idr WHERE status='available'` · `dana dalam proses = Σ WHERE status='pending'`. Nothing that
sums it may join `orders` (a `payout` entry's `order_id` is NULL). The book is append-only; partial unique indexes
make a double post a database impossibility:

| Index | Guarantees |
|---|---|
| `ledger_one_sale_per_payment` (0041) | a gateway callback retry cannot credit twice |
| `ledger_one_sale_per_order` (0040) | one sale per order |
| `ledger_one_retur_per_order` (0040) | a double-clicked "Retur" cannot double-refund |
| `ledger_one_adjustment_component_per_booking` (0094) | one shipping adjustment per booking component |

**The ledger is history (SOM-6a, 2026-12-01).** New sales credit nothing: `creditSaleForPayment` and friends are
explicit no-ops (§11). The rows above are what the ledger held before the cutover and are read, never extended. What
a sale is worth to the seller is the view `order_seller_entitlements` (Hak Seller: goods after discount + added PPN +
Mengantar ongkir; gross with an estimated net since 0135). Map of every money flow: `FINANCE.md`.

---

## 4. `apps/admin` (Seller)

Route inventory, per-route reads/writes and gates: **[`PAGE_MAP.md` → Seller](./PAGE_MAP.md#seller-merchant-panel--appsadmin)**
(66 pages, 29 API routes on 2026-12-22). This section keeps the boundaries.

### 4.1 Guards

- `middleware.ts` verifies the `session` JWT at the edge (jose, HS256 pinned, no DB) and redirects to `/login`.
  Outside the matcher: `api/public/`, `api/cron/`, `api/health/`, `api/uploads/`, `products/`, `robots.txt`, `icon.svg`.
  `/lupa-sandi`, `/atur-sandi` and the MCP/OAuth endpoints (`lib/mcp/public-paths.ts`) are exempt by exact match.
  `/impersonate` is exempted by **exact match** — `/impersonate/exit` must stay inside, because it reads the session it ends.
- The edge check proves only the signature. `getSession()` (`lib/auth.ts`) then requires the live `user_sessions` row
  (0150), so ending a device or changing the password signs it out. Pages with buyers or money also call `readGate()`
  (`lib/read-gate.tsx`), which refuses a role without the read capability.
- Every mutating server action starts with `requireCapability(cap)` (`lib/rbac.ts`) — **that** is the security
  boundary, not the middleware. It also refuses writes while billing is read-only (`SuspendedError`).
- **Refusals reach the user as a sentence, not a crashed page (O-01, 2026-11-30).** Both gate errors carry a digest
  `TOKOPHI_GATE:<sentence>` (`lib/gate-error.ts`), which Next keeps through production masking; every Seller client
  transition uses `useActionTransition()` (`components/admin/use-action-transition.ts`), which toasts a gate refusal
  and rethrows everything else; `app/(admin)/error.tsx` renders "Perubahan tidak disimpan" for a gate digest.
  `gate-error.test.ts` fails on any bare `useTransition` in `apps/admin`.

### 4.2 The HTTP endpoints admin hosts

| Route | Auth | Rate limit | What it does |
|---|---|---|---|
| `POST /api/public/ongkir` | none (CORS `*`) | 60/min/IP | `op=search` / `op=kelurahan` (area pickers) · `op=rates` → `quoteShipping()` (`lib/shipping-quote.ts`, the ONE price producer; Mengantar with the store's own account, refused while `MENGANTAR_ENV` is unset), filtered by platform-enabled couriers ∩ the merchant's per-service picks (`store_shipping_methods`), each rate labelled with the **effective** COD flag. Origin is the seller's pickup district, never the client's. `op=instant` was removed. |
| `POST /api/public/order` | none (CORS `*`) | 10/min/IP | The checkout boundary: re-normalises input, **re-quotes** shipping (a service missing from the fresh quote is refused), prices items from `product_variants`, enforces the COD chain (`lib/cod.ts`, §10), writes `orders` (+ `shipping_provider` stamp) and `order_line_items`, decrements stock, creates a `cod`, bank-`transfer`, or payment-plugin payment, attributes an affiliate code in a savepoint, flips the matching `checkout_sessions` row to `pulih`, mints the buyer-account claim token when `ACCOUNT_CLAIM_SECRET` is set, and schedules the plugin hook with `after()`. Body read via `readPublicBody()`; `items[]` capped at 100. |
| `POST /api/public/promo` | none (CORS `*`) | 30/min/IP | Voucher preview through the same `applyDiscount` the order uses (store-scoped). |
| `POST /api/public/pay/retry` | the order's one-time `payToken` (only its sha256 in `orders.pay_token_hash`) | 6/min/IP | "Bayar ulang": a new payment instruction for the same order, at most one live; copies the previous attempt's amounts (`lib/pay-retry.ts`). Every refusal is the same 404. |
| `POST /api/public/pay/callback` | header `X-Callback-Token`, or the signed `?cb=<reff>.<hmac>` (bound to one reference), or the legacy `?token=` (unbound, kept until the vendor confirms a header — do not close it); 401 in production when `AUTOLARIS_CALLBACK_SECRET` is unset | 60/min/IP | Settles TokoΦ **subscription invoices only** (SOM-5): exact amount match, marks the invoice paid and extends `current_period_end`, once per invoice. |
| `POST /api/public/pay/callback/[plugin]/[handle]` | the store's own sealed plugin callback secret (`?cb=` HMAC bound to plugin + store + `reff_id`, or `x-callback-token`); the store is resolved by an opaque random handle | 60/min/IP | SOM-4: a per-store payment plugin (BYOK AutoLaris) settles buyer `payments`/`orders` with exact-amount checks and **zero** platform ledger writes; cross-store references refused. |
| `POST /api/public/mengantar/webhook` (0137) | HMAC-SHA256 of `${x-timestamp}.${raw body}` with the env's partner Webhook Secret (60 s provider cache), constant-time, ±5 min; other-env deliveries refused; 404 while no secret | — (an unauthenticated request costs one HMAC, no I/O) | Test deliveries recorded and ignored. A real update is acked, then `after()` pulls the named order (same env + seller + store, still live) through the tracking writer; the body's status is never written. Rules: `rules/public-api.md`. |
| `GET /api/cron/{billing,tracking,tracking-events,plugins,order-expiry,payment-advice,domains}` | `x-cron-secret` header (`lib/cron-auth.ts`); `?secret=` refused + logged; 401 in production without `CRON_SECRET` | — | Driven by compose sidecars, intervals 86400 / 900 / 60 / 900 / 300 / 900 / 300 s. `tracking` sweeps Mengantar orders (`lib/mengantar-tracking.ts`) and retries queued Mengantar account registrations; `tracking-events` also drains order emails; `billing` also purges old sessions and reset links. Each tick records a `cron_runs` row. |
| `GET /api/health/env` | `cron-auth` | — | "Did the environment reach this container?" — provider key sources, no values. |
| `GET /api/uploads/[name]` | none (storefronts embed these) | — | Serves runtime-uploaded media; filename regex blocks traversal. |
| `GET /api/admin/labels` | `requireCapability("orders:write")` | — | One printable document of thermal labels (Pengiriman Massal). |
| `GET /api/admin/notifications` | Seller session (401 without) | — | The notification bell's feed, read inside the caller's tenant. |
| `GET /keuangan/laporan/export` | Seller session + `mayRead("finance:read")` (401 / 403) | — | CSV of the transaction report. |
| `/mcp`, `/oauth/{register,token,revoke}`, `/.well-known/oauth-*` | MCP bearer token on `/mcp`; public OAuth endpoints | 60/min + 2.000/day per grant on `/mcp`; 10/h/IP register; 30/min/IP token, revoke | Seller MCP (ADR 0024), 404 while `MCP_ISSUER` is unset. |
| `/api/auth/google/{start,callback}`, `/api/auth/signout`, `/api/csp-report` | — | — | Google OAuth (inactive without env), sign-out, CSP Report-Only receiver. |
| `GET /impersonate`, `GET /impersonate/exit` | one-time grant / the impersonated session | — | See §1.2. |

There is deliberately **no bot gate** on the shopper routes (they decide money; an empty User-Agent must not refuse
an order). Rate limits are a floor: decided in process, counted in `rate_limit_counters` (`packages/lib/src/cache.ts`).

### 4.3 RBAC

`lib/rbac-policy.ts` is the client-safe matrix (26 capabilities); `lib/rbac.ts#requireCapability` is the server guard.
Roles come from `store_users.role`.

| Role | Capabilities |
|---|---|
| `owner` | all |
| `admin` | all **except** `settings:write`, `integrations:write`, `landing:html`, `plugins:manage`, `integrations:script` (derived by subtraction) |
| `staff` | `products:write`, `discounts:write`, `content:write`, `orders:write`, `customers:write`, `crm:write`, `media:write`, `support:write`, `chat:read`, `chat:write`, `orders:read`, `customers:read` |
| `gudang` | `inventory:write`, `purchases:write`, `support:write`, `catalog:read` |
| `advertiser` | `discounts:write`, `affiliates:write`, `content:write`, `media:write`, `integrations:write`, `support:write`, `catalog:read` |
| `cs` | `orders:write`, `customers:write`, `crm:write`, `chat:read`, `chat:write`, `support:write`, `orders:read`, `customers:read` |

Consequences worth naming:
- `orders:read`, `catalog:read`, `customers:read`, `finance:read` and `support:read` are also the MCP scopes; `readGate` uses `orders:read`, `customers:read`, `finance:read`.
- `allowSuspended` opts a capability out of the read-only check where refusing would trap the merchant: support
  tickets, paying/cancelling a subscription invoice, saving the bank account, reading the domain settings, the affiliate CSV, and the plugin card.
- A new capability must be classified in `rbac-census.test.ts`.

---

## 5. `apps/super-admin` — routes → data → tables

Separate identity: table **`platform_admins`**, cookie **`platform_session`**. The operator's rank is re-read from
`platform_admins` on every request (`lib/platform-session.ts`), never taken from the cookie. Two gates, additive:
`platformRouteGate(path)` is the first await of every `(platform)` page (floors in `lib/route-roles.ts`, an unlisted
route is `owner`), and `platformGate(min)` guards every mutation: all 44 exported actions in `lib/actions.ts` and those in
`lib/actions/{affiliate-accounts,buyer-accounts}.ts` (counted 2026-12-22). An `owner` without 2FA reaches only
`/keamanan` (`lib/two-factor-policy.ts`). API
routes: `/api/auth/signout` and `/api/csp-report` only.

| Route | Floor | Reads | Tables |
|---|---|---|---|
| `/` Dashboard | admin | `getPlatform`, `getPlatformFinance`, `getRevenueSeries`, `getSubscriptionStats`, `getStatusDistribution`, `getInvoices`, `getActivity`, `getRiskQueue`, `getConversion`, `getFinanceStats`, `getPendingApprovals`, `getStores`, `getOpenTicketCount`, `getBackupHealth` | `stores`, `store_stats`, `invoices`, `accounts`, `orders`, `platform_activity`, `support_tickets` |
| `/toko`, `/toko/[id]` | support | `getStores`, `getHealthMap` · `getStoreById`, `getStoreHealth`, `getStoreBilling`, `getStoreMrr`, `getStoreInvoices`, `getStoreUsers`, `getStoreActivity`, `getStoreComp`, `getStoreAssistantCount` | `stores`, `store_stats`, `store_users`, `users`, `invoices`, `platform_activity`, `mcp_grants` |
| `/paket` | admin | `getFinanceStats`, `getSubscriptionStats`, `getConversion`, `getInvoices` | `invoices`, `accounts`, `stores` |
| `/tiket`, `/tiket/[id]` | support | `getTicketInbox`, `getTicketAdmin`, `getPlatformAdmins` | `support_tickets`, `support_messages`, `stores`, `platform_admins` |
| `/analitik` | admin | `getFinanceStats`, `getPlatformFinance`, `getSubscriptionStats`, `getSystemStatus`, `getServerMetrics`, `getGmvByCity`, `getConversion`, `getCourierCostAbsorbed`, `getStores` | `invoices`, `stores`, `orders`, `payments`, `cron_runs` + `node:os` |
| `/pelacakan` (conversion deliveries) | admin | `getTrackingHealth` (`lib/data/tracking-health.ts`) | `tracking_event_deliveries`, `store_tracking_channels`, `stores` |
| `/pengaturan` | admin | `getPaymentChannels`, `getPaymentGateways`, `getPlatformAdmins`, `getPlatformFinance`, `getProviderStatus` | `platform_payment_channels`, `platform_payment_gateways`, `platform_admins`, `platform_finance`, `shipping_provider_config` |
| `/keamanan` (own 2FA) | support | `getPlatformSecurity` (`lib/actions/security.ts`) | `platform_admins` |
| **`/pengiriman`** (Mengantar control) | admin | `getProviderStatus` (incl. the partner webhook card), `listMengantarAccounts`, `listUnknownMengantar`, `listStrandedMengantar`, `mengantarSellerFacts` (live partner list, KYC — 60 s cache), `listMengantarShareRules`, `mengantarShareSummary`, `getCouriers`, `getPlatformCod` (`lib/mengantar-ops.ts`, `lib/data.ts`) | `store_mengantar_accounts`, `shipment_bookings`, `orders`, `stores`, `shipping_provider_config`, `platform_couriers`, `platform_cod`, `platform_mengantar_shares` |
| **`/kode-daftar`** (signup codes) | **owner** (`SHIPPING_PROVIDER_MIN_RANK`) | `listSignupCodes` (`lib/shipping-data.ts`) | `signup_codes`, `stores` |
| **`/affiliate`** (affiliate accounts) | admin | `listAffiliateAccounts` (`lib/affiliate-accounts.ts`) | `affiliate_accounts`, `affiliate_sessions` |
| **`/pembeli`** (buyer accounts) | admin | `listBuyerAccounts` (`lib/buyer-accounts.ts`) | `buyer_accounts`, `buyer_sessions`, `buyer_store_links`, `buyer_order_claims` |
| `/log-sistem` | admin | `getActivityLog`, `getStoreOptions` | `platform_activity`, `stores` |
| `/update-log` | support | `lib/data/dev-logs.ts` (in code) | none |

Mutations that touch **money, identity or shipping** are audit-logged to `platform_activity` and report the outcome
they re-read: `compStore`, `extendTrial`, `setStoreComped`, `suspendStore`/`liftSuspension`/`approveStore`,
`resetOwnerPassword`, `resetStoreUserPassword`, `resetStoreUser2fa`, `revokeStoreAssistants`,
`addStoreUser`/`removeStoreUser`/`setStoreUserRole`, `createManualInvoice`, `setInvoiceStatus` (bookkeeping only —
never moves `current_period_end`), `createStore`, `invitePlatformAdmin` (owner), `resetPlatformAdminPassword`,
`resetPlatformAdmin2fa`, `saveGateways`, `savePlatformCod`, `saveCouriers`, `savePaymentChannels`, `syncPaymentChannels`
(never switches a channel ON — `payment-channel-sync.ts`), `setSubscriptionPpn`, `saveProviderCredentials` (a key is
stored only after a passed live test, `provider-credentials.ts`), and the Mengantar/signup-code actions
(`saveMengantarPartner`, `saveMengantarWebhookSecret`, `saveMengantarProductionOrigin`, `saveMengantarShareRule`,
`createSignupCode`, `setSignupCodeActive`, `retryStoreMengantar`, `rotateStoreMengantar`, `reconcileMengantarBooking`)
through injected `log` deps. `impersonateStore` is owner-rank and logged.

**Every operator line names the operator** (O-02, 2026-11-30): `logStore(who, storeId, text)` /
`logPlatform(who, text)` take the gated operator as a REQUIRED first argument and append " · oleh <email>"
unless the sentence already names them; the injected-deps modules interpolate `operatorEmail` themselves.
The support desk (`replyTicketAdmin`, `setTicketStatus`) logs too. Guard: `apps/super-admin/lib/audit-operator.test.ts`.
`testAutolarisConnection` creates a real Rp10.000 QRIS bill (`alTestConnection`).

---

## 6. `apps/storefront`

Route inventory: **[`PAGE_MAP.md` → Storefront](./PAGE_MAP.md#storefront-multi-tenant-shopper-site--appsstorefront)**.
`astro build` is DB-free (the image is built without `DATABASE_URL`); every DB read happens per request inside
`getCatalog(store)` etc., memoised per store for 15 s (`STOREFRONT_CACHE_TTL_MS`, `src/data/cache.ts`).

**Tenant resolution** — `src/middleware.ts` → `src/data/store.ts#getStoreByHost`, in order:
1. an **active** custom domain (`store_domains`, status `active` only; provisioned through Cloudflare for SaaS by
   `/api/cron/domains`, `apps/admin/lib/cloudflare-saas.ts`),
2. `<slug>.$STOREFRONT_BASE_DOMAIN`,
3. the first host label (sslip.io dev form),
4. `STORE_SLUG` / `DEFAULT_STORE_SLUG` — **only if the host named no store at all**.

A host that names an unknown slug gets a clean **404**, never another merchant's shop; a store that exists but is not
open (lapsed, suspended, not yet approved) gets a **503** (`getLockedStoreByHost`). `RESERVED_SLUGS` never resolve as a
store. The old demo label `batik-nusantara` 301s to `batiknusantara`; a store with an active primary custom domain
301s its other hosts to it (GET/HEAD only, never `/api/*`).

**The storefront's own writes**, all with `store_id` from `Astro.locals.store` (Host-derived), never from the body:

| Route | Writes | Guards |
|---|---|---|
| `POST /api/track` | `analytics_events` | bot UA (empty UA = bot) · 30/min/IP in process · silent `204` + `x-track` |
| `POST /api/ref` | `affiliate_clicks` — +1 per day for an active affiliate's code; stores nothing about the visitor and credits nobody | the same gates as `/api/track` (`src/lib/visitor-gate.ts`) |
| `POST /api/checkout-session` | `checkout_sessions` — progressive capture as the shopper types; upsert on `(store_id, session_id)`, `step` only moves forward, a `pulih` row is never resurrected; also the opportunistic `aktif → ditinggal` sweep (60 min of silence, at most once a minute per process — no cron) | bot UA · 60/min/IP in process · silent `204` + `x-capture` |
| `POST /api/chat/{send,read,poll}` | `chat_visitors`, `conversations`, `conversation_messages` | **404 while `CHAT_ENABLED = false`** (since 2026-11-16) |

`/api/search` (palette index) and `/api/csp-report` write nothing. Checkout, ongkir, promo and pay-retry go to the
admin's public API (§4.2). ⚠️ The storefront's bot/rate guards are per process; a distributed script with a browser
UA can still inflate the funnel.

**Two thank-you pages, both correct:** `/checkout/sukses` ends the cart funnel (payment instruction, "Bayar ulang",
the account claim link); `/thanks` ends the `/lp/[slug]` landing funnel (COD only). Every layout a shopper can convert
under (`Layout`, `CheckoutLayout`, `LandingLayout`) renders `MarketingPixels`.

---

## 7. The static and account surfaces

- **landing** (`apps/landing`): 10 Astro pages + `sitemap.xml.ts` (from `import.meta.glob`); `public/robots.txt`
  allows everything. Prices come from `@tokophi/lib/billing` (`BILLING.MONTHLY_IDR`) and are published in JSON-LD
  `offers` on `/` and `/harga`. CTAs use `PUBLIC_SIGNUP_URL` / `PUBLIC_LOGIN_URL` joined with `||`, not `??`, on
  purpose — an unset Docker `ARG` becomes `""`. **No `@tokophi/db`, no `DATABASE_URL`.**
- **docs** (`apps/docs`): Starlight, static, content in `src/content/docs/`. No DB.
- **account** (`apps/account`): middleware turns the cookie into a `buyer_sessions` ROW on every request; while
  closed (no Google config), every path is rewritten to `/belum-dibuka` (503) before any cookie or DB read. Sign-in is
  Google only; `/klaim` binds one order (claim token, unique `order_id`) after consent naming the store. Tables:
  `buyer_accounts`, `buyer_sessions`, `buyer_store_links`, `buyer_order_claims` (0121–0122). Seller side: Pelanggan →
  Akun Pembeli (`/pelanggan/akun`). An order is never matched to an account by phone or email.
- **affiliate** (`apps/affiliate`): email + password (scrypt), opaque session token with only its sha256 in
  `affiliate_sessions`, IP cap + per-account failure streak from `@tokophi/lib/cache`. Tables `affiliate_accounts`,
  `affiliates`, `affiliate_commissions` (0125), `affiliate_password_resets` (0136), `affiliate_links`, `affiliate_clicks`
  (0148). Pages beyond the dashboard: `/link`, `/laporan` (+ CSV), `/komisi`, `/toko`, `/rekening`, `/akun`; password
  reset by email at `/lupa-sandi` → `/atur-sandi`. Attribution happens ONLY in `/api/public/order`; the commission
  lifecycle ONLY through `applyOrderStatusChange` (`onOrderStatusForAffiliate`). The seller pays outside TokoΦ —
  commissions never touch the ledger. Spec: `specs/AFFILIATE_SPEC.md`.

---

## 8. Payments — AutoLaris (`packages/lib/src/autolaris.ts`)

> **Scope since SOM-5 (ADR 0023):** the PLATFORM AutoLaris key bills **TokoΦ subscription invoices only**. Buyer orders
> pay by direct bank transfer to the seller, COD, or a **per-store payment plugin** (the store's own AutoLaris key,
> `apps/admin/lib/plugins/autolaris/`, callback `/api/public/pay/callback/[plugin]/[handle]`) — never the platform key
> (`no-platform-autolaris-in-orders.test.ts`).

- Config through `getProviderConfig()` (`@tokophi/lib/provider-config`): the Super Admin row
  (`platform_payment_gateways.credentials_enc`, 0111) first, `AUTOLARIS_API_KEY` second; `AUTOLARIS_BASE` (default
  `https://api-h2h.autolaris.com`) and `AUTOLARIS_CALLBACK_SECRET` stay env.
- **Channels come from `GET /api/h2h/list_payment`** (`alListPayment`); `alProbeChannels()` merges that list. The old
  discovery-by-`create_payment` probe is gone (it created a real abandoned bill per channel). `channelActiveFromRc`
  (`integration-status.ts`) survives only for the rc a real checkout `create_payment` can return.
- *As of 2026-09-17 (production, not re-measured):* channels offered QRIS + VA BCA/BNI/BRI/Mandiri/Permata, OVO off by
  owner ruling.
- The brand is never shown to shoppers or merchants (ADR 0004): the storefront sees `{code, label, kind}` only, and a
  provider's own error text is replaced before it reaches a shopper.
- `payments.total` = `amount_idr` + the gateway admin fee (the shopper's fee schedule is `@tokophi/lib/payment-fees`,
  an owner ruling — `FINANCE.md`). Nothing is credited to the frozen ledger; see §11.
- Bills are created with a signed callback URL (`payCallbackUrl()`, `packages/lib/src/pay-callback.ts`); the old
  reusable `?token=` is no longer minted.

## 9. Shipping — Mengantar only (SOM-8/SOM-9, ADR 0023)

- **One provider for prepaid AND COD:** every store ships through **its own Mengantar seller account**
  (`store_mengantar_accounts`, one row per store and env, seller key AES-GCM under `mengantarKeyScope`). TokoΦ is the
  **partner**: it registers the account with the owner's email after consent (`packages/lib/src/mengantar-partner.ts`,
  `packages/db/src/mengantar-account.ts` — the only reader of a sealed key, `openStoreMengantar` fails closed).
  KiriminAja runtime, webhook, keys and switch were deleted in SOM-9; `kiriminaja_areas` / `kelurahan` stay as the
  area reference, and historic orders with `orders.shipping_provider IS NULL` are read-only.
- **Quote:** `quoteShipping()` (`apps/admin/lib/shipping-quote.ts`) — refuses while `MENGANTAR_ENV` is unset, opens the
  store's account, prices **from the seller's pickup area** (`store_settings.sender_mengantar_area_id`), never a
  client-chosen origin. `/api/public/order` re-quotes; a service missing from the fresh quote is refused.
- **Book / cancel / pay:** `bookMengantar` (idempotent, the store's own wallet pays — zero TokoΦ ledger debit),
  `cancelMengantar` (by the Mengantar `_id`, intent recorded before the call), "Bayar ongkir" = `pay-unpaid` for a
  booking created with too little balance (`apps/admin/lib/mengantar-shipping.ts`).
- **Track:** `apps/admin/lib/mengantar-tracking.ts` — `pollOne` pulls with the ORDER's own seller account and applies
  through the one writer (`syncOrderFromTracking`, forward-only, state machine). Driven by `/api/cron/tracking`
  (5 orders per store per tick, rotating) and, since 0137, by the **partner webhook** (`refreshMengantarFromWebhook`,
  one order per verified delivery). A waybill (`cnote_no`) fills `orders.awb` but is not a pickup; status comes from
  the provider's status only.
- **Operator:** Super Admin `/pengiriman` — Kurir & COD (couriers, COD cap/provinces, partner credential + origin,
  partner webhook card), Akun toko (each store's account, with Mengantar's KYC / email / phone verification from the
  live partner list), Perlu tindakan (unknown bookings, stranded orders), Bagi hasil (partner discount share).
- Rules and incident history: `rules/shipping-cod.md`; the webhook's trust boundary: `rules/public-api.md`, `SECURITY.md` §8.

## 10. COD — a chain of agreements

`apps/admin/lib/cod.ts#getCodPolicy` loads the rows; the pure `cod-policy.ts#buildCodPolicy` decides. All must agree:

| # | Condition | Source |
|---|---|---|
| 1 | the platform allows COD | `platform_cod.enabled` |
| 2 | **this merchant** wants COD | `store_settings.cod_enabled` (default **false**) |
| 3 | the TOTAL the buyer pays ≤ the cap | `platform_cod.max_amount_idr` (0 = no cap) |
| 4 | destination province is allow-listed | `platform_cod.allowed_provinces` (empty = anywhere) |
| 5 | the picked courier is one this store lets collect cash | `store_settings.cod_couriers` (default `['spx']`) ∩ platform-enabled, non-instant couriers |
| 6 | Mengantar can carry COD on this route, live | the rate's `!unsupported_cod && coverage_cod !== false` — always wins |

`/api/public/ongkir` labels each rate with the EFFECTIVE flag; `/api/public/order` is the boundary and refuses a COD
order that fails any condition. Condition 4's province is **derived** from the destination district the shopper
picked (`areaById`, `kiriminaja_areas` reference table) — the typed province is never trusted. The COD fee shown to
buyers is 3,33 % incl. PPN, min Rp2.775 (0135, `FINANCE.md`). The KiriminAja-era per-service `codAllowed` flag is
read by nothing (SHIP-CONFIG-1204 stage D).

## 11. Money — history, not a wallet (SOM-6a)

Buyer money no longer passes through TokoΦ: prepaid orders are paid to the seller's own bank/account (transfer or a
per-store payment plugin), COD cash lands in the seller's own Mengantar wallet. The platform **ledger, payouts and
refunds are frozen read-only history**: `creditSaleForPayment`, `settleOrderLedger`, `creditSalesForOrder` and
`refundUncreditedPayment` are explicit no-ops, and the Saldo, payout and refund screens and actions were removed on
2026-12-20 (`/saldo` redirects to `/keuangan`). Money screens now read orders: `/keuangan`, `/keuangan/penghasilan`
(`lib/data/finance.ts`) and `/keuangan/laporan` (`lib/data/finance-report.ts`, per-order rows + CSV). Revenue on the dashboard is `order_seller_entitlements.seller_entitlement_idr` (Hak Seller). Guard:
`apps/admin/lib/som-ledger-readonly.test.ts`. Money map: `FINANCE.md`.

## 12. Billing in one paragraph

One plan (ADR 0020): 3-day trial → **Rp178.500/mo**, annual **Rp1.713.600**; `BILLING` in `packages/lib/src/billing.ts`.
A signup code may carry `discount_first_invoice_idr`, applied once by `codeDiscountFor()` and stored as
`invoices.code_discount_idr` (0119). PPN 11% is the global toggle `platform_finance.subscription_ppn_enabled` (default
off), charged via `subscriptionCharge()`. `computeBilling()` returns the effective status, the money's
`billingStatus` and `operatorSuspended` separately. Only the pay callback, `compStore` and `extendTrial` move
`current_period_end`. Rules: `rules/billing.md`.
