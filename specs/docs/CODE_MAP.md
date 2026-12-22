# TokoΦ — Development Map (code · design · structure)

> The one-stop map of WHERE things live. Pairs with `SYSTEM_MAP.md` (surfaces, boundaries, the why),
> `PAGE_MAP.md` (every route → file → data/actions → gate, **generated**), `SCHEMA.md` (data model),
> `FLOWS.md` (sequences), `DEPLOY.md` (ops).
>
> **Provenance.** Refreshed **2026-12-22** against `origin/main` `404605a1`, **source tree only** (no database
> queried): every path, export and package name below was checked with `ls`/`rg`. Route tables are NOT kept here —
> they are in `PAGE_MAP.md`, which a test keeps fresh (this file once said "admin — 39 routes" while the directory
> held 55). Keep this file in sync when you add a surface, package, table, or major feature.

---

## 1. Overview

TokoΦ is a **Shopify-style commerce SaaS for Indonesia** — Bahasa Indonesia UI, IDR. **Seven surfaces, one monorepo,
one PostgreSQL.** **Single-plan billing** (3-day trial → Rp178.500/mo, annual Rp1.713.600, no first-month promo,
optional signup-code discount on the first paid invoice — ADR 0020; prices ex-tax; PPN 11% only when the global
`platform_finance.subscription_ppn_enabled` toggle is ON — default OFF, `0101`), all features unlocked. Provider brands
(KiriminAja/AutoLaris) are hidden from merchants and shoppers (`ADR 0004`); **Mengantar** is visible as the seller's own courier integration (`ADR 0018`, `ADR 0023`).

| Surface (UI name) | Package | Stack | Who uses it | Port |
|---|---|---|---|---|
| **admin** ("Seller") | `@tokophi/admin` | Next.js 16.4 (App Router) | a merchant / shop owner | 3000 |
| **super-admin** ("Super Admin") | `@tokophi/super-admin` | Next.js 16.4 | us (platform control plane) | 3001 |
| **storefront** | `@tokophi/storefront` | Astro 7 SSR (`@astrojs/node` standalone, per-request reads) | shoppers | 4327 |
| **landing** | `@tokophi/landing` | Astro 7 static | visitors of `tokophi.com` | 4328 |
| **account** ("Akun TokoΦ") | `@tokophi/account` | Astro 7 SSR | buyers (ADR 0016; deployed dormant) | 4329 |
| **affiliate** ("Affiliate TokoΦ") | `@tokophi/affiliate` | Astro 7 SSR | store affiliates (ADR 0022) | 4330 |
| **docs** ("Panduan") | `@tokophi/docs` | Astro 7 + Starlight, static | sellers reading the help center | 4339 |

---

## 2. Structure mapping (monorepo)

```
tokophi/
  apps/
    admin/          # "Seller" — route/page inventory: PAGE_MAP.md (generated; never counted by hand here again)
                    #   also hosts every /api/public/*, /api/cron/* and /api/uploads/* route
    super-admin/    # platform control plane — routes in PAGE_MAP.md
    storefront/     # Astro SSR shopper site — ONE deploy serves every store (tenant from the Host header):
                    #   src/middleware.ts → getStoreByHost() → {store, catalog} on Astro.locals
                    #   src/data/store.ts (host→store, RESERVED_SLUGS, custom domains) · cache.ts (per-store 15 s TTL)
    landing/        # tokophi.com marketing site, 10 pages (index, fitur, cara-kerja, demo, harga, kontak,
                    #   pembayaran-pengiriman, privasi, syarat, 404); serve.mjs = production entry. NO database — must serve even when the rest is down.
                    #   Prices from @tokophi/lib/billing.
    docs/           # Panduan (Starlight), content in src/content/docs/. NO database. Spec: PANDUAN_SPEC.md.
    account/        # Akun TokoΦ (ADR 0016), account.tokophi.com, NOT tenant-resolved:
                    #   src/middleware.ts (cookie → buyer_sessions ROW; closed → /belum-dibuka 503) ·
                    #   src/lib/availability.ts (the switch) · src/lib/session.ts · src/data/orders.ts (claim + the
                    #   ONE buyer predicate `mine()`) · src/data/account.ts (sessions, closure).
                    #   Seller side: lib/data/customers.ts (Akun Pembeli), lib/actions/{retur,pengaduan}.ts.
                    #   Deployed (Dockerfile + compose service), DORMANT until Google sign-in is configured.
    affiliate/      # Affiliate TokoΦ (ADR 0022), affiliate.tokophi.com, NOT tenant-resolved, its OWN accounts
                    #   (email + password), dormant while AFFILIATE_APP_URL is empty (opened on production 2026-11-14):
                    #   src/middleware.ts (cookie token → sha256 → affiliate_sessions ROW) · src/lib/availability.ts ·
                    #   src/lib/signin.ts (IP cap + per-account streak, from @tokophi/lib/cache) · src/data/auth.ts
                    #   (sign-up / credentials / sessions / password change + reset) · src/lib/password-reset.ts (the email) ·
                    #   src/data/affiliate.ts (my stores, ledger, bank details, apply by slug, invitations) ·
                    #   src/data/report.ts (daily figures, saved links, CSV rows) — every query keyed on account_id = me.
                    #   Seller side: lib/{affiliate-attribution,affiliate-mask,affiliate-url,commission-state}.ts,
                    #   lib/data/affiliates.ts, lib/actions/affiliates.ts, app/(admin)/affiliate/, Pengaturan → Affiliate.
                    #   Storefront: src/pages/affiliate.astro + src/lib/affiliate-link.ts, `?ref=` in MarketingPixels,
                    #   code field in components/CheckoutCodes.astro,
                    #   opened-link counter pages/api/ref.ts + lib/affiliate-click.ts. Pure: @tokophi/lib/{affiliate,affiliate-invite}.
                    #   Super Admin: /affiliate (lib/affiliate-accounts.ts, lib/actions/affiliate-accounts.ts).
  packages/
    db/             # @tokophi/db — Drizzle schema + hand-written migrations + seed + client + withTenant (server-only)
    lib/            # @tokophi/lib — shared logic (billing, formatters, validation, provider clients, …)
    ui/             # @tokophi/ui — the ONE UI library for Seller + Super Admin (primitives, admin patterns, tokens)
    sections/       # @tokophi/sections — Store Builder section registry (ADR 0009)
  scripts/          # gen-page-map.mjs (+ page-descriptions.json), verify-{source-size,openapi,doc-authority,traceability}.mjs, indexnow.mjs, ui-line-count.mjs
  ops/              # tokophi-probe.sh (live probe; scheduled by .github/workflows/uptime.yml), *.yaml = Traefik edge rules
  specs/            # PRD, AFFILIATE_SPEC, decisions/ (ADRs 0001–0024, no 0010), docs/ (this map, rules/, tasks/)
  CODEMAP.md        # machine-checked repository map (`npm run verify:codemap` / `codemap --check`)
  docker-compose.coolify.yml   # prod stack: postgres + migrate + seed + 7 apps + 7 cron sidecars + backup + backup-offsite
```

