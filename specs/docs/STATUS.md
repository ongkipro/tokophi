# TokoΦ — STATUS: what is real, what is seeded, what is still fake

> **2026-12-22 16:45 UTC — Production = `15a8184a`** (#661, COURIER-CARE-1222). Suite 397 files / 3,554 tests; 151 migrations; probe exit 0; disk 50 %. 🟢 Delivery photos and courier tickets are read live from the store's Mengantar account; nothing is stored. 🟡 Tested with mocked HTTP and a stubbed provider in a browser, never against the real Ticket API. 🟢 The order page total now includes the COD fee the buyer pays (169 of 352 orders in the production copy showed a false "tidak cocok").

> **2026-12-22 15:25 UTC — Production = `1f721c76`** (#653–#659). Suite 396 files / 3,522 tests; 151 migrations; probe exit 0; disk 43 %. 🟡 The demo store's orders, affiliates and commissions are SEEDED (`demo:refresh`, 60 days, current money model), except 5 real checkouts. 🟡 The Mengantar changes of #659 were tested against mocked HTTP only.

> **2026-12-22 09:11 UTC — Production = `18ab28f2`** (#649 affiliate reset + #650 MCP-5c, dormant: `/mcp` answers 404). Earlier today: `a0de33f2` (#648) and `2d5cf2d6` (#647). Probe exit 0 after all three; every web container healthy; migrations 145 → 150 (`0145`–`0149`); order and store counts unchanged; a database dump was taken just before. Disk 41 % after three builds. Order email to buyers is OFF for every store. 🟡 No real email delivery has been confirmed yet (owner test: "Kirim contoh ke email saya" and `/lupa-sandi`). Next: MCP-6.
>
> **2026-12-22 — ORDER-EMAIL (G-12), deployed in `a0de33f2`.** Buyers can get order emails from `noreply@tokophi.com`; the seller turns it on per store and it is OFF by default. 🟡 Tested with a stubbed provider: no real email has been delivered by this code. `terkirim` means accepted by the provider, not delivered.
>
> **2026-12-22 05:22 UTC — POLISH-INTEGRATION-1222, deployed in `a0de33f2`.** Suite 375 files / 3306 tests passed. The COD funnel total now includes the COD fee. 🔴→ Segmen no longer shows seeded member counts: a segment with a rule now counts its members live from orders, one without stays a note (G-20). Deploys wait on SSH access and on disk (67% on the last probe, limit 65%).
>
> **2026-12-21 — Production = `f6c8d171`** (PR #638). Probe exit 0 after each of today's three deploys (#635, #636, #638). Before #638 the disk had reached 68 % from build cache (probe FAIL threshold 65 %); `sudo docker builder prune -f --max-used-space 8GB` + `apt-get clean` with the deploy queue empty freed 32.1 GB → 35 % (volumes untouched), 40 % after the #638 build. **SELLER-MCP:** plan + ADR 0024 Accepted (PR #637, docs); MCP-1 seam on `feat/seller-mcp-seam`.
>
> **NEXT VERIFIED ACTION (SELLER-MCP, 2026-12-22):**
> **Blocked on the VPS disk.** After the MCP-5a deploy (#646, finished 2026-12-21 14:49 UTC) the probe FAILs on disk: 67% used, 29 GB free (limit 65%). Everything else passed, and the MCP endpoints are still dormant (`POST /mcp` 404, `/oauth/authorize` 307). What fills the disk has not been measured: the "0 B reclaimed" line seen earlier came from the scheduled cleanup log, not from the owner's prune. SSH from the owner workstation now times out (its dynamic IP changed; the firewall allowlist needs the new address).
> 1. Restore SSH. Have root run `/usr/local/bin/tokophi-docker-cleanup.sh`. Confirm `df -h /` is under 65%. Do not deploy before that.
> 2. `gh pr merge 647 --merge` (MCP-5b, CI green), wait for the Coolify deploy, then probe (exit 0) and confirm `POST /mcp` is 404.
> 3. Rebase `feat/seller-mcp-read-tools-c` onto main and open the MCP-5c PR (review round 1 fixed in `6418f60e`).
> 4. Then MCP-6 (Pengaturan → Asisten AI).
>
> **2026-12-21 12:03 UTC — SELLER-MCP MCP-4 DEPLOYED, DORMANT.**
> - **PR #645** (`3f5400e3`, Coolify `w4h6mvstiizsnta1tnhi82bj`): the `/mcp` endpoint, `resolveMcpPrincipal`, `mcpGate`.
> - Production verified with curl: `/mcp` returns 404 for GET and POST, as do the OAuth/metadata routes; `/oauth/authorize` returns 307 → `/login`; `/login` returns 200.
> - Probe exit 0. **Disk 62%** (FAIL threshold 65%). A build-cache prune is needed before the next deploy, but the `ops` SSH user has no Docker access, so the owner has to run it.
>
> **2026-12-21 10:41 UTC — SELLER-MCP MCP-3a/3b/3c DEPLOYED, ALL DORMANT.**
> - **PR #642** (`8870c125`, Coolify `viupabfytghiiw12q9tweu7q`, 09:33 UTC): OAuth token, DCR and metadata.
> - **PR #643** (`656cd6eb`, Coolify `wwcs0clfltrd8lggakxli8kz`, 10:15 UTC): consent page, sign-in resume, `/oauth/revoke`.
> - **PR #644** (`e8c64508`, Coolify `nvzwjnteplcwavpt13pt9fre`, 10:41 UTC): the CIMD fetcher, SSRF-hardened.
> - Each passed an independent review: #642 and #643 needed two rounds of fixes, #644 one round of fixes then approval.
> - Production verified with curl after each deploy: `/mcp`, `/oauth/{token,register,revoke}` and `/.well-known/oauth-*` return 404, and `/oauth/authorize` returns 307 → `/login` (never exempt).
> - Probe exit 0. Disk went 45% → 50% → 56% across the three builds (FAIL threshold 65%): prune the build cache before the next run of deploys.
>
> **2026-12-21 04:03 UTC — MCP-1 + UI-POLISH-1221 DEPLOYED.**
> - **PR #639**, image `ffc454bb`: the MCP seam (`checkCapability`, `…Rows` halves, `billingForStore`). It passed independent review after two rounds of fixes.
> - **PR #640**, image `a3d2c947`, Coolify `aeqdzzdndzqcr0n1hcvsrdah`: icons on every Seller page header and widget, glyph+word statuses, fewer borders.
> - Both were checked on production: probe exit 0, disk 34%, 144 migrations. Tinted icon tiles and KPI-tile icons were NOT added: `design/admin-contract.json` forbids them, and changing that is an owner decision.

> **2026-12-20 17:05 UTC — FIN-REPORT-1220 DEPLOYED (`f6c8d171`, PR #638, Coolify `rzfmwep4aoovwqdzcahh0lsc`, finished 18:19 UTC; production migrations **144**, `order_line_items.unit_cost_idr` bigint present):** Seller `/keuangan/laporan` (Laporan Transaksi + CSV) reads paid orders only — same set as Keuangan/Penghasilan, test-reconciled; Dashboard chart note now names the unpaid/retur gap. HPP is 🟡 estimated for every order placed before migration `0143_order_line_unit_cost` (current modal price); new orders snapshot the cost. Mengantar deductions remain 🟡 estimates until settlement is read. `npm run test:db` 355 files / 3,093 tests green on ai-testdb.
>
> **2026-12-20 17:05 UTC — SALDO-REMOVAL DEPLOYED (`2fe74db0`, PR #636, Coolify `qin7wv4dezljtzneyrmsnjek`, finished 17:50 UTC):** TokoΦ holds no seller money (owner: "bukan kita yang mengelola saldo namun seller"), so the Saldo concept is gone from the UI. Seller: no Saldo menu, no topbar saldo chip, no "Riwayat saldo platform" on Keuangan; `/saldo` redirects to `/keuangan`. Super Admin: `/pencairan`, the per-store Saldo & Transaksi section, the "Saldo merchant" KPI, the payout/refund queue tiles and both platform-float widgets are deleted, along with every payout/refund action and transition module. Tables `ledger_entries` / `payouts` / `refunds` stay as history (no migration). Suite 348 files / 3,054 tests.
>
> **2026-12-20 16:30 UTC — SUPPORT-CENTER phase 1 DEPLOYED (`55d98cc4`, PR #635, Coolify `rzzwptlh6rifsmms3kukoqon`, finished 17:24 UTC):** Seller Bantuan ↔ Super Admin `/tiket` as one inbox across stores — categories, priority, assignee, unread per side, internal notes the Seller never sees (filtered in code; RLS cannot hide them). Migration `0142_support_center`. Attachments, SLA timers and canned replies are not built.
>
> **2026-12-20 15:40 UTC — DATE-RANGE-PICKER DEPLOYED (`319eada4`, PR #634, Coolify `qxmw7bdjcxsmowcckuwvtxjy`, finished 16:30 UTC; `ops/tokophi-probe.sh` exit 0):** one Ads-Manager-style date filter (`@tokophi/ui/admin/date-range-picker`) on Dashboard, Analitik, Saldo, Penghasilan, Bantuan and the Affiliate export; suite 349 files / 3,071 tests.
> **2026-12-20 09:13 UTC — TRACK-ENGINE T1+T2 DEPLOYED (`fd7a38f2`, PR #632, Coolify `256vb00fqznhhke6yiblrq0f`):** Pemasaran shows one Kesehatan konversi panel (owner + advertiser); Google Ads server delivery through the Data Manager API is live in code but DORMANT until the owner sets `GOOGLE_ADS_DM_CREDENTIALS`. Production migrations 142 (`0141_google_ads_server` applied), probe exit 0, admin log 0 errors, cron tracking-events healthy. `test:db` 348 files / 3,059 tests.
>
> **2026-12-20 07:20 UTC — MKT-AUDIT-1220 DEPLOYED (`9e02327a`, PR #630, Coolify `ytecs31he6mnpx28vmawqiua`):** Google Measurement Protocol now needs a GA4 `G-` id on save and at the queue (an Ads-only `AW-` tag no longer produces false "terkirim" rows); Pemasaran cards re-laid out; privacy page discloses seller GTM. `test:db` 344 files / 3,040 tests.
>
> **2026-12-19 22:52 UTC — Production = `79004e8d`** (PR #622, AUTH-2FA): Seller + Super Admin 2FA — no replay, single-use recovery codes, sealed TOTP secret, Seller Google sign-in asks for the code, owner operators must enrol at the next Super Admin visit. **140 migrations `0000`–`0139`** in repo and production. `INTEGRATION_TOKEN_KEY` now reaches super-admin. Probe exit 0. Independent security review still owed (owner: "nanti").
>
> **2026-12-20 03:32 UTC — Production = `80cc3cca`** (PR #628, MKT-GTM): seller Google Tag Manager on the Google Kelola page, owner-only `integrations:script`, deferred gtm.js on the storefront. Production migrations **141** (`0140_tracking_gtm` applied, column present, 0 stores using it yet). Coolify deployment `chmp52lttg0spob77jfff1yn` finished; probe exit 0.
>
> **2026-12-20 02:40 UTC — Production = `a11b7c15`** (PR #626, MKT-PLATFORM-1220): Pemasaran split per ad platform — `/pemasaran` cards + `/pemasaran/[platform]` Kelola pages. Coolify deployment `4gpatyd9q1totwkdyp9tcshd` finished; probe exit 0 (disk 35%).
>
> **2026-12-20 01:33 UTC — Production = `23c89653`** (PR #624, AUTH-2FA review fixes; deployment `nak1lusxkzom7vfi4hi5xtw7`). All 7 app containers healthy, probe exit 0.
>
> **2026-12-20 00:55 UTC — AUTH-2FA independent review done (deployed in `23c89653`):** sessions now carry the second factor they proved (`mfa`), enrolment ends password-only sessions, plaintext TOTP secrets refused, settings code attempts capped and row-locked, Google signup on a 2FA account without a store refused. `npm run test:db` 340 files, 3,023 tests passed. Migrations unchanged (140, `0000`–`0139`).
>
> **2026-12-19 22:45 UTC — Mengantar docs re-read (SHIP-MENGANTAR-DOCS-SYNC-1220, docs-only, merged after #622):** Partner docs still 2.2.0 (unchanged), Public docs 2.4.0 (Ticket API, `customProducts[].sku`, `productOrders`) — none of it is used by TokoΦ, so no behaviour or contract changed; docs aligned (`SECURITY.md` D16, `FLOWS.md` §5.1). No migration. `npm run test:db` 335 files / 2,971 tests.
>
> **2026-12-20 04:20 UTC — Production = `4cf80276`** (PR #620: UI-BOARD F7 part 2 review pass; front doors on phones re-conceived as direction A "brand band + sheet" on Seller, Affiliate, Akun and Super Admin). `npm run test:db` 335 files, 2,971 tests passed; probe exit 0 after Docker cleanup (disk 23%); all 7 app containers healthy.
>
> **2026-12-19 14:45 UTC — Production = `0b900547`** (PRs #608–#618: UI-BOARD work boards on every panel, Seller notification list with order vs task sounds, favicon fix). Probe exit 0; all 7 app containers healthy.
>
> **2026-12-19 17:20 UTC — UI-BOARD lanes all merged** (P2 #617, P3 #616, P6 #615) plus F7 part 1 (this PR: unowned Seller / Super Admin screens on tone, `Alert` tone variants without border, `ListPagination` without top rule, `/favicon.ico` → `/icon.svg` on app. and rich.). `npm run test:db`: 335 files, 2,970 tests passed. Migrations unchanged (139).
>
> **2026-12-19 15:00 UTC — `origin/main` = `5e3226a9`, NOT deployed (production is still `17a44aff`).** Merged since: UI-BOARD F0 (#608), Seller notification list with order vs task sounds (#609, per-device settings, derived feed, no migration), lanes P5 Affiliate (#610), P1 Seller dashboard + Pesanan Tabel/Grup/Papan with status moves through `setOrderStatus` (#611), P4 Super Admin (#612), library gaps (#613). Lanes P2 Seller catalogue, P3 Seller money and P6 Akun in progress. Migrations unchanged (139, `0000`–`0138`). vitest 2,438 passed.
>
> **2026-12-19 11:52 UTC — Production = `17a44aff`** (PR #607: 50/50 sign-in shells, field hints, one drawn logo). **UI-BOARD F0 (repo, not deployed):** `Card` has no outline by default, table rows have no rule, shells sit on `bg-canvas`, shared board patterns live in `@tokophi/ui/admin/*`; plan `specs/docs/tasks/2026-12-19-ui-board-plan.md`.
>
> **2026-12-19 10:58 UTC — Production = `0f8f572f`** (PRs #603, #604, #605), **139 migrations `0000`–`0138`**. `ORDER-MANUAL`: a Seller can record an order by hand at `/pesanan/baru`. 🟢 real: it is written by `POST /api/public/order` itself through `lib/internal-order.ts` (server price, re-quoted ongkir, stock lock), with `orders.channel = 'other'` and no conversion event. Migration **`0138`** adds `orders.source` (`storefront` | `seller`): production applied it (139 rows in `drizzle.__drizzle_migrations`, all 400 existing orders `storefront`). `npm run test:db`: **327 files / 2,903 passed, 0 skipped**. Not verified: a quote or booking against the real Mengantar sandbox.

> **2026-12-18 — `DEVKIT-AUDIT-1218` doc & hygiene refresh** (`origin/main` `0744188e`, **100 tables · 138 migrations `0000`–`0137`**): historical pre-SOM audit snapshots (July–Nov 2026) moved verbatim to [`docs/archive/STATUS-2026-12-18.md`](../../docs/archive/STATUS-2026-12-18.md). Root `CODEMAP.md` adopted, `ADR 0023` marked accepted, active queue trimmed under 50 KB in root [`TASKS.md`](../../TASKS.md).

> **2026-12-13 14:45 UTC — Production = `760e64a6`** (PR #572): Mengantar partner webhook hardened after a review (streamed 16 KB body cap incl. chunked, secret from the 60 s provider cache — a forged request costs no DB read; KYC read cached 60 s). `SYSTEM_MAP.md` refreshed to the Mengantar-only, frozen-ledger system. 138 migrations. Probe exit 0.

> **2026-12-13 13:20 UTC — Production = `31aced73`** (PR #570), **138 migrations `0000`–`0137`**. Mengantar partner API 2.2: the partner webhook route is live but dormant (404) until an owner stores the Webhook Secret; Super Admin shows seller KYC / email / phone verification. GitHub Actions is working again. Probe exit 0.

> **2026-12-13 10:30 UTC — Production = `e174f1cb`** (PR #568): Seller and Super Admin show a loading skeleton while a page renders. Demo store TikTok pixel (dummy id) disabled — storefront console clean. Local CI (311 files / 2765 tests). Probe exit 0.

> **2026-12-11 10:45 UTC — Production = `e43b10de`** (PR #566): Seller topbar balance comes from `getBalance()` (one ledger query); Analitik product/category cards say they are before the order voucher. Probe exit 0.

> **2026-12-10 09:45 UTC — Production = `a2e2a51c`** (PR #563) + **`09d7a718` (`#561`, `P0-2` Landing Borderless Gallery v2 & Panduan Polish)** + **`95f5ddc0` (`#557`, `P0-3` Panduan Overhaul)**: Seller product titles on one line; storefront galleries and product feeds show every uploaded photo. Demo store `batiknusantara` refreshed (24 products, Gemini-generated photos, 30 days of demo orders). **15 stores that never paid are suspended** (storefront 503, panel read-only, audit logged); `petanihandal` and demo stay open. Probe exit 0.

> **2026-12-08 21:56 UTC — Production = `43199dd0`** (PR #559) & **`7907ebe5`** (`PR #556`, VOLUM-UI-1208): Seller and Super Admin follow `design/admin-contract.json`; product title ≤ 70 / short description ≤ 180 (legacy text preserved unchanged); AST guards active. **`5709abfd`** (`PR #553`) backfilled `/update-log`; **`ef20d8ee`** (`PR #550`/`#551`) shipped slim multi-stage images across all 7 apps + `db-jobs`; **`b26d9c86`** (`PR #548`, `0136`) shipped live affiliate self-service email password reset + notices via Cloudflare Email Sending.

> **2026-12-07 — Production = `9ba3efab` (`#546` UI-1207) & `30337d9b` (`SHIP-CONFIG-1204`) & `6a0aa6e1` (`#540` COD-FIN-1206):** COD displayed as `3,33% termasuk PPN` (`codFeeAllIn`), Hak Seller gross + estimated net (`0135`), frozen SOM-6a ledger shown as `Riwayat`, Super Admin `/pengiriman` 4-tab layout, Seller Pengiriman 3 steps, free shipping on `Diskon`.

> **2026-12-02 20:15 UTC — CHECKPOINT (`15958885`, PR #532):** `0133` dropped retired `shipping_aggregator`; `cfeca9ab` (`#531`) unified `@tokophi/ui` + shadcn across Seller/Super Admin/Affiliate/Account; `0134_page_seo` persisted Halaman SEO; SOM-4 AutoLaris BYOK plugin (`/plugin`, `store_plugins`) & SOM-9 KiriminAja runtime removal (`0132`, `7f310632`) live.

> **Data/security status:** the 151-entry migration journal (repo; 109 tables) is healthy through `0150_user_sessions` (Seller sign-in history and connected devices; `0149_order_emails`: order email outbox; `0148_affiliate_links`: saved affiliate links + daily click counters; `0147_affiliate_commission_utm`: UTM of the credited click, on a branch, not deployed; `0146_affiliate_erasure`: `affiliates.phone` nullable, on a branch, not deployed; `0145_user_password_resets`: Seller password reset links, on a branch, not deployed; `0144_seller_mcp`: Seller MCP OAuth tables: store-scoped `mcp_grants` under `tenant_isolation`, and `mcp_clients` / `mcp_auth_codes` / `mcp_tokens` with RLS on and no policy — production counts 144 until this deploys), after `0143_order_line_unit_cost` (HPP snapshot on order lines), after `0142_support_center` (ticket triage + internal notes; before it `0141_google_ads_server`, Google Ads server-delivery ids on the `google` tracking row) and `0140_tracking_gtm` (seller Google Tag Manager container on the `google` tracking row), after `0139_second_factor` (2FA replay step + recovery codes on `users`, second factor for `platform_admins`), after `0138_orders_source`, `0137_mengantar_partner_webhook` (encrypted Mengantar partner Webhook Secret per env + last verified delivery on `shipping_provider_config`), `0136_affiliate_password_resets`, `0135_entitlement_gross_cod_net`, `0134_page_seo`, `0133_drop_shipping_aggregator`, `0132_default_shipping_mengantar`, `0131_store_cod_couriers`, `0130_mengantar_partner_share`, `0129_mengantar_registration_email`, `0128_payment_transfer_destination`, `0127_mengantar_production_partner_origin`, `0126_fk_lookup_indexes`, and `0125_affiliate_programme`. Deployed app surfaces connect as restricted DB roles (`tokophi_app` for `withTenant()`, `tokophi_platform` for platform/owner-mode pools, zero app connections as bootstrap superuser); `verify-rls` covers store-scoped tables (`platform_activity` intentionally excluded; run `npm run verify-rls -w @tokophi/db` for live verified count).

> **API/documentation status:** `verify:openapi`, `verify:doc-authority`, `verify:source-size`, `verify:traceability`, `gen-page-map --check`, and `verify-migrations` pass on `HEAD` (`2026-12-18`). `codemap --check` covers `CODEMAP.md`. Local dev DB `tokophi` is a 1:1 production copy currently at `137` migrations (`tokophi-sync-prod` brings it to `138`).

| | Meaning |
|---|---|
| 🟢 **REAL** | DB-backed, verified by reading the code and running the query/probe |
| 🟡 **SEEDED-BUT-COMPUTED** | Honest math over demo/seeded rows (`batiknusantara`, flagged `stores.is_demo = true`) |
| 🔴 **FAKE / DORMANT / NOT WIRED** | Intentionally dormant, frozen historical, or gap documented below |

---

## Current Surface & Capability Truth (2026-12-18)

| Surface / Capability | Status | Live Reality |
|---|---|---|
| **Seller (`apps/admin`, `app.tokophi.com`)** | 🟢 **REAL** | Next.js 16, RBAC (`requireCapability`), RLS (`withTenant`/`withCurrentTenant`), `design/admin-contract.json`, products/variants/PO/inventory, orders, Pengiriman (Mengantar Partner), Diskon/Flash Sale/Free Shipping, Pelanggan & WA recovery, Store Builder `/tema` (Puck), Blog/Halaman/Landing HTML, Analitik/Keuangan (`0135` gross/net), Toko Online → Plugin (`kelola`, `autolaris` BYOK), team/2FA/impersonation. |
| **Super Admin (`apps/super-admin`, `rich.tokophi.com`)** | 🟢 **REAL** | Next.js 16, per-request `platform_admins` rank (`support < admin < owner`), `platformRouteGate` + `platformGate`, stores/suspend/comp/billing/invoices (`platform_finance.subscription_ppn_enabled`), Pengiriman 4-tab (`Kurir & COD`, `Akun toko` incl. KYC/email/phone, `Perlu tindakan`, `Bagi hasil`), `/affiliate`, `/log-sistem`, `/update-log` (`v1.18.0`), cron liveness & R2 backup status. |
| **Storefront (`apps/storefront`, `<slug>.tokophi.id`)** | 🟢 **REAL** | Astro 7 SSR resolved from `Host` (custom domains via Cloudflare for SaaS), section renderer (`@tokophi/sections`), guest checkout, live Mengantar `op:"rates"`, COD chain (`cod.ts`), Transfer Bank + BYOK payment plugins, `OrderFunnel` (`/promo/*`, `/lp/*` — ⚠️ missing `codFeeAllIn`, see `P0-1`), deferred pixels + CAPI (`event_id = purchase:{order_number}`). |
| **Landing (`apps/landing`, `tokophi.com`)** | 🟢 **REAL** | Astro 7 static, zero DB, Borderless Gallery v2 (`#561`), post-SOM copy, AI-friendly `robots.txt` + `/harga` & `/pembayaran-pengiriman` FAQ schema. |
| **Panduan (`apps/docs`, `panduan.tokophi.com`)** | 🟢 **REAL** | Astro 7 + Starlight 0.42 (`#557`, `#561`, `PANDUAN-UPDATE-1219`), 54 Indonesian Seller guide pages (`55` built HTML incl. 404), Pagefind search, zero-PII screenshots, mobile WCAG touch polish, build-time route/link/SEO checks. |
| **Affiliate (`apps/affiliate`, `affiliate.tokophi.com`)** | 🟢 **REAL** | Astro 7 SSR (`ADR 0022`), email/password + Cloudflare Email Sending self-service reset (`0136`) & status notices, store apply/invitations, attribution in `/api/public/order`. |
| **Akun TokoΦ (`apps/account`, `account.tokophi.com`)** | 🔴 **DORMANT (503)** | Container healthy and dark (`BUYER-ACCOUNT-ENABLE` deferred until owner provides Google OAuth client, UU PDP approval on `PRIVACY-COMPLIANCE.md`, `buyer_sessions` retention, and `transfer_destination` display `P1-3`). |
| **Shipping & COD (`Mengantar-only`, `SOM-8/9`)** | 🟢 **REAL** *(partner hooks/COD proofs pending)* | KiriminAja runtime removed (`0132`/`0133`); per-store Mengantar accounts (`0116`/`0129`). Open owner items: store production Webhook Secret (`0137`), sandbox partner creds (`D2`/`D3`), 9 `awaiting_consent` stores, live SPX + SPX-COD proof. |
| **Order Money & Ledger (`ADR 0023`, `SOM-1..6a`)** | 🟢 **FROZEN READ-ONLY** | Buyer money settles directly to Seller (Transfer Bank `transfer`, BYOK AutoLaris plugin, Mengantar COD wallet). `ledger_entries`, `payouts`, and `refunds` are frozen historical (`SOM-6a`, zero new credits/debits/payout requests). Platform AutoLaris is subscription invoices only (`SOM-5`). |
| **Demo Data (`batiknusantara`, `toko.tokophi.com`)** | 🟡 **SEEDED** | `stores.is_demo = true` (`0113`), excluded from Super Admin revenue/MRR/float KPIs; refreshed `2026-12-10` with 24 products & 30d demo orders (`seed:recent`). |
| **External Monitoring & Backups** | 🟡 **PARTIAL** | Off-box 10-min HTTP/DB probe live via `.github/workflows/uptime.yml` (`TOKOPHI_PROBE_SKIP_SSH=1`); on-box R2 offsite backups live & restore-proven (`SLA-DRP.md` §3). Remaining gaps: instant Telegram/SMTP pager + off-box SSH disk check (`Task 8.1`) and Vultr billing auto-top-up (`Task 8.2`). |
