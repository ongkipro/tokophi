# TokoΦ — STATUS: what is real, what is seeded, what is still fake

> **2026-12-13 14:45 UTC — Production = `760e64a6`** (PR #572): Mengantar partner webhook hardened after a review (streamed 16 KB body cap incl. chunked, secret from the 60 s provider cache — a forged request costs no DB read; KYC read cached 60 s). `SYSTEM_MAP.md` refreshed to the Mengantar-only, frozen-ledger system. 138 migrations. Probe exit 0.

> **2026-12-13 13:20 UTC — Production = `31aced73`** (PR #570), **138 migrations `0000`–`0137`**. Mengantar partner API 2.2: the partner webhook route is live but dormant (404) until an owner stores the Webhook Secret; Super Admin shows seller KYC / email / phone verification. GitHub Actions is working again. Probe exit 0.

> **2026-12-13 10:30 UTC — Production = `e174f1cb`** (PR #568): Seller and Super Admin show a loading skeleton while a page renders. Demo store TikTok pixel (dummy id) disabled — storefront console clean. Local CI (311 files / 2765 tests); GitHub Actions still blocked by billing. Probe exit 0.

> **2026-12-11 10:45 UTC — Production = `e43b10de`** (PR #566): Seller topbar balance comes from `getBalance()` (one ledger query); Analitik product/category cards say they are before the order voucher. Deployed on LOCAL CI (310 files / 2762 tests) because GitHub Actions is blocked by an account billing problem. Probe exit 0.

> **2026-12-10 09:45 UTC — Production = `a2e2a51c`** (PR #563): Seller product titles on one line; storefront galleries and product feeds show every uploaded photo. Demo store `batiknusantara` refreshed (24 products, 72 Gemini-generated photos, 30 days of dummy orders). **15 stores that never paid are suspended** (storefront 503, panel read-only, audit logged); petanihandal and the demo stay open. 137 migrations. Probe exit 0.

> **2026-12-08 21:56 UTC — Production = `43199dd0`** (PR #559): VOLUM-UI-1208 review fixes from an independent Gemini 4 Neon xhigh review — legacy product text (title > 70, short description > 180) never blocks an unchanged save, copies cut on grapheme boundaries, stock and payout-policy warnings worded in KPI pills, and the UI contract + one-library guards rewritten on the TypeScript AST. `test:db` 308 files / 2753 tests. No migration (137). Probe exit 0.

> **2026-12-08 20:50 UTC — Production = `7907ebe5`** (PR #556, VOLUM-UI-1208): Seller and Super Admin follow one admin size contract (`design/admin-contract.json`, adopted from volum-admin): buttons 32/36/40, inputs 36, text ≥ 12 px, radius ≤ 10, table cells 14 px, KPI tiles without icons, no tinted icon tiles; guarded by `packages/ui/src/admin-contract.test.ts` + `ui-primitive-library.test.ts`. Product title ≤ 70 / short description ≤ 180 (older longer titles accepted only unchanged). Geometry sweep Seller 38 + Super Admin 12 routes at 390/1366: 0 failures. `test:db` 308 files / 2752 tests. No migration (137). Probe exit 0.

> **2026-12-08 12:55 UTC — Production = `5709abfd`** (PR #553): Super Admin → Update Log now lists every live release up to v1.16.2 (was v1.13.5), guarded by `dev-logs.test.ts`. No migration (137). Probe exit 0.
>
> **2026-12-08 12:00 UTC — Production = `ef20d8ee`** (PRs #550 + #551, OPS-3-SLIM), 137 migrations. Production images are multi-stage: Seller 324 MB, Super Admin 307 MB, storefront 475 MB, landing 441 MB, account/affiliate 604 MB, migrate/seed (new db-jobs image) 377 MB — was 1.3–2.9 GB each. Every app container and the seed run as `node`. Operator scripts (`verify-ledger`) run on the db-jobs image (`DEPLOY.md` "Image shape"). Probe exit 0, disk 31 %.
>
> **2026-12-08 06:49 UTC — Production = `b26d9c86`** (PR #548), **137 migrations `0000`–`0136`** (`0136_affiliate_password_resets`). Affiliate self-service password reset by email (`/lupa-sandi` → one-time 30-min link → `/atur-sandi`) and affiliate notices (approved / rejected / commission paid) are LIVE: Cloudflare Email Sending from `noreply@tokophi.com`, `CF_EMAIL_ACCOUNT_ID` + `CF_EMAIL_TOKEN` set in Coolify on `affiliate` + `admin`. DMARC `p=none` + `rua` (monitoring). Probe exit 0, disk 40 %.
>
> **2026-12-07 10:25 UTC — Production = `9ba3efab`** (PR #546 UI-1207), 136 migrations `0000`–`0135` (no new migration). Seller/affiliate polish: voucher schedule toggle, phone layouts (Pelanggan, Keranjang, Follow-up, Saldo, Navigasi), Pengaturan section in URL, affiliate "Siap dibayar" from SQL, Super Admin store list uncapped. test:db 2693/2693. Probe exit 0; disk 39 % / 54 GB free after keeping only the live + previous image sha.
>
> **2026-12-07 04:53 UTC — Production = `30337d9b`**, 136 migrations `0000`–`0135`. SHIP-CONFIG-1204 shipped in four deploys: COD shown as 3,33 % incl. PPN and Hak Seller = gross with estimated net (0135, `e488eb54`); Super Admin one Pengiriman menu with the COD cap/province editor (`c6053e64`); Seller Pengiriman in 3 steps, free shipping on Diskon, KiriminAja-era COD code removed (`30337d9b`). Probe exit 0 after a manual build-cache cleanup (74 % → 55 %).
>
> **2026-12-06 10:35 UTC — Production = `6a0aa6e1`** (PR #540 COD-FIN-1206: COD fee preview = bill with free shipping; frozen SOM-6a ledger shown as history on chip/Keuangan/Penghasilan; Hak Seller one source; reconciliation post-freeze; Panduan COD). Probe exit 0, disk 61 %. Open: D1 (COD fee in Hak Seller?).
>
> **2026-12-06 09:18 UTC — Production = `33c0124e`** (PR #538: payment/COD FAQ + FAQPage on /pembayaran-pengiriman, Organization entity facts). IndexNow tokophi.com 200. Perplexity still 403 at the Cloudflare zone (owner). Probe exit 0.
>
> **2026-12-05 10:55 UTC — Production = `03c14c74`** (PR #536 AI-VIS-1205: tokophi.com open to AI in our robots.txt, /harga FAQ + FAQPage, IndexNow submitted 8 + 42 URLs → 202). Cloudflare zone still blocks AI training bots + Perplexity until the owner flips AI Crawl Control / Managed robots.txt. Probe exit 0.
>
> **2026-12-05 08:40 UTC — Production = `b80ccf56`** (PR #533 UI-1204: Seller Dashboard + Pesanan list, one-store topbar; PR #534 landing: one URL per page, logo, robots + AI training signal, ui-audit 0 FAIL). Still 99 tables · 135 migrations `0000`–`0134` (no migration). Probe exit 0, disk 41 %. Evidence: `BUILD-LOG.md` 2026-12-05.
>
> **2026-12-02 20:15 UTC — CHECKPOINT. Production = `15958885`, 99 tables · 135 migrations `0000`–`0134`, probe exit 0, disk 59 %.** Today, all verified on production: `c3ca6501` (migration `0133` dropped the retired `shipping_aggregator` table + `aggregator_provider` enum); `cfeca9ab` (PR #531 UI-REVIEW-1202 — Seller, Super Admin, Affiliate, Akun TokoΦ on `@tokophi/ui` + shadcn, raw palette classes → 0 and pinned, owner decisions D1–D4 built, dead controls removed); disk cleanup now aggressive at 65 % = the probe line (`0a77d586`, installed on the VPS); `15958885` (PR #532, migration `0134_page_seo` — Halaman SEO fields save and reach the storefront `<title>`/meta; Produk tabs; affiliate ledger paging). 🔴 Still true: 9 active stores cannot quote shipping until the owner grants Mengantar consent. Handoff + next steps: `tasks/OPEN.md` → "Checkpoint — 2026-12-02".
>
> **2026-12-02 10:05 UTC — SOM-4 AutoLaris Independent Per-Seller Payment Gateway Plugin (`feat/som-4-autolaris-plugin`):** implemented first-party BYOK payment plugin at `apps/admin/lib/plugins/autolaris/{wire,sync,index}.ts` registered in `apps/admin/lib/plugins/registry.ts` (zero new tables, zero migrations — still **100 tables · 133 migrations `0000`–`0132`**). Each seller activates AutoLaris at Toko Online → Plugin (`/plugin`, owner-only `plugins:manage`), pastes their own independent AutoLaris H2H API key (sealed AES-256-GCM in `store_plugins.secret_enc` alongside a random per-store 32-byte `callback_secret` and opaque 24-hex `callback_handle`), tests & discovers online channels read-only via `GET /api/h2h/list_payment` (explicitly excluding `COD`, which stays Mengantar-only), and toggles QRIS/VA/e-wallet channels per store. Aligned with `autolaris-payment-gateway` live-probe commits (`2d3a937`, `aad4664`), `zvarashop`, and `99ribu-cf`: per-store callback route `POST /api/public/pay/callback/[plugin]/[handle]` (documented in `specs/openapi/storefront-api.yaml`) authenticates via per-store per-payment HMAC `?cb=` (or `x-callback-token`, no `?token=` door), parses both flat & nested `{ data }` payloads + numeric IDs, enforces strict tenant isolation (`p.store_id` & `o.store_id` & `p.provider`), matches exact integer amount, and settles via core `settlePluginPaymentCallback` (`payments` CAS + `applyOrderStatusChange` + `releasePurchase` + `runOrderCreated`, **zero `ledger_entries`**); scheduled 15-min `api/cron/plugins` + Seller order detail **"Cek status AutoLaris"** run `POST /api/h2h/advice` per store with exact `00/PAID`-within-`expires_at` auto-settlement, holding post-expiry `00/PAID` and unproven/shipping statuses (`02/*`, `SUCCESS`, `BERHASIL`, `DELIVERED`) for Seller **"Konfirmasi lunas manual"**. Broken keys (`HTTP 401/403` / auth refusal) set `broken_at`, hiding QRIS/VA immediately while Transfer Bank & COD stay live. Storefront `enabledPaymentChannels(storeId)` reads non-secret `store_plugins.settings` generically (Rp0 TokoΦ admin fee, zero `"autolaris"` brand string in storefront/landing/`api/public`). Verified: `npm run test:db` **295/295 files · 2,663/2,663 tests passed (0 skipped)**, `verify:guards` (`source-size`, `openapi`, `doc-authority`, `traceability`, `verify-migrations`, `verify-rls` ✅), `lint` (0 errors), `check:storefront` & `check:landing` (0 errors), `build:admin` & `build:super` & DB-free `storefront` build clean, headless Chrome QA **16/16 renders (`light`+`dark`, `390`+`1440`, UTC TZ) + all interactive Seller/Storefront assertions PASS (0 errors, 0 overflow)**.
>
> **2026-12-02 07:31 UTC — VPS optimization + UI-UNIFY 5a/7 (`PR #526` merged `496f0ae7`) + REV-1130 P2 polish (`PR #527` merged `5a3a92e4`, LIVE on production):** production VPS cleaned (`33% → 28%` pre-deploy, `34%` / `60G` free post-deploy after pruning 2-releases-behind `2028dcdc`, 39 verified-empty anonymous volumes & 9 stale `ee446028` images removed, Postgres `VACUUM ANALYZE`, `tokophi-probe.sh` exit 0); `ops/tokophi-watchdog.sh` extended to all 7 always-on services (`account`, `affiliate` added). Light `--destructive` tuned to WCAG AA (`5.01:1` badge, `6.02:1` solid button); Super Admin raw Tailwind palette classes reduced **115 → 0** (`test/raw-palette-ratchet.test.ts`); shared server-safe dual-mode `ListPagination` adopted across Super Admin (`saldo-section`, `log-sistem`, `update-log`); 4 stale KiriminAja inline comments removed from `checkout.astro`. Closed P2 items **O-17** (order-detail guards, `"Tandai dikirim (manual)"`, `"Batalkan"` behind `ConfirmDelete`), **O-19** (non-backdrop-dismissable copyable `CredentialRevealDialog` across all 4 Super Admin credential flows), **O-20** (honest `getStoreMrr`, `"Catat pengingat bayar"`, PPN-toggle-gated Dashboard/Analitik copy), **O-24** (real `<slug>.tokophi.id` + `/halaman/` & `/blog/` preview URLs), **O-25** (Obrolan draft preservation + microsecond-exact Postgres cursors across Seller & Storefront chat), and fixed parallel `READ COMMITTED` flake in `affiliate-accounts.test.ts`. No schema/migration change (still **100 tables · 133 migrations `0000`–`0132`**). `npm run test:db` **292/292 files / 2,637/2,637 tests passed (0 skipped)**; lint, Astro checks, `build:admin` & `build:super` clean; headless Chrome QA (`light` + `dark`, `390` + `1440 px`, UTC TZ) **68/68 renders + all interactive assertions PASS (0 errors, 0 overflow)**.
>
> **2026-12-01 00:10 UTC — SOM-9 + SOM-10 (D2) on `feat/som-d2-remove-kiriminaja` (merged `7f310632`, LIVE on production):** full KiriminAja runtime removal while preserving static reference area tables (`kiriminaja_areas`, `kelurahan`) and historic order/booking/aggregator columns & rows (zero `DROP TABLE` / `DROP COLUMN`). Migration `0132_default_shipping_mengantar` switches `stores.shipping_provider` default to `'mengantar'`, backfills `stores`, `platform_shipping_config`, and `signup_codes` to `'mengantar'`, and wipes stored KiriminAja keys in `shipping_aggregator`. Deleted 20 retired KiriminAja runtime/test/probe/UAT/webhook files across `@tokophi/lib`, `apps/admin`, `apps/super-admin`, and `ops/`; extracted provider-neutral `apps/admin/lib/shipment-tracking-sync.ts`; preserved pre-cutover `shipping_provider IS NULL` orders as read-only; stripped `KIRIMINAJA_*` / `SHIPPING_PROVIDER` env forwarding from compose & `.env.example`; removed legacy KiriminAja panel/controls from Super Admin `Pengaturan → Kurir` while preserving `MengantarKeys` and `platform_couriers`; added `packages/lib/src/no-kiriminaja-runtime.test.ts` (live mutation-proven RED→GREEN) and synced OpenAPI, `PAGE_MAP`, `REQUIREMENTS`, `SCHEMA`, `CODE_MAP`, `SYSTEM_MAP`, `FINANCE`, `FLOWS`, `DEPLOY`, `SECURITY`, `rules/shipping-cod`, `AGENTS.md`, `CHANGELOG.md`. Schema **100 tables · 133 migrations (`0000`–`0132`)**; `verify-migrations` ✓, `verify-rls` ✅ (62/63 + `stores`), `verify-ledger` ✅, `verify-doc-authority` / `verify-openapi` / `verify-traceability` / `verify-source-size` ✓, `npm run test:db` **281 files / 2,589 tests passed (0 skipped)**, `lint` 0 errors (`super-admin` 0 warnings), `build:admin` & `build:super` & DB-free `storefront` build clean, `check:storefront` / `check:landing` / `check -w @tokophi/docs` clean, `verify -w @tokophi/storefront` **all 8/8 checks green (0 skipped)**, headless Chrome (`en-US`, 390×844 & 1440×900) clean across Seller `/pengaturan?section=pengiriman` & historic NULL-provider `/pesanan/PHI-HIST-SOM9` and Super Admin `/pengaturan?section=kurir` (0 KiriminAja UI) & `/pengiriman` (0 errors, 0 overflow).
>
> **2026-11-30 23:27 UTC — SOM-8 (D1) on `feat/som-d1-mengantar-cod` (stacked PR #521 open, NOT merged, NOT deployed):** migration `0131_store_cod_couriers` adds `store_settings.cod_couriers` (`text[]`, default `['spx']`); extended `cod.ts`/`cod-policy.ts` as the single COD answer for Mengantar (`platform_cod` kill-switch + cap + provinces ∧ `store_settings.cod_enabled` ∧ `store_settings.cod_couriers` ∧ live `mgEstimate` `!unsupported_cod && coverage_cod !== false`); lifted all 3 Mengantar COD locks (`shipping-quote.ts`, `api/public/order/route.ts`, `mengantar-shipping.ts` with mutually exclusive `COD` vs `goodsValue` + clean `MengantarPosCodIneligibleError` refusal), set `/api/public/ongkir` `codRequote: false`, added per-courier COD toggles (`[data-cod-courier]`) + seller-owned-money COD copy on `JasaKirimCard`, rewrote `"COD NEVER via Mengantar"` in `AGENTS.md`, `FINANCE.md`, `rules/shipping-cod.md`. Schema **100 tables · 132 migrations (`0000`–`0131`)**; `verify-migrations` ✓, `verify-rls` ✅, `npm run test:db` **293 files / 2814 tests passed (0 skipped)**, `lint` 0 errors, `build:admin` & `build:super` clean, `verify -w @tokophi/storefront` **all 8/8 checks green (0 skipped)**, headless Chrome (390×844 & 1440×900) verified Seller `JasaKirimCard` COD toggle + `cod_couriers` SQL read-back (`['jne', 'spx']`) with 0 errors and 0 overflow.
>
> **2026-11-30 23:10 UTC — SOM-7c (C5) on `feat/som-c5-seller-sync-lifecycle` (stacked PR #520 open, NOT merged, NOT deployed):** added read-only `mgInvoices` (`GET /invoices`) + 60 s cached `mengantarStoreWalletSummary` rendered in `[data-mengantar-invoices]` on `MengantarCard` (badged `"Baca-saja"`, zero withdraw button); suspended/closed stores (`stores.suspended_at IS NOT NULL` or `status = 'suspended'`) refuse `openStoreMengantar` (`store_suspended`, 0 outbound calls) while in-transit tracking (`sweepMengantarTracking` & `trackMengantar`) passes `{ allowSuspendedStore: true }` so booked parcels continue tracking to `selesai`/`retur`; added `syncMengantarSellerStates` (`SELLER_DEACTIVATED` → `blocked` pausing checkout and surfacing `"Dinonaktifkan Mengantar"` in Seller & Super Admin, restoring `connected` if re-enabled). No migration (still 100 tables · 131 migrations `0000`–`0130`); `verify-rls` ✅, `npm run test:db` **293 files / 2812 tests passed (0 skipped)**, `lint` 0 errors, `build:admin` & `build:super` clean, headless Chrome (390×844 & 1440×900) clean on Seller `/pengaturan?section=pengiriman` and Super Admin `/pengiriman`.
>
> **2026-11-30 23:01 UTC — SOM-7b (C4) on `feat/som-c4-partner-share` (stacked PR #519 open, NOT merged, NOT deployed):** migration `0130_mengantar_partner_share` adds `platform_mengantar_shares` (RLS enabled, no tenant policy; indexed on `(courier, effective_from)` & `updated_by`) and 5 snapshot columns on `shipment_bookings` (`mg_normal_price_idr`, `mg_seller_price_idr`, `mg_charge_idr`, `mg_platform_share_idr`, `mg_share_estimated`); pure `computeMengantarPartnerShare` in `@tokophi/lib/mengantar-partner-share` (exact BigInt ceiling, `takenBps = min(platformTakeBps, partnerBaseBps)`, sequential extra, negative share recorded as-is + `platform_activity` alert, zero private commercial % in repo); Super Admin `/pengiriman` adds `[data-mg-partner-share]` card badged `"Estimasi"` with owner-gated `saveMengantarShareRule` + audit trail. Schema **100 tables · 131 migrations (`0000`–`0130`)**; `verify-migrations` ✓, `verify-rls` ✅, `npm run test:db` **293 files / 2809 tests passed (0 skipped)**, `lint` 0 errors, `build:admin` & `build:super` clean, headless Chrome (390×844 & 1440×900) verified Super Admin `/pengiriman` rule save + SQL read-back with 0 errors and 0 overflow.
>
> **2026-11-30 22:33 UTC — SOM-7a (C3) on `feat/som-c3-mengantar-signup` (stacked PR #518 open, NOT merged, NOT deployed):** migration `0129_mengantar_registration_email` adds `store_settings.mengantar_email`; Mengantar Partner registration opened for every store (keeping `stores.approved_at` approval gate per owner decision #2; checkout routing still follows `stores.shipping_provider` until Wave D); `/daftar` + Google OAuth render/carry Mengantar consent unconditionally; `email_taken` surfaces exact owner-ruled copy (`"Email ini sudah terdaftar di Mengantar. Pakai email lain khusus untuk TokoΦ."`) with inline dedicated-email retry on `MengantarCard` (no paste-a-key path). `verify-migrations` ✓ (130 entries, head `0129`), `verify-rls` ✅ (62/63), `npm run test:db` **292 files / 2800 tests passed (0 skipped)**, headless Chrome (`en-US`, 390×844 & 1440×900) clean on `/daftar` & Seller `/pengaturan?section=pengiriman`.
>
> **2026-11-30 22:16 UTC — SOM Step C2 on `feat/som-c2-area-bridge-gap` (stacked PR #517 open, NOT merged, NOT deployed):** Mengantar area bridge expanded for parenthetical renames and slash variants (`areaNameCandidates` in `packages/db/src/mengantar-bridges.ts`), reducing unbridged districts from **111 → 40** (**6,990 / 7,030 = 99.43% bridged**) and bridging `+204` additional kelurahan (`71,489 / 78,764 = 90.76%`), with **0 unbridged historic order destinations** and **0 unbridged store pickup origins** measured read-only on production copy; added deterministic cached live `mgSearchArea` fallback (`resolveMengantarDestinationFallback`, refusing ambiguous multi-city matches) in `quoteMengantar` & `mengantar-shipping.ts`.
>
> **2026-11-30 22:11 UTC — SOM-6a (A5) on `feat/som-a5-ledger-readonly` (stacked PR #516 open, NOT merged, NOT deployed):** ledger, Seller `/saldo`, Super Admin `/pencairan`, and platform `refunds` frozen read-only for new orders (`creditSaleForPayment`/`settleOrderLedger`/`creditSalesForOrder`/`refundUncreditedPayment` no-ops, `collectCodOnDelivery` updates COD payment/order status only with 0 ledger writes, `requestPayoutInTenant` & `savePayoutPolicy` closed, `createShipment` writes `sellerDebitIdr: 0` with 0 ledger debits, `/saldo` & `/pencairan` moved under `Riwayat` with read-only banners while terminal CAS stays active for pre-existing open rows). `npm run test:db` on isolated `_test` DB: **292 files / 2796 tests passed (0 skipped)**; `npm run verify-ledger -w @tokophi/db` **Ledger verified ✅**; headless Chrome (`en-US`, 390×844 & 1440×900) clean on Seller `/saldo`, `/keuangan`, and Super Admin `/pencairan`.
>
> **2026-11-30 21:45 UTC — SOM-5 (A4) on `feat/som-a4-remove-order-autolaris` (stacked PR #515 open, NOT merged, NOT deployed):** platform AutoLaris key removed from all buyer order paths (`api/public/order`, `pay/retry`, `pay/callback` order half, `cron/payment-advice` order half, `lib/actions/payments.ts`, storefront `enabledPaymentChannels()`); kept exclusively for TokoΦ subscription invoices (`invoices.kind='subscription'`), Super Admin relabelled `"Pembayaran langganan TokoΦ"`. `npm run test:db` on isolated `_test` DB: **291 files / 2819 tests passed (0 skipped)**; `npm run verify -w @tokophi/storefront` **8/8 green**.
>
> **⏸ 2026-11-30 14:29 UTC — CHECKPOINT (session paused):** production on **`ecd956ed`**, verified — O-02 (audit lines name the operator), O-03 (customer totals derived from orders), O-04 (product save compare-and-sets stock). All seven web containers healthy, `migrate`/`seed` Exited (0), probe exit 0, seven hosts 200, disk 52 %. Next: `specs/docs/tasks/2026-11-30-review-followup.md` § CHECKPOINT.
>
> **2026-11-30 12:47 UTC — production on `4e6f028b`:** UI-UNIFY 1–4b live (one token source; tone tokens; `@tokophi/ui/admin/*`; Super Admin on the shared PageHeader/KpiTile/EmptyState with a 3-up dashboard; confirm before destructive operator actions; real tabs), O-01 (gate refusals as toasts) and **Next.js 16.4.6** (7 medium advisories closed). No migration (127). Disk 34 % after cleanup. BUILD-LOG 2026-11-30 12:47.
>
> **2026-11-25 09:08 UTC — INCIDENT closed: every public host was down since 2026-11-22 08:17 UTC** (302 loop / 503) because the
> Cloudflare SSL mode of `tokophi.com`, `tokophi.id`, `tokophi.cc` had been flipped to `flexible` in an account-wide sweep. Restored
> (com/id `strict`, cc `full`); apex, `app.`, `rich.`, `toko.`, `panduan.`, `batiknusantara.tokophi.id`, redirects and `op:"search"`
> verified; `ops/tokophi-probe.sh` all surfaces + DB OK. App, DB and migrations untouched. Runbook: `DEPLOY.md` → "Every host 302-loops".

> **2026-11-16 03:40 UTC — `feat/seller-streamline` — PR #488 merged, DEPLOYED `f8923bc0` 05:51 UTC (BUILD-LOG 05:55):** Obrolan hidden on every surface
> (`CHAT_ENABLED=false`, `/api/chat/*` 404), Files serves thumbnails (page 1 2,535 → 263 KB), Seller topbar bell = sidebar
> count, Super Admin sidebar pinned + backup status on the dashboard, backup sidecars verify dumps (`pg_restore --list`) and
> copy `--immutable`, Seller Dashboard Antrian Kerja = the Pesanan tab counts (25, not 15). **No migration** (still 127 · head `0126`). `npm run test:db` on an ai-testdb clone: **271 files green**
> after the two expected fixes. R2 offsite restored 2026-11-16 07:16 UTC (`offsite-ok`, bucket lock on `postgres/`).

> **2026-11-16 — UI-REVIEW-1116 (written on `fix/seller-superadmin-review-1116`, left uncommitted; ported onto `main` 2026-11-30, PR #493 merged `851c3a2a`, DEPLOYED `3b1ce65a` 2026-11-30):** Seller + Super Admin
> review; 25 fixes (report `specs/docs/tasks/2026-11-16-seller-superadmin-ui-review.md`). **No migration** (still 127 ·
> head `0126`). `npm run test:db` on a private `_test` DB: **271 files / 2688 tests passed** (+ new guards
> `rank-floors.test.ts`, `product-numbers.test.ts`). 🔴→🟢 once merged: Dashboard "Status Pesanan" breakdown (was the 50 newest
> orders only; Antrian Kerja + Uang tertahan were already fixed by #488). 🔴 still fake: ~~Pelanggan totals/segment (no writer, O-03)~~ derived from orders since 2026-11-30 (`fix/o03-o04-customers-stock`), Pemasaran channel cards (seed-only, O-06),
> Notifikasi switches (persist nothing). Local dev DB re-synced from production 2026-11-16 10:53 UTC (127 migrations,
> 101 tables / 180,122 rows identical) — `tokophi-sync-prod` reconfigured for the dedicated host.

> **2026-11-14 10:30 UTC — AFFILIATE-V11 on `feat/affiliate-v11` (PR open, NOT merged, NOT deployed):** `/lp` + `/promo`
> orders attribute `?ref=` (F-A13), Seller commission CSV (F-A11) + affiliate edit, Super Admin → Affiliate (reset
> password / disable — interim AFFILIATE-PW-RESET), storefront `/affiliate` shows rate + hold days. **No migration**
> (still 126 · head `0125`). `npm run test:db` on a scratch `_test` DB: **267 files / 2672 tests passed**.

> **2026-11-14 — AFFILIATE-P2 on `feat/affiliate-p2` (PR open, NOT merged, NOT deployed):** store affiliate programme with
> affiliates' own accounts (ADR 0022). Repo schema **99 tables · 126 migrations (head `0125_affiliate_programme`)**; on a
> scratch DB migrated to `0125`: `verify-rls` 62/63 store-scoped tables with RLS (exception `platform_activity`),
> `verify-rls-app` green. 🟢 real once merged: Seller `/affiliate` + Pengaturan switch, commissions from real orders,
> `apps/affiliate`. Production unchanged until merge + deploy; ships dormant (`AFFILIATE_APP_URL` empty).

> **2026-11-14 10:55 UTC — affiliate area OPEN (`AFFILIATE_APP_URL` set), demo store programme ON, #479 AFFILIATE-V11 deployed (`5efd052b`):** sign-up → apply verified on production (test rows deleted); `/lp` orders attribute `?ref=`, Seller CSV export + edit, Super Admin → Affiliate (reset password / disable). BUILD-LOG 2026-11-14 10:55.
> **2026-11-14 09:15 UTC — PR #476 (AFFILIATE-P2) + #477 (AFFILIATE-UX) deployed (`7125fb14`):** new `affiliate` service `(healthy)`; `affiliate.tokophi.com` answers **503 "Belum dibuka · Affiliate TokoΦ"** until `AFFILIATE_APP_URL` is set; production at **126 migrations** (`0125_affiliate_programme`), programme off on every store. Probe exit 0, disk 51%. BUILD-LOG 2026-11-14 09:15.
> **2026-11-14 05:06 UTC — PR #473 deployed (`f4998416`):** new `account` service `(healthy)`; `account.tokophi.com` answers **503 "Belum dibuka · Akun TokoΦ"** (dormant: no Google client, no `ACCOUNT_GOOGLE_REDIRECT_URI`), `/healthz` 200; store wildcard and every other host unchanged. Account sign-in has its own switch (`ACCOUNT_GOOGLE_REDIRECT_URI`, no compose default). Owner steps to turn it on: `~/Documents/work/notes/tokophi-panduan-owner-2026-11-14.md` (Google OAuth client, UU PDP text approval, session retention).

> **Current state — 2026-11-14 UTC (deploy of PR #471).** Production runs on the **dedicated host** (since 2026-11-01;
> `DEPLOY.md` → "Current server — the DEDICATED host"). Live commit **`6592fbae`** (deploy of PR #471 BUYER-ACCOUNT-P1, on top of #469 KEL-001 plugins,
> #468 pricing, #465 PAY-RETRY, #466 store-level shipping provider), admin / super-admin / storefront / landing
> `(healthy)` on that image on two consecutive polls; `migrate` + `seed` `Exited (0)`; NEW sidecar **`cron-plugins`**
> `(healthy)`, first tick `{"ok":true,"stores":0}`. **Schema: 95 tables · 125 migrations on production (head `0124_store_complaint_resolution`,
> max stamp 1787600003000)**. **Buyer account (ADR 0016, accepted 2026-11-14): merged and DORMANT** — `ACCOUNT_CLAIM_SECRET` /
> `ACCOUNT_APP_URL` unset on production, so the order API answers byte-identically, `/checkout/sukses` renders no
> "Simpan ke Akun" offer, the Seller menus (Pelanggan → Akun Pembeli, Pengaturan → Layanan Pembeli) are hidden and
> their routes 404; `apps/account` (account.tokophi.com) is NOT deployed on production yet; `buyer_accounts` = 0.
> 🟡 **Pending (BUYER-ACCOUNT-DEPLOY, branch `feat/account-deploy`, PR open, not merged):** Dockerfile + compose service `account` (dormant: no Google client ⇒ every page "Akun TokoΦ belum dibuka", 503) and the env forwards; UU PDP notes DRAFTED in `PRIVACY-COMPLIANCE.md` for owner approval. After it deploys, turning it on = Google redirect URI + `GOOGLE_*`, `ACCOUNT_CLAIM_SECRET`, `ACCOUNT_APP_URL` in Coolify + redeploy (`DEPLOY.md` → "Akun TokoΦ"). **Pricing (ADR 0020):** Rp178.500/mo, annual Rp1.713.600 (×12 −20%), trial 3 days, no
> Rp50rb promo; a signup code may carry a first-paid-invoice discount (default Rp100.000) — landing `/harga` shows the
> new prices; the 12 `menunggu` invoices issued before the deploy kept their amounts (Rp1.116.000 total, unchanged);
> signup codes: 0. **Plugins (ADR 0021):** Pengaturan → Plugin, Kelola CRM with Aktif / Nonaktif; `store_plugins` = 0,
> so every store is dormant (zero outbound requests); `/api/cron/plugins` without the secret → 401 JSON.
> **Shipping (ADR 0018 + 0019):** provider per store, production = 1 `mengantar` (demo store, owner-attached) + 16
> `kiriminaja`; platform switch = Mengantar (kill-switch); COD always KiriminAja; quotes identical to the pre-deploy
> baseline across all three deploys (demo non-COD → Mengantar `codRequote:true` SPX Rp5.700; demo COD → KiriminAja).
> **Payments:** "Bayar ulang" live (`/api/public/pay/retry`). **Disk:** four deploys in one day left 22 GB of build
> cache (67 % used, probe FAIL at the 65 % line); `tokophi-docker-cleanup.sh` run by hand with
> `TOKOPHI_CLEANUP_AGGRESSIVE_PCT=65` (cache only, rollback images kept) → 50 %, probe exit 0. Merges do NOT deploy
> here — trigger by hand. Still open: no alert channel; Mengantar production Partner origin + IP allow-list (O2); the
> first real courier booking + cancel; the first real "Bayar ulang" (`-n` reff_id unproven on `/submit`); the UU PDP
> processor line on the storefront privacy page before any store activates Kelola (owner approval).

> **Incident + boundary — 2026-09-07 (branch `feat/sweep-0907`).**
> **(a) PRODUCTION OUTAGE, ~70 h 20 min, cause = hosting BILLING, not hardware.** The single Vultr VPS
> `volumdev` (`45.77.33.112`, the box that runs all 18 containers) was **suspended for an unpaid
> balance from Fri 2026-09-04 20:27 WIB to Mon 2026-09-07 18:47 WIB**. Every host — `tokophi.com`,
> `app.`, `rich.`, `toko.` and every `<slug>.tokophi.id` — answered **Cloudflare 522** (origin
> unreachable) for the whole window. **Nobody was paged**: there is no off-box monitor and no Vultr
> balance alert, so it was found three days later from a merchant-style "the shop is down" report.
> Last on-box database backup before the stop: **2026-09-04 11:50 UTC**; the shared DB shows **zero
> orders since 2026-08-26**, so no order was lost. After the top-up the instance resumed on its own;
> `docker ps` showed all 18 containers healthy, the four hosts answered, `coolify-sentinel` restarted
> itself, and the checkout **kecamatan search was verified in Chromium against production**. Runbook:
> `DEPLOY.md` → "Origin unreachable / every host 522"; the DR record is `SLA-DRP.md` §2/§6.
> **(b) ✅ CLOSED 2026-09-17 — and superseded: production is now on the KiriminAja PRODUCTION account** (key + env from the Super Admin card, prefix `PHI`; checkout quotes 2 fast / 14 full rates on the demo route; BUILD-LOG 05:10 UTC). Historical record of the 2026-09-07 outage follows. ~~STILL OPEN — no order can be placed on production.~~ The KiriminAja **sandbox** answered
> `401 "Your IP address 45.77.33.112 were not allowed to access this API"`, so `/api/public/ongkir`
> `op:"rates"` returns `SHIPPING_QUOTE_UNAVAILABLE` → **no ongkir → no COD → no order** (a parcel we
> cannot price is a parcel we cannot ship, by design). Verified from inside the admin container: the
> key is intact, `KIRIMINAJA_ENV` is `sandbox`, and the container's egress IP IS `45.77.33.112` — the
> allow-list at the KiriminAja developer sandbox is what changed (or was reset by the suspension) and
> correcting it is an **owner action** on the vendor portal. Probe: `DEPLOY.md` → "KiriminAja 401
> after a restart"; contract note: `KIRIMINAJA.md` → "The sandbox enforces an IP allow-list".
> **(c) Shipped 2026-09-04:** PR #380 (the generated page map, Task 6.10) and PR #381 (Super Admin
> `/log-sistem` + page-map findings SA-1 / SA-2 / SA-4). The repository is **private again since
> 2026-09-04** — GitHub Actions minutes are metered on a private repo, so CI remains unmeasured (see
> the 2026-08-24 boundary below). **Re-derived today on this tree:** migrations **106 SQL files /
> 106 journal entries through `0105_roles_advertiser_cs`** (`ls packages/db/drizzle/*.sql | wc -l` and
> `_journal.json`); `npx vitest run --reporter=dot` → **139 files / 1136 tests green in 29 s** with the
> Docker DB up (the 2026-09-04 block's 137 / 1120 was true on that day — #381 added 2 files / 19
> tests, and this tree carries one more); `npm run verify-rls -w @tokophi/db` → **54/55 store-scoped
> tables with RLS** (exception `platform_activity`), **11** un-RLS'd child tables (`inventory_levels`
> left the list with `0100`); `packages/db/src/schema.ts` → **90 tables**.
>
> **Refreshed 2026-08-21 — PRE-RELEASE, BLOCKED.** The prior `v1.0.0 Release Edition` and “100% remediation closure” claims were invalidated by the 2026-08-16 precision audit. Current evidence is in [`AUDIT-SUMMARY.md`](./AUDIT-SUMMARY.md); accepted contracts are in [`REQUIREMENTS.md`](./REQUIREMENTS.md); root [`TASKS.md`](../../TASKS.md) owns the 42-task remediation queue and release gate.
>
> **Consolidation record — 2026-08-16.** `/home/ongki/Projects/tokophi` is the canonical checkout. Unique work recovered from secondary worktrees now lives here: the Account specification and proposed OpenAPI contract, the browser-runnable local Account prototype, the deployed order-finance task record, and corrected deployment safety notes. Redundant worktrees were classified but not deleted; destructive cleanup remains owner-gated.
>
> **KiriminAja unblocked — 2026-09-09 ~17:00 WIB.** The IP allow-list finally took effect and **production prices shipping again**: `/api/mitra/province` 200 (37 provinces), the public `op:"rates"` path 4 rates with COD true and the origin resolved to the seller's real pickup district, and a Chromium drive of the live checkout showing the total move to Rp125.400 (goods + Rp15.400 ongkir), 0 console errors. ⚠️ **Both the old and the new key pass, so no key swap was needed and production was never redeployed** — the running container already held a working key; the Coolify value was restored to the old key so it stays paired with prefix `5758`. The entry took ~30–50 min to apply after it looked correct on the dashboard. The three tasks the spec read produced (8.14 required fields, 8.15 `set_callback`, 8.16 PIN/balance) remain open.
>
> **Sweep 2 + STAGE 7 — 2026-09-09 (branch `feat/sweep-0909`).** 14 more tasks closed (open 26 → 10) and the release gate RUN FOR THE FIRST TIME: step 1 `lint` 0 errors · step 2 `test:release` **161 files / 1369 tests**, RLS 54/55, storefront 8/8 · step 3 `build:all` 4/4 · step 5 `verify:guards` (the four new guards + migrations + RLS) — all exit 0. Steps 4 (full browser matrix) and 6 (re-run every P0 reproduction into `AUDIT-SUMMARY.md`) are NOT met, so Stage 7 stays `[~]`. New: migration **0106** `rate_limit_counters` (shared limiter, not yet applied to the dev DB per the unmerged-branch rule). The 10 tasks still open are owner-gated (credentials, cost, or a destructive decision) except none.
>
> **Sweep — 2026-09-07 17:26 UTC (branch `feat/sweep-0907`).** Development map reconciled 1:1 with code and 14 open tasks executed by 15 parallel subagents (root `TASKS.md` Status lines are the ledger; BUILD-LOG entry of the same timestamp has the per-task evidence). Executable boundary: `npm run test:release` exit 0 in 90 s — **150 files / 1235 tests** (final run, after the stale-memo class fix), `verify-rls` **54/55**, storefront **7/7** checks; tsc 0 on admin, super-admin, lib, db; `astro check` 0 errors; eslint 0 errors. ⚠️ Production ordering is still blocked by the KiriminAja sandbox IP allow-list (owner action), unchanged.
>
> **Log Sistem — 2026-09-04 03:15 UTC.** Super Admin gained `/log-sistem` (the whole `platform_activity`, filtered + paged in the database, floor `admin`) and three page-map findings are closed: SA-1 `removeStoreUser`, SA-2 `setStoreComped`, SA-4 `savePaymentChannels` — each now reports what it WROTE before it logs. Super-admin suite **15 files / 121 tests green** (+2 files, +19 tests); `tsc` 0; `npm run build -w @tokophi/super-admin` exit 0; page map regenerated (super-admin 15 routes). Page-map report open count: 35 → 32.
>
> **Docs boundary — 2026-09-04 (Task 6.10).** Route-level facts now live in **generated** `PAGE_MAP.md` + `page-map.json` (`npm run page-map`; `test/page-map-fresh.test.ts` red when stale): 129 routes over the four surfaces. `CODE_MAP.md`/`SYSTEM_MAP.md` no longer carry route counts. The sweep that built it left **35 findings** in `tasks/2026-09-04-page-map-report.md` — none fixed yet except G-1 (the map's own rate-limit detector matched nothing) and RH-4 (`vitest.config.ts` now excludes `.claude/`: a bare run had been collecting 3603 files across stale worktrees; 137 / 1120 green in 36 s after). The two 🔴 are AD-3 (`BN` initials hard-coded on Pengaturan) and SF-1 (product feeds use raw `Host` for their origin). Suite: **137 files / 1120 tests green** (1 test added).
>
> **Executable verification boundary — refreshed 2026-08-27 (train PR #355–#365, deploys 509–519).** `npx vitest run` **135 files / 1117 tests green**; `astro check` 0 errors; tsc 0 (admin, super-admin, lib); migrations **106 entries through `0105`**. Landed since the 2026-08-24 boundary: store roles **Advertiser + Customer Service** (0105, described role picker); payout **transfer reference** on Tandai lunas + rejection reason/ref visible on merchant `/saldo`; storefront card overhaul (no third-line leak, no rating in grid, spacing rhythm, unified flow, promo at default width, reference-shaped mega menu); ⌘K results as cards; thanks-page payment UX (VA copy, downloadable QR named per order, per-method tutorials — E2E-verified with real AutoLaris payments); ads precision (Google Ads conversion = goods value; AM byte-verified; TikTok `user.phone` doc-confirmed); `npm run dev` scan fix; **default storefront tone = `netral` (white)** — explicit merchant picks survive, verified on production (permata `#fafafa`, batik `#faf6f2`). Money docs: `FINANCE.md` (map) + **`PRICING.md` (price card, new)**.
>
> **Executable verification boundary — refreshed 2026-08-24 (MKT-01; day closed at PR #349 / deploy 504 — see `specs/docs/tasks/2026-08-24-handover-irwansyah.md` for the full train #335–#349).** `npx vitest run` **134 files / 1112 tests green**; `astro check` 0 errors; `verify-migrations` healthy at **106 entries, `0000`–`0105`**; tsc 0 (admin, super-admin, packages/lib). Contracts moved: advanced matching selalu ON (kolom = dead record, 0103), conversion `value` = GOODS ONLY di ketiga platform (guard `value-is-goods.test.ts`), Pelacakan config jadi progressive-disclosure, plus KA webhook + AutoLaris digital order dan finance overhaul dari deploy-deploy sebelumnya (`specs/docs/FINANCE.md`). ⚠️ **This is a repo-suite boundary, not a release gate**: **GitHub Actions has not executed since the account's billing lapsed** — the PR status check fails without starting a job, so it is currently proving nothing. Treat CI green/red on any PR from this period as unmeasured.
>
> **Executable verification boundary — refreshed 2026-08-22 (Tasks 5.10 + 5.17, merged onto Task 5.3's tree).** `TEST_DB_REQUIRED=1 npm test` passed **122/122 Vitest files and 987/987 tests** against a throwaway `_test` database; `npx tsc -p apps/super-admin --noEmit` and `-p apps/admin` both exited 0; super-admin lint 0 errors / 3 warnings and admin lint 0 errors / 20 warnings; storefront `astro check` 0 errors / 14 hints, landing 0 / 0. ⚠️ The super-admin branch measured **119 files / 937 tests** on its own base (117 / 893 before it) — that figure is its own record, not a claim about this tree; the 987 above is the merged one. Two control-plane contracts moved to MET in `REQUIREMENTS.md`: **F-M15** (a payout is completed by a compare-and-swap on `status='diproses'`; `menunggu → selesai` was measured as accepted before the fix) and **SEC-9** (a minimum operator rank per route group, enforced above each page's first privileged read — measured live for `support`/`admin`/`owner` across all eight route classes). No migration was needed, so the journal is unchanged at 100 entries.

> **Executable verification boundary — refreshed 2026-08-22 (Task 5.3).** `TEST_DB_REQUIRED=1 npm test` passed **118/118 Vitest files and 900/900 tests** against a throwaway `_test` database; `npx tsc -p apps/admin --noEmit` exited 0; `npm run lint -w @tokophi/admin` exited 0 with **0 errors and 21 warnings** (unchanged baseline). Store-user invitations are now covered by `apps/admin/lib/actions/users.test.ts` — 7 real-PostgreSQL tests over duplicate retry, cross-store linking, two forced uniqueness races, rollback after the credential mint, and the invited → accepted transition.
>
> **Earlier boundary — 2026-08-21 (Task 4.13).** `TEST_DB_REQUIRED=1 npm test` passed **112/112 Vitest files and 870/870 tests** against a throwaway `_test` database; `tsc --noEmit` exited 0 for Admin, Super Admin and `@tokophi/db`; admin lint exited 0 with **0 errors and 21 warnings**, super-admin lint 0 errors and 3 warnings. Earlier boundary: the dedicated local database run passed **90/90 Vitest files and 722/722 tests**. Default `npm test` passed **82 files / 662 tests and skipped 8 DB-coupled files / 60 tests**. Storefront Astro checking completed with **0 errors, 0 warnings, 14 hints**; Landing completed with **0 errors, 0 warnings, 0 hints**; Admin and Super Admin TypeScript checks exited successfully. ⚠️ The sentence "Admin/Super Admin lint remains red with **6 errors and 4 warnings**" was true on 2026-08-16 and is not true today — measured 2026-08-21: **0 errors** on both, 21 and 3 warnings. The 2026-08-16 figures are kept above as a dated record, not as a current claim.
>
> **Release blockers — recounted 2026-08-24 against evidence, not against stale flags.** **Stage 4 is COMPLETE**: all 13 P0 tasks carry documented completion evidence (BUILD-LOG entries and/or `[x]` flags — reconciled 2026-08-24 after the flags were found under-reporting by 16 tasks). The active queue is now **14 P1 open** (5.1, 5.4–5.9, 5.12–5.15, 5.18–5.20 — of which 5.8/5.19/5.20 are owner-gated decisions/credentials and 5.12 is blocked on GitHub Actions billing) **and 7 P2 open** (6.1, 6.3, 6.4, 6.6–6.9 — 6.1 is blocked on 5.12–5.15). No production release sign-off until the Stage 7 executable gate passes; that gate has not been run.
>
> **Data/security status:** the 138-entry migration journal (repo, 100 tables) is healthy through `0137_mengantar_partner_webhook` (encrypted Mengantar partner Webhook Secret per env + last verified delivery on `shipping_provider_config`), `0136_affiliate_password_resets` (one-time affiliate password reset links, sha256 only, RLS on with no policy), `0135_entitlement_gross_cod_net` (view `order_seller_entitlements`: Mengantar orders gross incl. COD fee + estimated deductions/net; columns appended only), `0134_page_seo` (adds `pages.seo_title` / `seo_desc`, the Halaman editor SEO fields that were never saved), `0133_drop_shipping_aggregator` (drops the retired KiriminAja provider table `shipping_aggregator` + enum `aggregator_provider`; area tables and historic order columns kept), `0132_default_shipping_mengantar` (defaults `stores.shipping_provider` / `shipping_provider_config.active_provider` / `signup_codes.shipping_provider` to `'mengantar'`, wipes stored KiriminAja secrets, zero destructive drops, ADR 0023 SOM-9), `0131_store_cod_couriers` (`store_settings.cod_couriers`, default `['spx']`, ADR 0023 SOM-8), `0130_mengantar_partner_share` (`platform_mengantar_shares` + `shipment_bookings.mg_*` share columns, ADR 0023 SOM-7b), `0129_mengantar_registration_email` (`store_settings.mengantar_email`, ADR 0023 SOM-7a), `0128_payment_transfer_destination` (`payments.transfer_destination` snapshot + `store_payment_methods` `transfer` backfill, ADR 0023 SOM-1a) and `0127_mengantar_production_partner_origin` (**deployed 2026-12-01 (`2028dcdc`)**; production Partner origin `https://app.mengantar.com` live-probed and saved 2026-12-01) after `0126_fk_lookup_indexes` (70 FK lookup indexes, #481, **deployed 2026-11-15 (`fc843b29`)**: production 127 migrations, 0 unindexed FKs) — `0125` is AFFILIATE-P2 (ADR 0022), **deployed 2026-11-14 (`7125fb14`)**; production was at 125 / `0124_store_complaint_resolution` until then (`0121`–`0124` BUYER-ACCOUNT-P1 before it), and the existing SQL/application RLS verifiers pass (62/63 store-scoped tables with RLS on a scratch DB migrated to `0125`, 2026-11-14). **Both caveats this sentence used to carry are now closed, on different days and by different work:** the deployed app surfaces do connect as restricted roles (Task 4.12 proved the identity and refuses to serve without it; SEC-18 step 2 moved the owner-mode pools off the bootstrap superuser — measured on production, `pg_stat_activity` shows `tokophi_platform` and `tokophi_app` and **zero** application connections as `tokophi`), and `inventory_levels` now carries a direct policy derived from `product_variants.store_id` (Task 6.2, migration `0100`) rather than depending on the application to read its parent first.
>
> **API/documentation status:** currently documented OpenAPI operations show no confirmed implementation drift, but complete route coverage and reproducible validation are not established. The active traceability checker reports 31 structural findings. Historical audits and release prose are evidence only, never current certification.
>
> **The rule: verify, or state the boundary.** Status changes require the executable acceptance check named in root `TASKS.md`; code inspection alone cannot move a requirement to MET.
> **2026-08-12 — the demo store.** Its slug is now **`batiknusantara`** (renamed from
> `batik-nusantara`, PR #261; storefront `batiknusantara.tokophi.id`, the old host 301s). Older
> measurements below that name the old slug are history, not errors. **Owner decision the same day:
> `batiknusantara` REMAINS the demo store** — the explored "it becomes a real merchant's shop"
> storyline is CANCELLED (no demo-data separation, no production payment cutover for it). The
> platform default theme no longer points at its live rows either way: it lives in the
> platform-owned holder `tema-platform` (`PLATFORM_DEFAULT_THEME_STORE_ID`, PR #262).

| | Meaning |
|---|---|
| 🟢 **REAL** | DB-backed, verified by reading the code **and** running the query |
| 🟡 **SEEDED-BUT-COMPUTED** | The maths is honest; the rows are demo data. Say "demo data", never "fake" |
| 🔴 **FAKE / NOT WIRED** | A number, a screen or a promise with nothing behind it |

---

## 0. Storefront `/checkout` — state as of 2026-07-17 (read before touching it)

**Everything below was driven in a real browser, not typechecked.** `astro check` is green on every bug
in this section — that is why it is stated separately from "it builds".

### 🟢 SHIPPED AND LIVE on `tokophi.com` (verified in the deployed HTML, not from a status field)

- **Pengiriman is ONE focused row** — the named default `spx`/type `1` (SPX Standard). SPX Economy, JNE
  and everyone else sit in "Pilih ekspedisi lain". **No SPX on the route → JNE takes the default slot
  and the box says so.**
- **The cheapest rate is never hidden.** The full list is prefetched in the background once the fast
  quote paints; anything genuinely cheaper than the default is promoted to a **second row** with a
  "Termurah" badge. Two rows max, `all:true` fires once, the disclosure never opens itself.
  · Verified live on **Sukodono/Sidoarjo**: 1 row (SPX Standard Rp7.000) → SPX Economy Rp5.600 promoted
  with no click; "Pilih ekspedisi lain (6)"; 8 services total; 0 console errors.
- **`<form novalidate>` + Indonesian validation messages.** The browser's native bubble follows the
  BROWSER's language, not `lang="id"` — an Indonesian on an English phone was told *"Please fill out
  this field."* Verified live: all messages are ours.
- **The input rules do NOT over-validate** — 40+ cases, all green: 13 real Indonesian names, phone
  prefixes `0838/0881/0895/0851` (normalising to `62…`), university/self-hosted/plus-addressed emails,
  `Blok C2/14` and `RT.001/RW.009` addresses.

- **The focus trap is FIXED and LIVE** (`6f95ac0`, merged in PR #6, deployed 2026-07-17). It was: a
  typo in the **optional** email field (`siti@gmail`) dragged focus back on blur, so the shopper's
  address was typed into the email box (`alamat=""`,
  `email="siti@gmailJl. Melati No. 12 RT 03 RW 05"`) and `Tab` was trapped. `reportValidity()`
  **focuses** the control, by spec — it is now inline `<p data-err>` + `aria-invalid`, and blur never
  touches focus. **Never call `reportValidity()` on blur here again** (AGENTS.md).
- **Jurnal section on the homepage** (`233370b`, live): the 9th section type, above the closing CTA.
  Renders **nothing** until an article is published — verified against a store with zero.

### ✅ DEPLOYED — PR #7 merged (`dfe1631`, 2026-07-18) and verified live

**Blog featured images as a real feature.** This section was written while the PR was a draft; it landed
and `1810d8f` records the production check (15 articles on `batik-nusantara.tokophi.id/blog`,
`/api/uploads/jurnal-*.webp` → 200 `image/webp`, absolute `og:image`, 15 `media` rows, migrations 0058–0061
applied on prod). **Kept for the reasoning, not the status** — the ⚠️ about `tokophi-uploads` mounting on the
`migrate` service is a standing deploy rule, not a PR note. What it fixed:

- The editor's "Gambar unggulan" card was a **dead `<button>`** (no handler) that also lied — *"hingga
  5 MB"* against a 2 MB server cap. `ArticleInput` had no `imageUrl`, so **no merchant could ever give
  an article a picture**; only the seed could.
- Underneath it: `lib/data/articles.ts` never selected `body`, so the editor fabricated
  `${excerpt}\n\n${title}` and **every Simpan deleted the article's real text** (908 chars → ~60 on the
  demo). ⚠️ **This delete is still live until PR #7 lands** — but it is only reachable by a merchant
  who opens an article and saves it, which is why it is here and not above.
- Demo journal reseeded: **16 articles (15 published + 1 draft), 15 images, 228 KB / 15 KB each**, all
  through the upload pipeline and into Files.
- ⚠️ PR #7 also mounts `tokophi-uploads` on the **`migrate`** service. Without it, `seed-journal`
  writes 15 WebPs into an ephemeral container and production gets 15 media rows pointing at 404s —
  while the deploy log says success. **Do not deploy `seed-journal` without that mount.**

### 🟡 KNOWN AND DELIBERATE — not defects, do not "fix" them

- ~~**`KIRIMINAJA_ENV=sandbox` on live → every rate on `tokophi.com` is FICTION.**~~ **No longer true since 2026-09-17: the live env is `production` (Super Admin row), rates and bookings are real.** The sandbox note stays as history: sandbox courier
  coverage is arbitrary: the same key returns `jne:REG23` for a Yogyakarta origin and **no JNE at all**
  for Surabaya. This is why "JNE is enabled in the dashboard but never shows" was reported — the
  platform ∩ store filter is correct (live offers exactly 10 enabled ∩ what the route returns = 8).
  **Owner decision, tracked in `BACKLOG.md` §🔴.** Flipping it makes rates AND bookings real.
- **COD vanishing outside the 6 allow-listed provinces is correct** (verified: Papua shows no COD).
- **Guest checkout with no account is the normal case**, not a defect.

---

## ⚠️ CHANGED 2026-07-30 — read this before trusting anything below about promo, the PDP or `/tema`

Four audits (storefront homepage · PDP + kategori · `/promo` · `/tema`) found ~80 defects. The money
paths and the Store Builder's page-type problem were fixed; the rest are itemised in
[`BACKLOG.md`](./BACKLOG.md) § "Opened 2026-07-30". What changed here:

| Was | Now |
|---|---|
| 🔴 **Every voucher a merchant created was born expired** — the write path anchored `starts_at`/`ends_at` to the seed's `2026-06-30` while the clock moved; re-saving one moved its expiry *backwards* | 🟢 real clock; a blank period writes `ends_at: NULL`; `updateDiscount` keeps the row's own `starts_at` (a fresh anchor per save still walked `ends_at` a day earlier each time and rescheduled future promos); `endsInDays` is `null`-not-`0`, and `nonaktif` is surfaced rather than derived from dates — together these closed a path where pressing Simpan on a dead voucher revived it forever |
| 🔴 **A `terjadwal` flash sale never went live** — the readers demanded `status='aktif'` and nothing ever promoted the row | 🟢 all three readers (both pricing reads **and** the seller list's `isLive`) now use `status <> 'nonaktif'` + the window. **`nonaktif` = OFF; the DATES are the schedule.** The first pass missed `isLive`, which then badged a live sale "Berakhir" — caught by the follow-up audit |
| 🔴 **The voucher usage limit was advisory** — read unlocked outside the txn, incremented with a bare `+1`; concurrent orders all drained the last slot (the comment claimed it was race-safe) | 🟢 re-checked in the UPDATE's own WHERE; the loser rolls the order back with a 409 |
| 🔴 **A flash sale never reached the variant rows** — a flash product with options showed the pre-sale price beside its own "-43%" badge while the order API charged the sale price | 🟢 `Math.min` per variant |
| 🔴 **A sold-out product with no `product_options` kept an enabled buy button** (5 of the demo's 22 active products); a non-existent option combination kept the *previous* variant, so the page said "Beige / L" and the cart said "Hitam / L" | 🟢 availability server-rendered; an impossible combination refuses the sale |
| 🔴 **A `category` template REPLACED the whole page** — no `<h1>`, no breadcrumb, no cover, no sort, no pagination, while the BreadcrumbList JSON-LD kept publishing a trail nobody could see | 🟢 `CategoryHero` always renders; the template is the page's **body** |
| 🔴 **The builder offered the same 11 sections to all three page types** — it never received the type | 🟢 `puckConfigFor(type)` narrows the palette (never the renderer) |
| 🔴 **`category` was the one template type never seeded** | 🟡 seeded for the demo. ⚠️ Seeding it also routes **`/produk`** through the template (it renders with `collectionHandle: "semua"`), and `semua` is VIRTUAL — no `collections` row — so `byCollection` returned `[]` and the store's main listing went to zero products. `ProductListingSection` now resolves virtual handles to the whole catalogue; verified 104 card refs before and after seeding |

**New sections** — all three driven in a browser, including the `/produk` + `semua` path and a
non-empty heading (the two the first pass missed and a follow-up audit caught) —
`product-listing` ("Daftar Produk": the real catalogue with server-side sort and
12-per-page pagination, as opposed to Grid Produk's flat capped slice), plus `faq` and `multicolumn`
adapted from Shopify Dawn. All three are 🟢 real — driven in a browser. Both new Dawn sections ship
**empty** and render **nothing** until the merchant adds a row: a trust badge is a promise, and a
seeded "Gratis Ongkir" would make every new store advertise a service it may not offer.
**Dawn's Newsletter was deliberately not ported** — there is no mailer in this repo, so the form
would collect addresses nothing reads.

---

## 1. 🟢 REAL

| Thing | Evidence |
|---|---|
| **Multi-tenant isolation** — ⚠️ *partial, and this row used to overstate it* | 46 tables `relrowsecurity = true`; non-owner role `tokophi_app`; `platform_activity` is the only `store_id` table without a policy, deliberately. No tenant context ⇒ **0 rows**. **But counting RLS'd tables does not prove isolation.** The other 24 tables are the risk: `product_options`, `inventory_levels`, `collection_products`, `collection_conditions`, `order_line_items`, `product_media` carry **no `store_id` and RLS `f`** (verified in `pg_class`, not assumed). **Fixed `e61df25`** for `updateProduct`/`updateCollection`/`deleteCollection`, which deleted-and-rewrote those children keyed on a **client-supplied parent id** — RLS silently no-op'd the parent UPDATE while the child writes went through, so `products:write` was enough to wipe another store's variants and inventory. Each now reads its parent under RLS first and bails. ⚠️ **`e61df25` fixed the instances it found, not the class** — auditing every writer of an un-RLS'd table on 2026-07-20 turned up **four more of the same bug**, all shipped: `media.ts` (`e9656fd`), `deleteDiscount`, `createPurchaseOrder`, `syncChildren` (`30a3c71`). **The rule now lives in AGENTS.md** with the full 11-table list. See §4b |
| **The ledger** | 642 entries live. Balance **derived** (`Σ amount_idr` by status), book **append-only**, 3 partial unique indexes make double-credit a DB impossibility |
| **Sale credited on collection** | `creditSaleForPayment` fires only when a `payments` row reaches `berhasil`, and credits the seller's **entitlement** — `order_financials.goods_proceeds_idr` + the PPN added to the total − the seller's shipping debit (migrations `0102`/`0104`, `ledger-credit.ts`) — never `payments.total`, which since Task 8.25 carries OUR gateway fee on top of the order (corrected 2026-09-17, Task 8.30) |
| **COD booked at the door** | `collectCodOnDelivery` flips the payment at `selesai` **and** sets `financial_status='dibayar'` (cash in hand); `batal`/`retur` **fail** the pending payment, so cash never collected is never booked. **Fixed `5f61034`** — the door was previously unreachable: every order is created `pending`, only the AutoLaris callback flips it, **COD has no callback**, and Perlu Dikirim + the tab counts + bulk shipping all gated on `= 'dibayar'`. **COD — the dominant channel — never entered the shipping queue at all** and showed permanently "Belum Bayar". Readiness is now derived from `payments.method='cod'`, never from `financial_status` |
| **The release rule is read** | `settleOrderLedger` reads `platform_payout.release_on` (default `selesai`). **Fixed `0776e99`** — it was hardcoded, so the super-admin toggle saved a value and changed nothing |
| **Payout request race closed** | `pg_advisory_xact_lock(hashtext(store_id))` inside the txn. (It was `FOR UPDATE` over an aggregate, which Postgres rejects outright — **every withdrawal threw**) |
| **Payout rejection is exact** | the opposing `adjustment` is computed from `Σ ledger_entries WHERE payout_id = ?`, never from `payouts.amount_idr` — so it cannot over- or under-refund |
| **Order lifecycle → inventory** | `batal` **and** `retur` both restore stock. **Fixed `9772246`** — the old guard was `prevStatus !== status`, which stopped only an identical repeat: `batal`→`retur` restored a **second** time, `batal`→`diproses` revived a cancelled order with nothing decremented, and `prevStatus` was read with a plain `SELECT`, so two concurrent changes both restored. Now `FOR UPDATE`, same-status is a no-op, and `batal`/`retur` are **terminal**. ⚠️ The lock is in `setOrderStatus` **only** — `ka-tracking.ts:81` (the poller) still reads the status unlocked, so poller-vs-manual is not serialized |
| **Order lifecycle → ledger** | release only at `selesai`; the claw-back **carries the status of the sale it reverses**, so returning a still-pending sale cannot drive the balance negative. **Fixed `9772246`** — `batal` reversed **nothing**, so a prepaid order cancelled after its payment had credited the sale left **withdrawable money in the book for a refunded order**. `batal` now reverses too, sharing `retur`'s one-reversal-per-order index |
| **COD five-condition gate** | server-side in `/api/public/order`, **before any row is written**. Province resolved from the KiriminAja district id, never from the typed address. Fail-closed 403 |
| **COD is ON, end to end** | Three switches agree: `platform_cod.enabled` (cap **Rp2.000.000**, **6** allow-listed provinces) · `platform_couriers.services[].codAllowed` = **SPX only** (SPX Standard `type=1` + SPX Economy `type=3`; every other courier is `codAllowed=false` **even where KiriminAja reports `cod=true`**) · `store_settings.cod_enabled = true` for batiknusantara (default **false** — the merchant opts in). Seller switch: Pengaturan → Pengiriman → "Bayar di Tempat (COD)", with a green **COD** badge on the two SPX rows in Jasa Kirim. **Driven end-to-end in a real browser** (0 console errors): 10 shipping options, the COD badge on the two SPX ones only; AnterAja → no COD payment option; SPX → "COD (Bayar di Tempat)" appears. The `cod` flag on a rate is the **effective** one (KiriminAja capability × platform per-service allowance × the store's `cod_enabled`), never the raw courier capability. ⚠️ **"End to end" is an overstatement and it cost us three bugs.** The browser run covered **rate display → payment-option picker** and stopped at the Bayar button. Everything downstream was unverified, and all of it was broken: `5f61034` (COD never entered the shipping queue), `521861d` (the order could commit with **no payment row** — the exact row `collectCodOnDelivery` looks for). **A COD path is not verified until a parcel is booked, delivered and the cash collected** |
| **Checkout offers exactly the services the seller picked** | **Fixed `35b88a4`** — `/api/public/ongkir` filtered on `store_settings.couriers` (the COURIER list) while the Jasa Kirim card promises *"Pilih layanan yang ditawarkan ke pembeli saat checkout"* and writes to **`store_shipping_methods`** (per service). So **every service the seller switched OFF was still offered**: 14 rates came back for Batik Nusantara's 11 picks, 4 of them never enabled (Jagopack, Sicepat CARGO, BIGPACK, SAP One Day). Now **(platform-enabled couriers) ∩ (merchant's per-service picks)**, keyed `"<courier>:<service_type>"` → **10**. No rows = the merchant never opened the card → fall back to courier-level, never a checkout with zero shipping options |
| **Money endpoints fail CLOSED** | `/api/public/pay/callback` **and** `/api/cron/billing` both 401 in production when their secret is unset. **The cron was fixed `0776e99`** — it read `if (secret && provided !== secret)`, so no secret meant *no gate*, on a route excluded from auth that bills every store on the platform |
| **Auto-renewal and manual renewal charge the same price** | **Fixed `9dc99bf`** — the billing cron billed the bare `quote().amount` (Rp275.000) for both the gateway amount and the stored invoice, while the interactive path billed `withPpn(q.amount).total` (Rp305.250) — and the Langganan page printed *"termasuk PPN 11%"* over both. **Every automatic renewal under-collected the 11%.** All three invoice-creating paths now agree (`lib/actions/billing.ts:83`, `super-admin/lib/actions.ts:385`, `cron/billing/route.ts:73`). Invariant: `subscription_payments.amount_idr` and every gateway amount are **PPN-inclusive** — never bill or persist `q.amount` raw |
| **An order and its payment row are written together** | **Fixed `521861d`** — both payment inserts ran **after** the order txn committed, so a blip left a committed order (line items written, stock decremented) with **no payment row**: a COD order `collectCodOnDelivery` can never find, or an AutoLaris order whose gateway bill has no row for the callback to match → **the shopper retries and buys the cart twice**. The row is now inserted inside `tx` (COD full; AutoLaris a pending shell enriched after). ⚠️ **Typechecked, not browser-exercised** — the commit itself asks for that before prod. See §4 |
| **Public API fails closed on tenant resolution** | **Fixed `7cc1ecc`** — `/api/public/order` and `/ongkir` resolved the tenant with `body.storeSlug \|\| "batik-nusantara"`, silently attributing a slug-less request to the **demo store**. Both now return "Toko tidak dikenali.". This is #29 (`/api/public/*` runs on the owner connection, outside RLS) **no longer hypothetical** — it is exactly "application code passed the wrong `store_id`", shipped and live. ⚠️ The flip side: a caller that ever omits the slug now gets a **dead checkout** instead of a wrong one — verify every caller sets it |
| **Shipment status follows the courier, and only the courier's contract code moves money** | **Fixed `ee8a458`** — the poller collapsed **any** unmapped status to `"shipped"`, so a delivered parcel reporting an off-map code pinned at `dikirim` **forever → COD never collected, merchant never credited**. Unmapped is now `null` (fill the AWB, change nothing). `outcomeFromTrackingCode` also accepts **text** (KiriminAja may send it) but text can advance no further than `shipped` — never delivered/returned, because a text-inferred `selesai` would collect COD cash and credit the ledger **on a guess**. `createShipment` books at `diproses` (a booking is not a shipment; it used to write `dikirim` with a null AWB, so the buyer saw "Dikirim" with no resi); `cancelShipment` resets to `diproses` instead of leaving a permanent "shipped with no shipment" |
| **Stock writes target one location** | **Fixed `b1f3603`** — the create-path decrement and the `batal`/`retur` restore both did `where variant_id = X`, hitting **every** `inventory_levels` row of the variant; the schema's `unique(variant, location)` is built for many, so the first second warehouse makes every sale subtract N×. Both now resolve one row by `locations.is_default desc, id`. `cancelPurchaseOrder` also refuses to cancel a **`diterima`** PO (it had already added the stock; deleting it stranded that stock with no PO behind it). ⚠️ **Two writers still location-blind** — see §4 |
| **The bulk stock editor cannot clobber a concurrent sale** | **Fixed `bc2ebfd`** — `updateStock` wrote an **absolute** value captured at page load, so any sale or PO receipt between load and save was silently overwritten back up, **resurrecting sold units into oversell**. Now optimistic: client sends `expected`, server locks the default-location row `FOR UPDATE`, skips on mismatch and returns `{updated, skipped}` so the editor warns + refreshes. ⚠️ `expected` is typed **optional** and the guard is `typeof === "number"` — any future caller that omits it silently reverts to last-write-wins |
| **Platform operator roles enforced** | `requirePlatformAdmin(min)` ranks `support` 1 < `admin` 2 < `owner` 3. **Fixed `0776e99`** — the role was carried in the JWT and never read |
| **Impersonation is `owner`-only and audited** | `impersonateStore` writes `platform_activity`. **Fixed `571ed17`** — it previously required only "logged in" and left **no trace at all**. **Fixed again `cb17372`** — `571ed17` hardened the *front door* and the **exchange** was still open: `/impersonate` verified the handed-off token with a bare `jwtVerify`, and the token carried no `aud`, so **any session-shaped JWT signed with `AUTH_SECRET` — e.g. a stolen 7-day merchant cookie — could be redeemed for a fresh session.** Now `aud: tokophi:impersonate`, required by the route. ⚠️ The `aud` literal in `apps/admin/app/impersonate/route.ts` and `IMPERSONATION_AUD` in `apps/super-admin/lib/session.ts` are **two hand-copied strings across apps with no shared import** — nothing makes them drift loudly |
| **Every `jwtVerify` pins `algorithms`** — ❌ **NOT TRUE, do not believe this** | `cb17372`'s message claims it; **two calls were missed** and I checked all 9 by grep: `apps/super-admin/middleware.ts:24` (`jwtVerify(token, secret())`, **no pin — and it is the gate on the highest-privilege surface in the repo**) and `apps/storefront/src/lib/chat.ts:63` (audience set, no pin). Low practical risk with a symmetric key; listed because **the commit message is wrong and the next reader will trust it** |
| **Auth** | scrypt + `timingSafeEqual`; jose HS256; **two separate cookies** (`session` / `platform_session`) — a merchant login can never reach the control plane |
| **RBAC** | `requireCapability` is the first statement of every mutating admin action (18 of 24 files — billing.ts joined 2026-07-15). `settings:write` is owner-only ⇒ **only an owner can withdraw money** |
| **Suspension** | a past-due store goes read-only; `support:write` opts out, so it can still tell us why |
| **Storefront multi-tenancy** | `Host` → store, 15 s memo, unknown slug **404s** (never another merchant's shop), `astro build` is DB-free |
| **Courier roster** | 12 rows in `platform_couriers`, synced live from KiriminAja; vanished couriers are disabled, never deleted. `effective = (merchant ?? all) ∩ platform-enabled` |
| **AWB honesty** | `orders.awb` holds only a waybill the courier actually issued. **Fixed `0b3cdda`** — it used to store *our own order id* and print it on parcels under "No. resi": an unscannable barcode on a real package |
| **Order address snapshot** | `orders.ship_*` (migration 0042), on 685/700 rows. A buyer who moves house no longer moves every past order with them |
| **The order detail is real** | line items, ongkir, payment method, courier, resi and street address. **Fixed `2a5ffc4`** — all six were fabricated from `hash(order.id)`, including a back-solved **"Penyesuaian"** line that made the invented items reconcile to the order's real total. A merchant opened an order to pack it and saw products the customer never bought |
| **Pesanan is a seller centre** | 6 tabs, server-side search/filter/paging, product-led rows. **The five status tabs are a strict partition**: `0 + 24 + 23 + 595 + 43 = 685 = count(*)`, verified tab by tab against SQL |
| **Super-admin runs on real numbers** | `store_stats` is **no longer read anywhere** (`571ed17`). GMV/orders/products come from `orders` and `products` |
| **The merchant float is shown as a LIABILITY** | "Uang Merchant yang Kami Pegang" — not as revenue. It is what we owe |
| **Abandoned checkouts are CAPTURED** | `checkout_sessions` (migrations `0044` + `0045`, RLS on). The storefront writes the row **as the shopper types** — there is no "abandon" event to listen for; abandonment is the **absence of an order**. A sweep flips `aktif` → `ditinggal` after 60 min of silence and stamps `abandoned_at`. 994 rows: 792 `ditinggal` · 198 `pulih` · 4 `aktif`. **Driven end-to-end in a real browser** (type into checkout → close the tab → the row lands with the true basket → ages → appears on `/pelanggan/keranjang` with its WA number) |
| **The abandonment + recovery rates are honest** | 30-day window, `aktif` excluded from **both** sides. `abandonRate = ditinggal/(ditinggal+orders)` = **80,0%**; `recoveryRate = rescued/(rescued+ditinggal)` = **11,2%**, where **`rescued = abandoned_at IS NOT NULL AND recovered_at IS NOT NULL`**. Migration `0045` exists precisely because a straight-through checkout **also** ends `pulih`: the naive `pulih/(pulih+ditinggal)` renders **19,3%** (190 / 982) and tells a shop it rescued every ordinary sale. Both figures re-derived from SQL and reconciled |
| **Ongkir is real AND origin-driven** | every rate is a live KiriminAja API call, and the origin is the seller's **saved pickup address** (`store_settings.sender_kecamatan_id` — itself a KiriminAja district id, the same currency as the shopper's `destinationId`). It used to be a **city name posted by the shopper's browser**: the client defaulted `body.originCity` to `"Yogyakarta"` before calling `resolveArea`. The seller's real warehouse was ignored *and* an untrusted client string decided a price. `body.originCity` is now ignored; no pickup address → fall back to the store's *registered* city and **admit it** (`originFrom: "store-city"`). Proven by moving the origin: Gubeng/Surabaya → Coblong/Bandung repriced SPX Standard Rp17.000 → **Rp17.700** and SPX Economy Rp12.700 → **Rp10.400**, while an injected `originCity:"Jakarta Pusat"` was ignored. **The storefront agrees with the server 8/8** — every price on `/checkout` compared against the API response in the same run. ⚠️ But `KIRIMINAJA_ENV=sandbox`: real responses, **not production tariffs** (see #10) |
| **Recovery links are MINTED, and the restore is driven** | The pair lives in `@tokophi/lib/recovery` (it was storefront-only, which the admin cannot import — that is *why* `signRecoveryToken` had zero callers for the life of the feature). `getAbandonedCarts` mints per cart against the store's canonical host — the **active primary** custom domain, else `<slug>.<base>` — and `cartMessage` puts it in the WA body, **appending when the template has no `{{link}}`** (every store that already exists). Verified 2026-08-03 end to end in a browser: admin login → real `wa.me` body → that exact link → banner, cart and typed fields restored; a foreign-store token, a tampered signature and junk are all refused. Pinned by `packages/lib/src/recovery.test.ts` + `apps/admin/lib/recovery-wired.test.ts` |
| **WA recovery records what it can OBSERVE** | one click opens `wa.me` with the `wa_templates` body filled server-side, and the screen says **"WA dibuka"** — **not "terkirim"**. wa.me cannot tell us whether the message was sent or read, so we do not display it |
| **Tamu vs Terdaftar is a real column, not a defect** | `customers.registered_at IS NULL` = guest (7 terdaftar / 17 tamu). Buying never requires an account — a registration wall in front of an Indonesian checkout is the most reliable way to lose the sale — so the UI styles **Tamu as neutral** and Terdaftar as the extra |
| **The CRM no longer chases carts that never existed** | **Fixed `9206220`** — "keranjang ditinggal" follow-ups (chase *Dress Midi Motif Bunga*, chase *Gamis Syari Polos*) were being shown for baskets that **existed nowhere in the database**: merchants were being sent after ghosts. The seed now derives its 3 cart follow-ups from **real `checkout_sessions` rows**. Orphan cart follow-ups: **0** |
| **Pelanggan counts its customers** | **Fixed `9206220`** — the stat card claimed **"Total Pelanggan 3.128 · +8,2% bulan ini"**. The store has **24**, and nothing anywhere computed a month-over-month change |
| **Analitik / Pelanggan / Pemasaran aggregates** | every figure is a counted row. ⚠️ Read the `orders.channel` caveat below before trusting the ad-channel split |
| **Ad-channel attribution is real — and it is OURS** | `orders.channel` is written at order creation from the shopper's own last ad click (`apps/admin/lib/ad-channel.ts`: `_fbc` / `_gcl_aw` / `ttclid`, most recent wins, 30-day window; `_fbp`/`_ttp` deliberately ignored because they are set on any visit). **Until 2026-07-31 its only writer hard-coded `"organic"`** — so every real store's "Pendapatan dari saluran iklan" read Rp0 forever, including one whose pixel was live, while the demo store showed a split the seed's PRNG had written. Last-click and first-party: it will **not** match Meta Ads Manager, which models view-throughs, cross-device and a different window. Orders placed before that date keep whatever the seed wrote |
| **A session can be revoked** | `getSession()` re-reads `store_users` on every request and returns the CURRENT role, not the token's (`lib/auth.ts`). Removed from the store → `/api/auth/signout` clears the cookie and the next request is a stranger. **Until 2026-07-31 neither was true**: `role` and `storeId` came from a 7-day JWT and nothing looked again, so a demoted owner kept owner powers for the rest of the week and resetting a compromised account's password ended nothing. Exercised in a browser both ways |
| **The payment webhook is reachable** | `payCallbackUrl()` (`@tokophi/lib/pay-callback`) is the ONE builder of the URL handed to AutoLaris, and it carries `?token=`. ⚠️ **Until 2026-07-31 all five call sites built it bare and the endpoint fails closed, so in production every genuine callback was a 401** — no payment ever confirmed, no ledger row, and platform invoices (same callback) never advanced `current_period_end`. Invisible locally: with no secret set, dev accepts an unauthenticated callback. Measured against a production-mode server: bare 401 / with token 200 / wrong token 401 |
| **Public API rate limits** | ongkir 60/min · order 10/min · pay 20/min · callback 60/min · track 30/min (all per IP) |
| **Self-serve signup** | `/daftar` → one-transaction `provision.ts` |
| **SEO hygiene** | both panels `noindex, nofollow` in 3 layers; `/api/uploads/*` carved out so merchant product photos stay in Google Images; landing + storefronts indexable; `www` 301s to the apex |
| **Keuangan counts COLLECTED money only** (Task 8.28, 2026-09-17) | `apps/admin/lib/data/finance.ts` filters `financial_status = 'dibayar'` on Omzet / ongkir masuk / order count / channel mix / daily earnings — an unpaid VA is Rp0 until the callback lands, COD counts at `selesai`. The dashboard "Penjualan" tile deliberately keeps `total − tax` over live orders and its caption says so ("termasuk ongkir & biaya COD, sebelum pembayaran"). Pinned by `finance-collected.test.ts` against real Postgres under `tokophi_app` |
| **COD fee floor Rp2.500** (Task 8.29, 2026-09-17) | `order-finance.ts` `max(COD_FEE_MIN_IDR, round(base × COD_FEE_RATE))`; `checkout.astro` imports the same constants. ⚠️ Still no COD remittance fact (`cod_settled_at`) — the seller is credited at `selesai`, the courier settles later; see `FINANCE.md` §4 |

---

## 2. 🟡 SEEDED-BUT-COMPUTED

Honest arithmetic over demo rows. These are **not** lies — but do not quote them at anyone.

| Thing | The maths | The rows |
|---|---|---|
| **Conversion funnel + device split** | real `GROUP BY` over `analytics_events`, day-bucketed so the range switcher actually changes them, reconciling with the Pengunjung KPI **by construction** — `getDailyStats().visitors` counts the same `visit` rows the same way | **47.804 rows, still overwhelmingly seeded.** The real writer exists and works (`apps/storefront/src/pages/api/track.ts`). A store it has never written for renders **"—"**, never a number |
| **Dashboard / Analitik series** 🟢 **now REAL (2026-08-03)** — moved out of §3 | derived from `orders` at read time: dense `generate_series` × `sum(total_idr - tax_idr)` for non-cancelled orders, bucketed on the merchant's **WIB** day, `visitors` counted from `analytics_events`. **`analytics_daily` is RETIRED** — its only writer in the repo was the seed, so six of seven stores had ZERO rows (an empty dashboard over real orders: kopi-senja read "Belum ada penjualan pada periode ini" holding 3 orders / Rp450rb) and the seventh froze on the seed's last day — "Penjualan hari ini Rp0 · −100,0%" above four orders placed that morning. Table kept, unread, unwritten | the rows now ARE `orders` (901 on the dev DB) |
| **Ledger balances** | derived correctly, entry by entry | backfilled by migration `0041` from seeded payments: 595 `sale/available` (Rp209.374.000) + 47 `sale/pending` (Rp18.436.000), **and zero payouts** |
| **Store catalogue** | — | 7 stores · 14 products · 700 orders · 685 payments · 24 customers · 1.767 line items. Anchored `TODAY = 2026-06-30` |
| **Keranjang Ditinggal (`/pelanggan/keranjang`)** | every figure is a `count`/`sum` over `checkout_sessions` + `orders`; tabs count with **true SQL totals**, not the loaded slice; the ranking is `has-phone first, then subtotal / (1 + minutesAgo/1440)` — a big cart from three weeks ago is not a better call than a fresh one | **994 seeded sessions** (792 `ditinggal`). The real writer exists and works (`apps/storefront/src/pages/api/checkout-session.ts`) and was proven end-to-end in a browser |
| **Super-admin health verdicts** | `100 − fails×40 − warns×15` | hardcoded thresholds |

---

## 3. 🔴 FAKE / NOT WIRED

### 3.1 Money & policy

| # | Item | Detail |
|---|---|---|
| 1 | **`platform_cod.fee_pct`** | **2 grep hits in the entire repo**: the schema definition and the seed. **There is no COD fee.** It is the obvious lever for widening COD beyond one courier, and it is not built |
| 2 | **`platform_payout.auto_approve`** | read into the type, never written, never displayed |
| 3 | **`max_amount_idr` / `allowed_provinces` have no super-admin UI** | they **are enforced** (from the seed), but there is no screen to edit them — while the `/pengaturan` copy claims "limit & area diatur di sini" |
| 4 | ~~`packages/lib/src/payment-fees.ts` has ZERO importers~~ **STALE — corrected 2026-09-17 (Task 8.30):** the schedule is **enforced** in `/api/public/order` (since 2026-08-24) and, since Task 8.25, the platform **bills** that fee itself via `alCreateOrder`; the seller re-bill (`createOrderPayment`) reads the same schedule | what is still true: the merchant-facing **fee-bearer feature does not exist** — the BUYER pays the fee per the platform schedule; `store_settings.payment_fee_bearer` is a dead column and the tab that wrote it was removed |
| 5 | ✅ **`lib/actions/billing.ts` gated** (2026-07-15) | `createSubscriptionPayment` / `cancelSubscriptionInvoice` now call `requireCapability("settings:write", {allowSuspended:true})` as their first statement (was `getSession()` alone). `allowSuspended` so a suspended store can still pay its way back in |

### 3.2 Shipping & orders

| # | Item | Detail |
|---|---|---|
| 6 | **`orders.courier` is NULL on 699/700 rows** | a regular checkout books no shipment, so the per-courier COD return-rate card — **the number the whole COD policy is betting on** — collapses into a single "Tidak diketahui" bucket |
| 7 | **`orders.awb` is NULL on 700/700** | correct behaviour now (only a real waybill lands there), but no demo data exercises the AWB path |
| 8 | 🔴 **The SPX free-return claim is UNVERIFIED** | it is a *Shopee Seller Center* benefit; we reach SPX through *KiriminAja*, a different contract, whose API has **no return field at all**. **The entire SPX-only COD policy rests on it** |
| 9 | **The courier roster comes from ONE reference route** | KiriminAja has no list-couriers endpoint, so `kaServices()` prices origin `2099` → dest `356` and harvests the services out of the response. **The roster is only as complete as that one lane** |
| 10 | **The env is a Super Admin decision now (0111); the code default is still `sandbox`** | with no row and no env var a deploy silently talks to the sandbox and books no real parcels — production has the row (`production`, since 2026-09-17). The sandbox also never issues a courier AWB — tracking answers `MOCK-<ref>`, which `realWaybill` refuses (2026-09-14) — so `awbPending` is the normal outcome in dev |
| 11 | ✅ **`platform_couriers.services` legacy plain strings — FIXED** | the seed wrote `["Reguler","Same Day"]` where `getCodPolicy` expects `{type,name,group,cod,codAllowed}` objects; it skips non-objects, so a fresh DB had **zero** COD-allowed services and COD could not be exercised at all. The seed now writes objects with `codAllowed = cod && courier === "spx"` → 2 COD-allowed services. `540af0a` added the rest: `store_settings.cod_enabled = true` + **11** `store_shipping_methods` rows, so a fresh clone can exercise COD end-to-end with no API key and no clicking. Verified on a forced re-seed. |
| 12 | **Parcel weight is hardcoded** | `qty × 500 g` |
| 13 | **The label "Cetak" button is a toast stub** | there is no PDF |

### 3.3 Super-admin

| # | Item | Detail |
|---|---|---|
| 14 | ✅ **`invitePlatformAdmin` escalation CLOSED** (2026-07-15) | now `owner`-gated, `role` whitelisted to support/admin/owner, and audit-logged via `logPlatform` — an `admin` can no longer mint an `owner`. Residual: still seeds a fixed `DEV_PASSWORD` until a mailer exists (row 19) |
| 15 | **`setStoreUserRole` + `resetStoreUserPassword`** | both only `admin`-gated, and together they reproduce the end state of `resetOwnerPassword`, which is `owner`-gated |
| 16 | **The `support` role is unreachable** | **zero** actions accept it — including the ticket actions its own doc comment says the role exists for |
| 17 | **Role checks are action-only** | middleware and page guards check for *a* session, not a role. A lower-privileged operator sees every screen; the buttons throw on click |
| 18 | ✅ **Audit gaps CLOSED** (2026-07-15) | `setInvoiceStatus` (money), `invitePlatformAdmin`, `setStoreUserRole`, `saveGateways`, `saveCodAllowed` (COD risk policy) and `createStore` now all write to `platform_activity` (`logStore`/`logPlatform`). No silent privileged mutation remains in the store-lifecycle/billing/settings actions |
| 19 | **`invitePlatformAdmin` hashes a fixed password** | `tokophi123` |
| 20 | ✅ **Login rate limit** (2026-07-16) — both panels cap attempts per IP before the scrypt check (admin 15/min, super-admin 10/min; in-process, Cloudflare-edge move still tracked). `AUTH_SECRET` insecure fallback ✅ **fixed 2026-07-16** — `@tokophi/lib/secret` fails closed in production | |
| 21 | **`sendPaymentReminder` sends nothing** | |
| 22 | **`createStore` still writes a `store_stats` row** | into the table nothing reads any more |

### 3.4 Storefront

| # | Item | Detail |
|---|---|---|
| 23 | ✅ **`/blog` reads the DB** (2026-07-14) | `src/data/content.ts` `getArticles`/`getArticle` (per-tenant, `status='terbit'` hard-filter → drafts 404). Medium-shaped `/blog/[handle]` + `/halaman/[handle]` exist. The hardcoded 4-article array is gone; the merchant's Blog editor now reaches a shopper |
| 24 | **`/akun` is a dead demo form** | "sistem akun aktif setelah backend terhubung" |
| 25 | ✅ **Per-store WhatsApp + tagline** (2026-07-15) | migration `0049` added `stores.whatsapp`/`tagline` (nullable, **no** platform dummy — `DEFAULT_WHATSAPP` removed). NULL → **no button** (honest). Merchant sets it in admin → Pengaturan → Profil (`StoreProfileCard`, normalises `08…`→`62…`) |
| 26 | ✅ **Custom domain built** (2026-07-15) | migration `0050` `store_domains` + RLS; `slugFromCustomDomain()` resolves an `active` host; `primaryHost`/`primaryOrigin()` drive canonical/og/sitemap; admin UI `DomainCard` (add + TXT-verify real; `active` needs a TLS cert via Cloudflare-for-SaaS = not built, UI says so). Merged + deployed |
| 27 | **`SECTION_DEFAULTS` ships fake testimonials** and a "Gratis Ongkir" marquee onto live storefronts | `page_templates` has **0 rows**, so every store falls back to them |
| 28 | ✅ **`astro.config.mjs` `site:` REMOVED** (verified 2026-08-12) | the file now deliberately has **no `site:`** — its own comment says why: one deploy serves every merchant (ADR 0009), so a hardcoded origin would be a lie for all but one store. (This row used to report `site: "https://batiknusantara.id"` — one demo brand baked into a multi-tenant app) |

### 3.5 Public API

| # | Item | Detail |
|---|---|---|
| 29 | 🔴 **`/api/public/*` runs on the owner connection, outside RLS** | **the single largest RLS hole, and it is on the most security-sensitive path.** Tenant correctness at checkout rests on application code passing an explicit `store_id`, not on the database |
| 30 | ✅ **`POST /api/public/pay` DELETED** (2026-07-16) | unauthenticated route that took `amount` from the body to create a real VA/QRIS bill, called by nothing (payment is created server-side inside `/api/public/order`). Route + dangling `PUBLIC_PAY_API` removed; `/api/public/pay/callback` untouched |
| 31 | **`/api/track` guards are per-process in-memory** | they do not hold across replicas. No proof-of-work, no signature, no session check — a distributed script with a browser UA can still inflate the funnel |
| 32 | **Every rate limit is in-process** | none survives a restart. The production answer is the Cloudflare edge |
| 33 | **`ADMIN_BASE` is derived from `PUBLIC_ONGKIR_API`'s origin** | a load-bearing coupling with no test: change the ongkir URL and every product image silently moves |

### 3.6 Data quality & process

| # | Item | Detail |
|---|---|---|
| 34 | **There is no ad-PLATFORM API integration** (spend, impressions, ROAS) | `ad_channels` / `ad_metrics` exist; the only OAuth in the repo is Google *Sign-In*. Those four columns are still empty on purpose — they live inside the ad accounts and TokoΦ does not pull them. ⚠️ This row used to say `/pemasaran` "correctly says Belum terhubung", which stopped being true: the tenant-owned pixel + Conversions API path (ADR 0012) is live, so the screen now reads the real `store_tracking_channels` and says **Pixel aktif** / **Pelacakan lengkap** / **Hanya sisi server** / Belum terhubung. What is missing is the ad-account API, not the tracking |
| 35 | **`orders.province` is buyer-typed** (and NULL on 15/700) | never gate money on it — and we do not |
| 36 | **The seed has no `retur` orders and no `cod` payments** | so the **two most expensive code paths in the product have no demo data** and cannot be exercised by clicking around |
| 37 | **`payouts` is 0 rows** | the payout and adjustment paths likewise have no demo data |
| 38 | **`apps/admin/lib/mock/store.ts` still exists**, with 6 `mulberry32` generators | imported by ~10 client components — almost entirely for its **TypeScript types**. ✅ **2026-08-03 the last three VALUE imports are gone**: `TODAY` (the Produk "Ditambahkan" filter — a 41-day "7 hari terakhir" that widened daily), `hourlyFor` (the intraday chart, a real total splattered over a hard-coded weight curve) and `BLOG_CATEGORIES` (the `/blog` tabs, their badges and the editor's picker — the seed's demo pair, so every OTHER store saw names it does not have and badges reading 0). What is left is types plus `PRODUCTS`. A loaded gun on the shelf: one careless import from putting invented data back on a screen |
| 39 | 🟡 **16 test files, 163 tests — but a plain `npm test` runs 141** (this row said "one test file" until 2026-07-20 and "six / 72" until 2026-07-31; it was already false both times) | Measured, not counted by hand: `npx vitest run` → **141 passed, 22 skipped**. The 22 skipped are `ledger-credit.test.ts` — **the money tests** — which need `TEST_DATABASE_URL` pointing at a throwaway DB (never the shared one) and **skip rather than fail without it**. That is a deliberate, well-documented choice so `vitest run` stays green on a machine with no test DB. ⚠️ **The consequence is the house pattern from AGENTS.md**: the suite guarding the ledger is the one least likely to ever run, and the run says "green" either way. Nothing in CI runs it — **there is no CI**. Run it explicitly: `TEST_DATABASE_URL=…/tokophi_test npx vitest run apps/admin/lib/ledger-credit.test.ts`. **Still untested at all: shipping/tracking state, public-API tenant resolution, inventory concurrency** |
| 40 | **`stores.plan` / `plans` / `plan_key` are legacy** | the product has **one** plan; the enum still defaults to `'pemula'` |
| 45 | 🔴 **Production went down hard on 2026-07-18 — and the watchdog could not see it** | The VPS disk hit **100%** (Coolify retains every per-deploy image: **204 images / ~129 GB**), Postgres **crash-looped** on its end-of-recovery checkpoint (`No space left on device` → PANIC), and the SSR storefront **503'd for ~2h while the container reported `Up (unhealthy)`**. Freed ~130 GB, Postgres recovered on its own, no data loss. Prevention shipped (`e84449e`): `ops/tokophi-docker-cleanup.sh` + a daily 03:30 UTC cron, DEPLOY.md "L1b". **The gap the incident actually exposed is NOT fixed:** L1 restarts a *dead* container and does nothing for an `Up (unhealthy)` one, and nothing watches **disk %** — the broom is installed, the witness is not. Cap Coolify's image retention at the source |

### 3.7 Abandoned-cart capture — what is NOT there yet (`d7fc92f`, `9206220`)

The capture itself is 🟢 (§1). These are its known gaps, stated rather than left to be discovered.

| # | Item | Detail |
|---|---|---|
| 41 | 🟡 **Merged and deployed** (this row said "production has none of this" until 2026-07-20 — stale) | `9206220` + `d7fc92f` are on `main`. **Not the same as working:** every count in §1/§2 is still local, and production went down hard on 2026-07-18 (#45). Re-verify against prod that rows are actually landing before calling it real |
| 42 | **The ageing sweep is OPPORTUNISTIC** | it piggybacks on storefront traffic (at most once a minute per SSR process, on the store being written). **A store with no visitors never ages its own carts.** Acceptable now; on the VPS this is a cron, or the read layer derives `ditinggal` on the fly |
| 43 | **The capture rate limiter is in-process memory** | 60/min/IP, per SSR process — the same known gap as `/api/track` (#32). Multi-instance needs a Cloudflare rule |
| 44 | **`CHECKOUT_RECOVERY_SECRET` falls back to `AUTH_SECRET`** | which works — but it means **rotating the auth secret silently invalidates every outstanding recovery link**. Set it explicitly in production |

---

## 4. Things I could NOT verify

Stated as unverified rather than guessed.

1. **The SPX free-return claim** (§3.2 #8). Needs KiriminAja, in writing.
2. **Whether AutoLaris and KiriminAja behave in production as in sandbox.** `KIRIMINAJA_ENV` defaults to
   sandbox and the sandbox never issues a courier AWB (only `MOCK-<ref>`, refused since 2026-09-14), so the real booking path has never been observed.
3. **The AutoLaris callback signature spec.** We compare a shared secret; whether that is what AutoLaris
   actually sends in production is not confirmed against their documentation.
4. **Google OAuth against real credentials.** The code path has never been run.
5. **RLS under `tokophi_app` in production.** Proven locally, and once on production data for migration
   0036; not re-proven since.
6. **Whether the production database matches this local one.** Every count here is local.
7. **Chat (migration 0043).** The schema is in the database; the application code was **uncommitted and
   in flight** while this was written. Not exercised.
8. **The COD + AutoLaris money paths after `521861d`.** The payment insert moved inside the order txn and
   the AutoLaris branch now writes a pending shell that a later UPDATE enriches. **Typechecked only** —
   and this repo's own rule is that money paths must be exercised in a browser, not typechecked.
9. **The text branch of `outcomeFromTrackingCode`** (`ee8a458`). The Indonesian/English regexes were written
   because KiriminAja's `status` "has been observed" as text — **no real payload was captured**. Log the raw
   `status` of every pull for a week, then rewrite the map from what actually arrives. Getting it wrong only
   ever strands a parcel (text cannot move money, by design) — which is exactly why nobody will notice.
10. **The optimistic bulk-stock skip path** (`bc2ebfd`). No concurrent sale has ever raced a save. Reproduce
    it deliberately (open the editor, order in another tab, save) before trusting the merchant sees a warning
    rather than a silent no-op.
11. **`ops/tokophi-docker-cleanup.sh` on the box** (`e84449e`). Committed and documented, but installed **by
    hand** to `/usr/local/bin` + `/etc/cron.d`. Nothing in CI reinstalls it, and unlike the watchdog it writes
    **no heartbeat** — a silently-removed cron is indistinguishable from a healthy one.

### 4c. 🔴 The resi (AWB) chain — scanned end-to-end 2026-07-20

**Booking is real and honest.** `request_pickup` works, and `awb: null` is never back-filled with a
booking reference. **Everything after booking is unproven.** `KIRIMINAJA_ENV` defaults to `sandbox` in
both compose files and every `.env.example`, sandbox never issues a courier AWB (its tracking answers `MOCK-<ref>`), and so the entire path from
`kaTrack` onward — the numeric status table beyond 105, the echo guard on a real waybill — **is inference nobody
has ever seen execute successfully.** `awbFilled` has never been observed non-zero.

Two things that must be settled before anyone claims the resi flow works, both in BACKLOG:

1. **We may be tracking with the wrong id.** We register our own `order_id` as `TOKOPHI-<ref>` at
   booking, then track using KiriminAja's `kj_order_id` passed under the key `order_id` — while their
   doc describes that field as `order_id string(max:20)`. Nothing has ever confirmed which one the
   endpoint wants. Cheapest available explanation for the AWB never landing; one real booking settles it.
2. **The vendor's two status scales contradict each other, and it is a money path.** Their webhook doc:
   `200` = picked up, `300` = delivered. Their tracking doc: `200` = Delivered. We map `200` → delivered.
   On the webhook scale that reads a merely-collected parcel as delivered — **collecting COD cash and
   crediting the ledger for goods still in transit.** Reading the docs harder cannot fix this; only a
   captured real payload can.

**There is no webhook** — no callback route, nothing calls their set-callback endpoint. Their
`processed_packages` event is the right mechanism for an async waybill, but the setup docs specify **no
signature, no HMAC, no IP allowlist**, so it may only ever be an *untrusted hint that triggers a verified
pull* — never an authority that moves money on an unsigned body.

Fixed this pass: `8cc7080` (a partial print run stamped un-labelled parcels as printed — they silently
never shipped; AWB-less orders vanished from the only screen that could recover them) and `3eefe02` (a
single non-JSON gateway reply aborted the whole sweep; the poller could starve orders forever; the run
summary went to `/dev/null`; three comments described a webhook, a poll and a rate limiter that do not
exist). Still open: no merchant-facing stuck-parcel flag, no retry/backoff/give-up/ageing, no pacing or
429 handling, and the shopper has no tracking surface at all.

### 4b. Found while reconciling this doc against the audit commits — six FIXED same day, three still open

These were not "could not verify". They were verified broken, in code, on 2026-07-20 at `d48413c` — and
then fixed the same session (`e9656fd`, `cae0deb`, `b37e762`, `d07aa1e`, `30a3c71`). Kept in full because
**how they were found is the reusable part**: `e61df25` patched three call sites it happened to find, and
auditing the *class* instead of the instances turned up four more of the same bug, one of which
(`deleteDiscount`) is a live cross-tenant DELETE that is harmless today only because the table is empty.

✅ **FIXED** — 1, 2, 3, 5, 6 below, plus three more the class-audit found: `deleteDiscount`,
`createPurchaseOrder`, `syncChildren` (`30a3c71`). The rule is now in AGENTS.md with the 11-table list.
✅ **ALSO FIXED, later the same day** — 4 (`ka-tracking`'s unlocked read → `dde9c09`, which also caught
`createShipment` checking terminal against a **pre-network** read) and the `api/public/order`
check-all-locations/decrement-one mismatch (`80fb83b`, plus `receivePurchaseOrder`'s read-then-write).
🔴 **STILL OPEN** — 7 (no PO undo path), 8 (ledger back-fill), and routing the two shipping status writes
through `applyOrderStatusChange` so there is one status writer rather than a state machine plus two
guarded raw updates. All carried in BACKLOG.

🛡️ **The verifier can now see this class.** `verify-rls` check **5c** (`b7cc5fd`) fails if a table with no
`store_id` and no RLS appears that is on neither the reviewed child-table list (11 today) nor the
platform/global list. It cannot prove an app-layer guard from SQL — nothing can — but it stops the class
growing silently, which is how all seven got in. **Its failure path was exercised, not assumed.**

🧪 **Exercised in a browser, not typechecked** (2026-07-20): production build, real Chromium, `en-US`
locale, admin on an isolated port. Login + Pesanan + Pembelian + Diskon + Kategori + Produk detail all
render with **0 console errors**; the Media card loads its 5 images, so the `media.ts` guard did not break
reads. The cross-tenant half was proved where it actually lives — under RLS in SQL: **96 own variants
visible, a foreign store's variant 0**. The shared demo DB was left byte-identical (row counts re-checked
against the baseline).

1. ✅ **FIXED `e9656fd` — `lib/actions/media.ts` had the un-RLS'd child-table hole `e61df25` closed elsewhere.**
   `product_media` has **no `store_id`** and **`relrowsecurity = f`** (checked in `pg_class`, not assumed).
   `uploadProductImage` INSERTs keyed on a client `productId`; `deleteProductImage` matches
   `(mediaId, productId)` against `product_media` **alone — it never joins `products`**. So a merchant with
   `media:write` can delete another store's product image. `e61df25` fixed three actions by hand and
   `media.ts` was not among them. **Apply the same guard: read the parent under RLS first, bail if absent.**
2. ✅ **DONE `30a3c71` — the writers of un-RLS'd tables are now enumerated, and the audit found three MORE live holes** (`deleteDiscount`, `createPurchaseOrder`, `syncChildren`).** `verify-rls` structurally cannot see
   them (it derives coverage *from `store_id` columns* — the same blind spot that hid `stores` until `0058`).
   This needs a written list of child tables + their writers, not three more hand-fixes.
3. ✅ **FIXED `cae0deb` — `apps/super-admin/middleware.ts:24` had `jwtVerify` with no `algorithms` pin**, on the highest-privilege
   gate in the repo. `cb17372` claimed "every `jwtVerify`"; it missed this one and `storefront/lib/chat.ts:63`.
4. **`ka-tracking.ts:81` reads `orders.status` with no `FOR UPDATE`**, so the tracking poller is not
   serialized against a manual status change — `9772246`'s lock is in `setOrderStatus` only.
5. ✅ **HOLE CLOSED `d07aa1e` (the side door remains) — `shipping.ts` wrote `orders.status` with a raw `db.update`, bypassing the state machine.**
   `cancelShipment` (line 645) sets `status:"diproses"` with **no status precondition** — on a `selesai`
   order (COD collected, ledger credited) or a `batal`/`retur` one it walks the status **backward**, straight
   through the terminal guard `9772246` just added. `createShipment` does the same unguarded write.
6. ✅ **FIXED `b37e762` — two inventory writers were location-blind** — `purchases.ts` (`receivePurchaseOrder`) and
   `products.ts` (`setInventory`) both pick a row with `limit(1)` and **no `is_default` ordering**. Same
   latent multi-location landmine `b1f3603` fixed on the other two paths, same one-line fix. Worse: the
   availability checks in `api/public/order/route.ts` still `sum(available)` **across all locations** while
   the decrement now touches one — under multi-location the check passes on the total and drives the default
   row negative.
7. **Cancelling a received PO is now refused and there is no undo path at all.** `b1f3603` correctly stopped
   the silent corruption, but the "undo = a separate stock adjustment" it points at **does not exist in the
   UI**. A merchant who receives a PO by mistake is now stuck with both the phantom stock and the record.
8. **The ledger back-fill nobody has run.** `batal` reverses going forward (`9772246`), but every prepaid
   order **already** cancelled in production still carries a withdrawable `sale` credit for a refunded order.
   Count them and decide. The one-reversal-per-order index makes a back-fill safe to re-run.

---

## 5. If you fix five things, fix these

Ordered by what is currently **lying, leaking, or unmeasurable** — not by effort.

1. **`orders.courier` is NULL on 699/700** (#6). The COD policy is a bet, and this is the instrument
   that would tell us whether we are winning it. We cannot currently measure the thing we optimised for.
2. **The SPX free-return claim** (#8). One email. If it is false, the COD narrowing is pointless and we
   are leaving money on the table for nothing.
3. ✅ **`invitePlatformAdmin` escalation CLOSED** (#14, 2026-07-15). `owner`-gated + role whitelisted +
   logged. (Was: an `admin` could mint an `owner`, unlogged.)
4. ✅ **`billing.ts` gated** (#5, 2026-07-15). Both money actions now call `requireCapability`; a
   `gudang` user can no longer raise or void the subscription invoices.
5. 🟡 **Tests for the ledger, the COD gate and the state machine — WRITTEN, and the ledger half does not
   run by default** (#39). 6 files / 72 tests, and they earned their keep: they caught three of the
   2026-07-18 audit bugs. But `npm test` executes **52 and skips the 20 ledger tests** unless
   `TEST_DATABASE_URL` is set. **Make the money tests run in a way somebody will notice** — a documented
   one-liner in the run docs at minimum, a CI job if one ever exists. The reasoning below is why, and it
   still stands.
6. **Close `media.ts`'s cross-tenant hole and enumerate the rest** (§4b.1–2). `e61df25` fixed three
   actions by hand; `product_media` (no `store_id`, RLS `f`) was missed and is writable by parent id
   from the client. Hand-fixing found bugs is not a strategy — **`verify-rls` cannot see these tables
   at all**, so the list has to be written by a human once.
7. **Browser-exercise the COD + AutoLaris money paths** (§4.8). `521861d` moved the payment
   insert inside the order txn — the single most important money change of the audit — and it has only
   been typechecked. By this document's own rule that is not verified.
8. **Stop `shipping.ts` writing `orders.status` raw** (§4b.5). `cancelShipment` can walk a `selesai`
   order backward to `diproses`, straight through the terminal guard `9772246` just added. A state
   machine with a side door is not a state machine.

Original reasoning for #5, kept because it is the house rule: `select sum(…) for update` — which
   Postgres rejects outright, so **every withdrawal threw** — shipped because `tsc` cannot see inside a
   SQL string. The same family, one week later: a `ReferenceError: queueSave is not defined` inside a
   client `<script>` in `checkout.astro` blocked the **entire rate load** — no rates → no COD → **no
   order at all** — while `astro check`, lint and build were **all green**; only opening the page in a
   browser caught it. **Money and checkout paths must be exercised, not typechecked.**