---

## 3. Packages mapping (`@tokophi/*`)

| Package | Exports / key modules | Notes |
|---|---|---|
| `db` | `.` (`db`, `appDb`, `withTenant`, `schema`, …), `./schema` (**109 tables**), `./client`, `./area-coords` (`resolveAreaCoords`), `./order-payment`, `./subscription-invoice` (`createSubscriptionInvoice`), `./provider-config` (loader/writers for encrypted AutoLaris subscription & Mengantar Partner rows), `./mengantar-account` (`openStoreMengantar`, `retryMengantarAccounts`), `./article-order`, `./second-factor` (`consumeSecondFactor` + enrolment for Seller and Super Admin 2FA — subpath only, never the index: it pulls `server-only`), `./mcp-grants` (`grantIsLive`, `endStoreGrants`), `./mengantar-bridges` (area id bridge); `migrations/` (**0000–0150**, 151 files) in `drizzle/`; `seed.ts`, `seed-recent.ts`, `seed-areas.ts`; verifiers `verify-rls.ts`, `verify-rls-app.ts`, `verify-migrations.ts`, `verify-ledger.ts`; `scripts/build-area-coords.mjs` + `build-ka-kelurahan-ids.mjs` (reference CSVs in `data/`) | **server-only**. `withTenant` lives here (`src/rls.ts`); `withCurrentTenant` is the admin's wrapper in `apps/admin/lib/tenant.ts`. |
| `lib` | 58 subpath exports. Money: `./billing` (`BILLING`, `computeBilling`, `storeSegment`, `quote`, `codeDiscountFor`, `subscriptionCharge`, `withPpn`), `./tax`, `./payment-fees`, `./order-finance`. Providers: `./provider-config` (row > env > default, 60 s cache), `./autolaris` (`alListPayment`, `alCreatePayment`, `alProbeChannels`, `alTestConnection` — platform subscription billing only), `./mengantar`, `./mengantar-partner`, `./mengantar-partner-share`, `./mengantar-webhook`, `./couriers`, `./integration-status`, `./provider-label`, `./redact`. Identity/security: `./password`, `./totp`, `./second-factor` (sealed secret, recovery codes), `./security-notice`, `./user-agent`, `./session-cookie`, `./session-revocation`, `./impersonation`, `./claim-token`, `./secret`, `./crypto`, `./csp`, `./cache` (in-process cache + rate limit counted in `rate_limit_counters` + login failure streak), `./rate-limit`, `./rate-limit-store`, `./google-oauth`. Commerce: `./validate`, `./tracking-ids`, `./recovery`, `./pay-callback`, `./affiliate`, `./affiliate-invite`, `./signup-code`, `./store-slug` (`RESERVED_SLUGS`), `./return-window`, `./complaint-service`, `./features` (`CHAT_ENABLED`). Misc: `./mail` (`sendMail`, the ONE sender), `./date-range` (WIB presets), `./csv`, `./support` (ticket categories/priorities), `./brand-logo`, `./format`, `./colors`, `./theme`, `./platform-theme`, `./taxonomy-suggest`, `./form-config`, `./like`, `./uuid`, `./working-days`, `./pg-errors`, `./env-file` | Provider clients are `server-only`. KiriminAja runtime modules removed in SOM-9 (guarded by `no-kiriminaja-runtime.test.ts`). |
| `ui` | `./styles.css` (the ONE token sheet: shadcn tokens + `--success/--warning/--info`, imported by Seller, Super Admin, account and affiliate), `./<name>` → `src/components/ui/` (25 primitives: `alert badge button card chart checkbox dialog dropdown-menu input label pagination popover sheet switch table tabs textarea tooltip …`), `./admin/<name>` → `src/components/admin/` (24 patterns: `page-header`, `empty-state`, `confirm-delete`, `responsive-table`, `kpi-tile`, `date-range-picker`, `status-tones`/`status-cell`, `board-group`/`board-columns`, `item-panel`, `two-factor-card`, `password-input`, …), `./lib/utils` (`cn`) | **shadcn on Base UI** — `render` prop not `asChild`; there is no `select` (use DropdownMenu/Tabs). Guards: `src/ui-library.test.ts` (stylesheet imported, tokens not redeclared, package stays domain-free — no `@tokophi/db`, no `@/`, no `next/headers`), `src/tone-contrast.test.ts` (WCAG contrast of the tone tokens). New registry components: `npx shadcn view <name>` → write under `src/components/ui/` with `import { cn } from "../../lib/utils"` (the CLI's `from "cn"` import is refused). |
| `sections` | `.` and `./registry` — `SECTION_TYPES`, `SECTION_DEFAULTS`, `SECTIONS_BY_TEMPLATE_TYPE`, `StoredTemplateData` | consumed by admin `/tema` (Puck, `lib/theme/puck-config.tsx`) + the storefront renderer. Narrow the PALETTE, never the RENDERER. |

---

## 4. Code mapping — admin / Seller (`apps/admin`)

Pattern: **route** (`app/(admin)/<x>/page.tsx`, `force-dynamic`) → **read** (`lib/data/<x>.ts`, inside
`withCurrentTenant`) → **write** (`lib/actions/<x>.ts`, `"use server"` + `requireCapability` → `withTenant`) → **UI**
(`*-client.tsx` + `components/admin/<x>/`, transitions via `useActionTransition`). Per-route reads, writes and gates:
**`PAGE_MAP.md`**. Below: where the cross-cutting concerns live.

| Concern | Files |
|---|---|
| Auth, session, RBAC | `lib/auth.ts` (jose JWT + `getSession`, which checks the `user_sessions` row), `lib/session-store.ts` (`startSession`, `renewSession`, `revokeSession`), `lib/actions/auth.ts` (sign-in, rate limit + failure streak), `lib/second-factor-pending.ts` (5-minute 2FA step), `lib/actions/security.ts` (password, 2FA), `lib/{,actions/}password-reset.ts` (`/lupa-sandi`, `/atur-sandi`), `lib/rbac.ts` (`requireCapability`, `ForbiddenError`, `SuspendedError`), `lib/rbac-policy.ts` (6 roles × 26 capabilities, client-safe), `lib/read-gate.tsx` (`readGate`: Pesanan, Pelanggan, Keuangan by role), `middleware.ts` (edge JWT gate) |
| Tenancy | `lib/tenant.ts` (`withCurrentTenant`, re-exports `withTenant` from `@tokophi/db`) |
| Gate refusals in the UI (O-01) | `lib/gate-error.ts` (`gateDigest`, `gateErrorMessage`, `refusalOr`), `components/admin/use-action-transition.ts` (`useActionTransition`), `app/(admin)/error.tsx`; guard `lib/gate-error.test.ts` |
| Impersonation (receiving end) | `app/impersonate/route.ts`, `app/impersonate/exit/route.ts`, `lib/impersonation.ts` (`consumeImpersonationGrant`, `logImpersonation`) |
| Provisioning / signup | `lib/provision.ts`, `lib/actions/register.ts`, `lib/signup-code.ts` (`lookupSignupCode`), `app/daftar/` |
| Public API boundary | `app/api/public/{ongkir,order,promo,pay/retry,pay/callback,mengantar/webhook}/route.ts` + `pay/callback/[plugin]/[handle]`; `lib/manual-order.ts` + `lib/internal-order.ts` (a Seller's manual order enters the same order handler), `lib/public-guard.ts` (`readPublicBody`, `rateLimited`, `MAX_CART_ITEMS`) |
| Cron | `app/api/cron/{billing,tracking,tracking-events,plugins,order-expiry,payment-advice,domains}/route.ts`, `app/api/cron/record-run.ts` (`cron_runs`), `lib/cron-auth.ts` (`cronAuthorized`, header only) |
| Shipping quote + COD | `lib/shipping-quote.ts` (`quoteShipping` — the ONE price producer, Mengantar-only), `lib/shipping-weight.ts` (`weightForCart`, `weightForOrder`, `stackedDims`), `lib/cod.ts` (`getCodPolicy`, loads rows) + `lib/cod-policy.ts` (`buildCodPolicy`, pure), `lib/data/areas.ts` (`provinceForDistrict`, `resolveMengantarDestinationFallback`) |
| Shipping actions & tracking (Mengantar-only, SOM-9) | `lib/actions/shipping.ts` (delegates to Mengantar; refuses historic pre-cutover orders read-only), `lib/actions/bulk-shipping.ts` (`bulkGenerateResi`, `markLabelsPrinted`), `lib/shipment-tracking-sync.ts` (`syncOrderFromTracking`, the one writer of tracking facts), `lib/mengantar-shipping.ts` (`mengantarOrderRates`, `bookMengantar`, `cancelMengantar`, `payMengantarUnpaid`, `mengantarStoreWalletSummary`), `lib/mengantar-tracking.ts` (`sweepMengantarTracking`), `lib/mengantar-readiness.ts`, `lib/courier-care.ts` + `lib/actions/courier-ticket.ts` (delivery proof, courier tickets, live), `lib/actions/mengantar.ts`, `app/api/admin/labels/route.ts`, `components/admin/{pengaturan/{jasa-kirim-card,sender-address-card,mengantar-card},mengantar-consent}.tsx` |
| Order status + ledger | `lib/order-status.ts` (`applyOrderStatusChange`, the ONE writer of `orders.status`), `lib/actions/orders.ts` (`setOrderStatus`), `lib/ledger-credit.ts` (`collectCodOnDelivery`; the ledger writers are no-ops); Saldo/payout code removed 2026-12-20 (SALDO-REMOVAL) — `/saldo` redirects to `/keuangan`, bank details save via `lib/actions/rekening.ts` (`saveBankAccount`) |
| Pay retry ("Bayar ulang") | `app/api/public/pay/retry/route.ts`, `lib/pay-retry.ts` (`retryDecision`, `instructionState`, `payTokenMatches`) |
| Billing (merchant side) | `lib/data/billing.ts` (`getBilling`, `getMyInvoices`, `getFaktur`), `lib/actions/billing.ts`, `components/admin/pengaturan/pay-subscription.tsx` (`PaySubscription`), `/akun/langganan`, `/faktur/[number]`, `app/api/cron/billing` |
| Seller MCP (ADR 0024) | `lib/mcp/config.ts` (`MCP_ISSUER` switch + identity, lifetimes, read scopes), `lib/mcp/oauth.ts` (pure: PKCE S256, redirect matching incl. RFC 8252 loopback port, DCR validation), `lib/mcp/oauth-store.ts` (owner pool: code exchange, refresh rotation + reuse revoke, `revokeGrant` + audit line, `revokeToken`), `lib/mcp/principal.ts` + `principal-rule.ts` (bearer → principal, refusal table), `lib/mcp/gate.ts` (`mcpGate`), `lib/mcp/server.ts` (`MCP_TOOLS`, `toolResult` 32 KB ceiling, `buildMcpServer`: visible-only registration, every body through `mcpGate`), `lib/mcp/tool.ts` (`McpTool`), `lib/mcp/redact.ts` (`untrusted`, `firstName`, masks), `lib/mcp/tools/{orders,catalog,customers,reports,support}.ts` (phase-1 read tools), `app/mcp/route.ts` (SDK `createMcpHandler`, both protocol eras), `lib/mcp/cimd.ts` (CIMD fetch: `isPublicAddress`, `parseCimdClientId`, `publicOnlyLookup`, `cimdGet`, `resolveCimdClient`), `lib/mcp/authorize.ts` (pure: the authorization request — fatal vs redirect errors, `iss`), `lib/mcp/consent-store.ts` (owner pool: `findClient`, `approveAuthorization` replaces the user's live grant), `lib/mcp/resume.ts` (park the authorize query across sign-in), `lib/actions/mcp-consent.ts` (approve/deny — re-validates everything), `lib/mcp/http.ts`, `lib/mcp/metadata.ts`, `lib/mcp/public-paths.ts` (exact middleware exemptions); connected assistants: `lib/mcp/assistants-store.ts`, `lib/actions/assistants.ts`, `components/admin/pengaturan/assistants-card.tsx`; page `app/oauth/authorize` (consent); routes `app/mcp` (the MCP endpoint), `app/oauth/{token,register,revoke}`, `app/.well-known/oauth-{protected-resource,authorization-server}`; tables from migration 0144; capabilities `mcp:connect` + five `*:read` in `lib/rbac-policy.ts` |
| Plugins (ADR 0021) | `lib/plugins/registry.ts` (`listPlugins`, `activatePlugin`, `deactivatePlugin`, `runOrderCreated`, `runPluginCron`), `lib/plugins/kelola/{wire,sync,index}.ts` (host pinned to `kelolatim.com`), `lib/actions/plugins.ts` (`plugins:manage`, owner), `app/(admin)/plugin/`, `components/admin/plugin/plugin-card.tsx`, `components/admin/kelola-order-panel.tsx`, `app/api/cron/plugins`; the order hook runs from `/api/public/order` via `after()` |
| Conversion tracking (ADR 0012/0013) | `lib/tracking-events.ts` (`enqueuePurchase`, `releasePurchase`, `purchaseFacts`), `lib/capi.ts` (Meta / GA4 / TikTok senders), `lib/google-ads-server.ts` (Google Ads), `lib/gtm.ts`, `lib/ad-channel.ts` (`adChannel`), `lib/crypto.ts`, `lib/data/{tracking,feed}.ts`, `lib/actions/tracking.ts`, `app/api/cron/tracking-events` |
| Abandoned checkout | `lib/data/checkout.ts` (`getAbandonedCarts` — mints the recovery link), `lib/cart-message.ts` (`cartMessage`), `lib/actions/checkout.ts` (`recordCartContact`), `components/admin/pelanggan/{account-badge,checkout-step-badge}.tsx`; guard `lib/recovery-wired.test.ts` |
| Custom domains | `lib/data/domain.ts`, `lib/actions/domain.ts`, `lib/cloudflare-saas.ts`, `components/admin/pengaturan/domain-card.tsx`, `app/api/cron/domains` |
| Media | `lib/actions/media.ts` (`saveImage`, sharp → WebP), `lib/image-store.ts` (`MAX_BYTES` 2 MB), `app/api/uploads/[name]/route.ts`, `/files` |
| Search palette | `components/admin/command-palette.tsx` (Ctrl/Cmd+K), `lib/search-model.ts` (pure), `lib/data/search.ts` (`getSearchIndex`) |
| Dashboard numbers | `lib/data/analytics.ts` (`getDailyStats`, the one producer), `lib/data/day-bucket.ts` (`dayKey`, WIB), `lib/data/dashboard.ts`, `lib/data/orders.ts` (`getDashboardOrderCounts`, `getOrderTotals`) |
| Finance report | `lib/data/finance-report.ts` (`financeReportRows`, `getFinanceReport`), `lib/data/finance-report-model.ts` (pure row/total rules), `lib/finance-report-csv.ts`, `lib/day-span.ts`, `app/(admin)/keuangan/laporan/` (page + `export/route.ts`) |
| Email | `lib/order-email.ts` (texts, `drainOrderEmails`), `lib/order-email-queue.ts` (`queueOrderEmail`), `lib/affiliate-notify.ts`, `lib/actions/buyer-email.ts` + `components/admin/pengaturan/buyer-email-card.tsx` (per-store switch, default off) |
| Notifications | `lib/data/notifications.ts`, `lib/notif-feed.ts`, `components/admin/notification-center.tsx`, `app/api/admin/notifications` |
| Env health | `app/api/health/env/route.ts`, `lib/env-health.ts` |

---

## 5. Code mapping — super-admin (`apps/super-admin`)

Routes, reads and floors: `PAGE_MAP.md` → Super Admin, and `SYSTEM_MAP.md` §5 (per-route data + audit coverage).

| Concern | Files |
|---|---|
| Reads | `lib/data.ts` (most `get*`, incl. `getTicketInbox`), `lib/shipping-data.ts` (`listSignupCodes`), `lib/mengantar-ops.ts` (`listMengantarAccounts`, `listUnknownMengantar`, `listStrandedMengantar`), `lib/mengantar-overview.ts` (`readinessSteps`), `lib/affiliate-accounts.ts`, `lib/buyer-accounts.ts`, `lib/data/tracking-health.ts`, `lib/backup-health.ts` (`getBackupHealth`), `lib/health.ts`, `lib/data/dev-logs.ts` (Update Log, in code) |
| Writes | `lib/actions.ts` (44 server actions, `platformGate` in each), `lib/actions/{affiliate-accounts,buyer-accounts}.ts`, `lib/actions/security.ts` (own 2FA), `lib/actions/auth.ts` (`signIn`, `signOut`, `changePlatformPassword`) |
| Decision modules (pure / dependency-injected, unit-tested) | `payment-channel-sync.ts`, `provider-credentials.ts`, `mengantar-credentials.ts`, `store-shipping-provider.ts` (`SHIPPING_PROVIDER_MIN_RANK` = owner, signup codes), `comp-invoice.ts`, `subscription-kpi.ts`, `backup-verdict.ts`, `ticket-assign.ts`, `tracking-health.ts`, `two-factor-policy.ts`, `activity-log.ts`, `list-page.ts`, `refused.ts` |
| Auth + rank | `lib/platform-auth.ts` (`platformGate(min)`, `platformRouteGate(path)`, `requirePlatformAdmin`), `lib/platform-session.ts` (row re-read every request), `lib/platform-rank.ts` (`support` 1 < `admin` 2 < `owner` 3), `lib/route-roles.ts` (`ROUTE_RULES`, `AFFILIATE_ACCOUNT_MIN_RANK`), `middleware.ts` (`platform_session` cookie) |
| Impersonation (sending end) | `impersonateStore` in `lib/actions.ts` → `impersonation_grants` row (0098) → admin `/impersonate`. |
| Shell + design | `app/(platform)/platform-shell.tsx`, `components/bits.tsx` (badges, `SegmentBadge`), `components/route-denied.tsx`, `lib/nav.ts` (`NAV`, `NAV_GROUPS`); index pages use `@tokophi/ui/admin/{page-header,kpi-tile}` (UI-UNIFY 4a); destructive operator actions (store member removal, password resets, Cabut VIP) go through `@tokophi/ui/admin/confirm-delete`, pinned by `lib/no-one-click-destroy.test.ts`; Toko/Tiket tabs are `@tokophi/ui/tabs` in `TabStrip` (UI-UNIFY 4b) |

Cross-tenant reads and writes run on the owner-mode connection; `withTenant` is never called here.

---

## 6. Code mapping — storefront (`apps/storefront`)

Route list: `PAGE_MAP.md` → Storefront (19 pages, 12 endpoints on 2026-12-22). There is **no `/akun`** —
buying never requires an account; the buyer account is the separate `apps/account`.

| Concern | Files |
|---|---|
| Tenant resolution | `src/middleware.ts`, `src/data/store.ts` (`getStoreByHost`, `getLockedStoreByHost`, custom domains via `store_domains`), `src/data/cache.ts` |
| Catalog + content | `src/data/catalog.ts` (per request, per store; `ADMIN_BASE`, `mediaUrl`, image widths), `src/data/{content,theme,landing,promo,checkout,tracking}.ts` |
| Calls to the admin API | `src/lib/public-api.ts` (`ONGKIR_API`, `ORDER_API`, `PROMO_API`, `PAY_RETRY_API`) |
| Checkout | `src/pages/checkout.astro` (`novalidate` is load-bearing), `src/pages/checkout/sukses.astro` (payment instruction, "Bayar ulang", account claim link via `src/lib/account-link.ts`), `src/components/CheckoutCodes.astro`, `src/lib/cart-variant.ts` |
| Landing funnel | `src/pages/lp/[slug].astro` (raw HTML executes — owner-only `landing:html`), `src/components/OrderFunnel.astro` → `/thanks` (COD only) |
| Own write endpoints | `src/pages/api/track.ts` (`analytics_events`), `src/pages/api/ref.ts` (`affiliate_clicks`), both behind `src/lib/visitor-gate.ts`; `src/pages/api/checkout-session.ts` (progressive capture + `aktif → ditinggal` sweep), `src/pages/api/chat/*` + `src/lib/chat.ts` (404 while `CHAT_ENABLED = false`) |
| Recovery link | `src/lib/recovery.ts` re-exports `@tokophi/lib/recovery` (HS256 `{sid, st}`, store-bound, 7 days, `CHECKOUT_RECOVERY_SECRET ?? AUTH_SECRET`); the mint is in the admin (`lib/data/checkout.ts`). ⚠️ Keep the pair in `packages/lib` — when the signer lived in the storefront it had zero callers for the life of the feature. |
| Pixels + feeds | `src/components/MarketingPixels.astro` (rendered by `Layout`, `CheckoutLayout`, `LandingLayout`), `src/data/tracking.ts` (`storeTracking`), `src/lib/product-feed.ts` + `src/pages/feed/{google,tiktok}.xml.ts` |
| Affiliate | `src/pages/affiliate.astro`, `src/lib/affiliate-link.ts` |
| Store Builder rendering | `src/components/sections/SectionRenderer.astro` + one component per section, consuming `@tokophi/sections`; templates from `page_templates.sections` |
| Verification | `npm run verify -w @tokophi/storefront` (builds, one server, every `check-*.mjs`) |

---

## 7. Data mapping (schema domains → SCHEMA.md)

**109 tables · 151 migrations `0000`–`0150`** (derived 2026-12-22: `grep -c 'pgTable(' packages/db/src/schema.ts` and
`drizzle/meta/_journal.json`; `packages/db/src/doc-counts.test.ts` fails when this line goes stale). Domains:
- **identity** — accounts, stores, store_stats, users, store_users, locations, store_counters, platform_admins, store_settings, impersonation_grants, rate_limit_counters, user_password_resets (0145)
- **catalog** — products, product_variants, product_media, product_options, inventory_levels (product save writes stock only when changed, compare-and-set on the loaded value — `updateProduct`, O-04), collections, collection_products, collection_conditions, media, product_taxonomy
- **purchasing** — suppliers, purchase_orders, purchase_order_items, stock_transfers
- **orders / money** — orders, order_line_items, order_financials, payments, fulfillments, shipment_bookings, ledger_entries, payouts, refunds, platform_payout, store_payment_methods
- **shipping** — `mengantar_areas`, `store_mengantar_accounts`, `platform_mengantar_shares`, `shipping_provider_config`, `platform_couriers`, `platform_cod`, `store_shipping_methods`, plus historical `kiriminaja_areas` and `kelurahan` (`shipping_aggregator` dropped in `0133` after `SOM-9`)
- **customers / CRM** — customers (`registered_at` NULL = Tamu; Seller totals/segment DERIVED from orders in `lib/data/customers.ts`, the stored `orders_count`/`total_spent_idr`/`segment` are seed-only — O-03), customer_addresses, checkout_sessions, customer_segments, reviews, leads, followups, wa_templates, wa_messages
- **discounts** — discounts, discount_usages, flash_sales, flash_sale_items
- **content / builder** — pages, blogs, articles, menus, menu_items, page_templates, promo_pages, landing_pages
- **marketing** — ad_channels, ad_metrics, analytics_events, analytics_daily (retired), store_tracking_channels, tracking_event_deliveries
- **buyer account (0121–0122)** — buyer_accounts, buyer_sessions, buyer_store_links, buyer_order_claims
- **affiliate (0125)** — affiliate_accounts, affiliate_sessions, affiliates, affiliate_commissions; affiliate_password_resets (0136); (0148) affiliate_links, affiliate_clicks
- **Seller sessions (0150)** — user_sessions: minted by `apps/admin/lib/session-store.ts`, checked in `lib/auth.ts` `getSession`, shown on `/akun/keamanan` (`sessions-card.tsx`), purged after 90 days by `api/cron/billing`
- **order emails (0149)** — order_emails: queued by `apps/admin/lib/order-email-queue.ts`, text + sender in `lib/order-email.ts`, drained by `api/cron/tracking-events` (60 s)
- **Seller MCP (0144)** — mcp_clients, mcp_grants, mcp_auth_codes, mcp_tokens
- **plugins (0120)** — store_plugins, plugin_kelola_orders, plugin_kelola_leads
- **platform** — plans, invoices, signup_codes, platform_finance, platform_payment_gateways, platform_payment_channels, domains, store_domains, notification_templates, platform_activity, cron_runs, support_tickets, support_messages, chat_visitors, conversations, conversation_messages

**RLS coverage is DERIVED — run `npm run verify-rls -w @tokophi/db` and believe its output.** *As of 2026-12-21
(`SCHEMA.md`, test DB at `0144`): 63 of 64 store-scoped tables with RLS, exception `platform_activity`; not re-measured
for this refresh.* Owner-mode exceptions (no tenant GUC): auth, provisioning, `/api/public/*`, cron, super-admin,
storefront, account, affiliate. `0126` added an index on every foreign key (guard `packages/db/src/fk-indexes.test.ts`).

---

## 8. Design mapping

- **System:** shadcn/ui **on Base UI (`@base-ui/react`), NOT Radix** + **Tailwind v4**, one token source
  `packages/ui/src/styles/globals.css` (exported as `@tokophi/ui/styles.css`; Seller, Super Admin, account and affiliate `@import` it;
  the Next apps redeclare nothing). Indigo `--primary`, `rounded-xl`, soft shadows, `text-muted-foreground` for secondary, `tabular-nums`
  for figures, AA, light/dark. Status tones `success` / `warning` / `info` as tokens + `Badge`/`Alert` variants; status words and colours come from `admin/status-tones`
  (contrast measured in `tone-contrast.test.ts`).
- **The 3 mistakes to avoid:** triggers use `render={<Button/>}` (not `asChild`); **no `Select`** (use
  DropdownMenu/Tabs/buttons); `Button`-as-link needs `nativeButton={false}`.
- **Components:** primitives `@tokophi/ui/<name>`, composed admin patterns `@tokophi/ui/admin/<name>`. The admin's
  local `components/ui` was deleted 2026-07-14; there is no mirror.
- **Shell:** Seller = `components/admin/` (`admin-chrome`, `sidebar`, `topbar`, `brand`, `nav-links`) + per-screen
  subfolders; nav `lib/nav.ts` (`NAV_GROUPS`, Produk/Pelanggan submenus, Plugin under Tema). Super Admin =
  `app/(platform)/platform-shell.tsx` + `components/bits.tsx`; nav `lib/nav.ts` (`NAV`, `NAV_GROUPS`).
- **Recurring patterns:** 2-column settings rail (Super Admin Pengaturan, Seller Akun) · segment/status tabs with
  counts (`tab-strip`) · responsive tables (`responsive-table`) · KPI tiles (`kpi-tile`) · confirm-before-delete
  (`confirm-delete`) · print sheet (`/faktur`) · drag-drop uploader (Files).

---

## 9. Feature → files mapping (key features)

**Conversion tracking, attribution & catalog feeds (ADR 0011 / 0012 / 0013):**
`packages/lib/src/tracking-ids.ts` is the **ONE** definition of a catalog id — `retailerId()` / `itemGroupId()` /
`purchaseEventId()`. The feeds, the storefront pixel and the CAPI sender all call it ·
`apps/admin/lib/tracking-events.ts` (`enqueuePurchase` / `releasePurchase` / `purchaseFacts` — built from the
COMMITTED ORDER, never from the request) · `apps/admin/lib/capi.ts` (Meta Graph, GA4 Measurement Protocol, TikTok
Events API) · `apps/admin/app/api/cron/tracking-events/route.ts` (the drain) · `apps/admin/lib/ad-channel.ts`
(`adChannel()` → `orders.channel`) · `apps/admin/lib/crypto.ts` (`INTEGRATION_TOKEN_KEY`, AES-256-GCM) ·
`apps/storefront/src/components/MarketingPixels.astro` · `apps/storefront/src/lib/product-feed.ts` +
`src/pages/feed/{google,tiktok}.xml.ts` · `apps/storefront/src/data/tracking.ts` (`storeTracking`).

| Feature | Core files |
|---|---|
| **Single-plan billing + PPN** | `@tokophi/lib/billing` (`BILLING`, `computeBilling`, `storeSegment`, `quote`, `codeDiscountFor`, `subscriptionCharge`) · `@tokophi/db/subscription-invoice` · admin `lib/data/billing.ts` + `lib/actions/billing.ts` · `/akun/langganan` + `PaySubscription` + `/faktur/[number]` · cron `/api/cron/billing` · Super Admin `setSubscriptionPpn` |
| **Signup codes (ADR 0019/0020)** | `signup_codes` + `stores.{shipping_provider,signup_code}` (0117) + `invoices.code_discount_idr` (0119) · `@tokophi/lib/signup-code` · admin `lib/signup-code.ts`, `lib/provision.ts` · Super Admin `/kode-daftar`, `lib/store-shipping-provider.ts` |
| **Mengantar shipping, the only provider (ADR 0018/0023)** | 0116 · `@tokophi/lib/{mengantar,mengantar-partner}` · `@tokophi/db/mengantar-account` · partner webhook (0137) · admin `lib/mengantar-*.ts`, `lib/shipping-quote.ts` · Super Admin `/pengiriman`, `lib/mengantar-ops.ts`, `lib/mengantar-credentials.ts` · rules `rules/shipping-cod.md` § Mengantar |
| **Pay retry ("Bayar ulang")** | 0118 (`orders.pay_token_hash`, `payments.expires_at`) · `/api/public/pay/retry` · `apps/admin/lib/pay-retry.ts` · storefront `checkout/sukses.astro` |
| **First-party plugins / Kelola CRM (ADR 0021)** | 0120 · `apps/admin/lib/plugins/**` · `/plugin` · `/api/cron/plugins` · spec `KELOLA_PLUGIN_SPEC.md` |
| **Buyer account (ADR 0016)** | 0121–0122 · `apps/account` · `@tokophi/lib/claim-token` · `/api/public/order` (mint) · Seller `/pelanggan/akun` · `FLOWS.md` §9 |
| **Store affiliate programme (ADR 0022)** | 0125 · 0136, 0146–0148 · `apps/affiliate` · see §2 for the Seller/storefront/Super Admin files · `specs/AFFILIATE_SPEC.md` |
| **Store lifecycle segments + VIP** | `stores.comped/compedReason/compedAt`, `stores.suspended_at` (0086), `store_stats.ship7dAvg` · Super Admin `/toko` tabs + `/toko/[id]` · `SegmentBadge` (`components/bits.tsx`) |
| **Two-level courier / payment control** | `platform_*` tables · Super Admin Pengaturan · Seller Jasa Kirim card (`store_shipping_methods`) · `/api/public/ongkir` ∩ filter |
| **Shopper payment fees** | `@tokophi/lib/payment-fees` (owner-ruled schedule; read by `/api/public/order`, checkout, landing). `store_settings.payment_fee_bearer` (0028) is a dead column — nothing reads it. Map: `FINANCE.md` |
| **Support tickets (2-sided)** | `support_tickets`/`support_messages` · Seller `/bantuan` + `lib/actions/support.ts` · Super Admin `/tiket` (inbox filters, internal notes, `replyTicketAdmin`, `setTicketStatus`, `setTicketTriage`, `assignTicket`) · shared `@tokophi/lib/support` · 0142 |
| **Media library + WebP** | `media` (0033) · `lib/actions/media.ts` (`saveImage`) · `/files` · `/api/uploads/[name]` · 2 MB cap |
| **Store Builder (ADR 0009)** | `page_templates` · `@tokophi/sections` · admin `/tema` (Puck, `lib/theme/puck-config.tsx`) · storefront renderer · `@tokophi/lib/colors` |
| **Impersonation** | Super Admin `impersonateStore` → `impersonation_grants` (0098, one-time, sha256 only) → admin `app/impersonate/route.ts` (spend) + `impersonate/exit` · `@tokophi/lib/impersonation` |
| **Provider credentials** | AutoLaris (subscriptions) + Mengantar Partner, sealed in the database and set from Super Admin (`apps/super-admin/lib/{provider-credentials,mengantar-credentials}.ts`, `packages/db/src/provider-config.ts`), env as fallback · subscription callback `/api/public/pay/callback` · channel sync `apps/super-admin/lib/payment-channel-sync.ts` (never switches a channel ON) |
| **Second factor (2FA)** | 0139 · `@tokophi/db/second-factor` · `@tokophi/lib/{totp,second-factor}` · `@tokophi/ui/admin/two-factor-card` · Seller `/akun/keamanan` · Super Admin `/keamanan` (`two-factor-policy.ts`: mandatory for `owner`) |
| **Abandoned checkout + guest/registered customers** | `checkout_sessions` + `customers.registered_at/password_hash/last_order_at` (0044/0045) · storefront `api/checkout-session.ts` + `lib/recovery.ts` + `checkout.astro` · `/api/public/order` stamps `pulih` · admin `lib/data/checkout.ts` + `lib/actions/checkout.ts` · `/pelanggan/keranjang` |
| **One UI library (UI-UNIFY)** | `packages/ui/src/{styles/globals.css,components/ui,components/admin}` · guards `ui-library.test.ts`, `tone-contrast.test.ts` · review + plan `tasks/2026-11-30-admin-ui-unification-review.md` |

---

## 10. Conventions (hard rules)

- **Single plan** — do NOT reintroduce Pemula/Bisnis/Skala tiers (the `plan_key` enum still holds them, legacy).
  Prices are DPP; PPN 11% only when the global toggle is on.
- **RLS + RBAC** on every new admin DB path: reads `withCurrentTenant`, writes `requireCapability` → `withTenant`.
  Never a bare module-level `db` for tenant data; a table without `store_id` needs an explicit `WHERE`.
- **White-label** — never show KiriminAja/AutoLaris brands, or any provider's error text, to merchants or shoppers
  (Super Admin sees brands; Mengantar is visible to the Seller, ADR 0018/0023).
- **Determinism** — no `Date.now()`/`Math.random()` in render paths. Seed billing dates use the real clock (`fromNow`).
- **Money** IDR via `IDR()`; **Base UI** rules (§8); build must pass + dev overlay 0 issues; `npm run lint -w @tokophi/admin` is a separate gate.
- **Secrets** never committed (gitignored `.env*`). Passwords scrypt `salt:hash` (`@tokophi/lib/password`), zero plaintext, never a fixed password.
- **Migrations are hand-written and idempotent** — never `npm run generate` (meta snapshots stop at `0095`). Rules: `rules/migrations.md`.

---

## 11. Infra mapping

- **Live:** a dedicated Vultr host (Singapore) running **Coolify v4** with the Docker Compose build pack, production
  since 2026-11-01 (`DEPLOY.md` → "Current server"; host identifiers are device-local, not in the repo). Domains:
  `tokophi.com` (landing), `app.` (Seller), `rich.` (Super Admin), `toko.` (demo store), `panduan.`, `account.`,
  `affiliate.`, `<slug>.tokophi.id` (stores). Every record is Cloudflare-proxied (Origin CA wildcard). Deploys are
  triggered manually through Coolify; markdown-only merges do not deploy.
- **Compose** (`docker-compose.coolify.yml`): `postgres` (volume `tokophi-pgdata`) · one-off `migrate` and `seed`
  (idempotent; `SEED_FORCE=1` refuses on real data without `SEED_DESTROY_CONFIG=1`) · `admin` (volume
  `tokophi-uploads`) · `super-admin` · `storefront` · `landing` · `docs` · `account` · `affiliate` · seven cron
  sidecars (`cron` billing 86400 s, `cron-tracking` 900 s, `cron-tracking-events` 60 s, `cron-plugins` 900 s,
  `cron-order-expiry` 300 s, `cron-payment-advice` 900 s, `cron-domains` 300 s) · `backup` (hourly check, a new
  `pg_dump -Fc` + `pg_dumpall --globals-only` when the newest dump is > 6 h old, verified with `pg_restore --list`,
  files older than 14 days deleted) · `backup-offsite` (rclone → Cloudflare R2, `--immutable`, retention
  `R2_RETENTION_DAYS` default 30).
- **DB roles in compose:** `migrate`/`seed` use the bootstrap `tokophi`; every app's `DATABASE_URL` is
  `PLATFORM_DATABASE_URL` (`tokophi_platform`); the admin additionally runs `DATABASE_RUNTIME_ROLE: app` with
  `APP_DATABASE_URL` (`tokophi_app`) for `withTenant`.
- **Migrations:** `packages/db/drizzle/` — current head **0150**. Written BY HAND, idempotent; drizzle applies the
  pending batch in ONE transaction, so one "already exists" rolls back everything behind it. Run
  `npm run verify-migrations -w @tokophi/db`. Migrate runs on deploy.
- **Env** (Coolify, names only): `PLATFORM_DATABASE_URL`, `APP_DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`,
  `AUTOLARIS_*` (TokoΦ subscription invoices only), `MENGANTAR_*`, `INTEGRATION_TOKEN_KEY`, `ADMIN_URL`,
  `PUBLIC_APP_URL`, `PUBLIC_ONGKIR_API`, `PUBLIC_ORDER_API`, `STOREFRONT_BASE_DOMAIN`, `ACCOUNT_APP_URL`,
  `ACCOUNT_CLAIM_SECRET`, `ACCOUNT_GOOGLE_REDIRECT_URI`, `AFFILIATE_APP_URL`, `GOOGLE_CLIENT_ID/SECRET`,
  `CF_SAAS_*`, `CF_EMAIL_ACCOUNT_ID/TOKEN` (mail; unset = off), `GOOGLE_ADS_DM_CREDENTIALS`, `CUSTOM_DOMAIN_CNAME_TARGET`, `R2_*`, `BACKUP_HEARTBEAT_URL`. Full census: `apps/admin/lib/env-census.test.ts`.
- **Monitoring:** `ops/tokophi-probe.sh`, scheduled by `.github/workflows/uptime.yml` (GitHub runs it far less often
  than its `*/10` cron — BUILD-LOG 2026-11-30); host watchdog per `DEPLOY.md`.
- **Deferred:** uploads → MinIO/S3 (today a container volume served by the admin); email/WhatsApp delivery for
  tickets and payment reminders (order, affiliate, password and security emails are built; see §4 Email). `MCP_ISSUER` is
  not in the compose file, so the Seller MCP stays dormant in production.
