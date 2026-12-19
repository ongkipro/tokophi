# AUDIT-BACKLOG-1208 — Reconciled System, Documentation & UI/UX Follow-Up Backlog

**Status:** OPEN BACKLOG — recorded for deferred execution (no application code changed in this pass).  
**Re-verified against:** `main` @ `efa0fa17` (`2026-12-08`, 99 tables · 136 migrations `0000`–`0135`, post-`COD-FIN-1206` `#540`/`#542`, post-`SHIP-CONFIG-1204` `#543`/`#544`, post-`UI-1207` `#546`).

## 0. Already Closed Between 2026-12-05 and 2026-12-07 (Do Not Re-File)

- **Seller post-SOM reconciliation & `"Saldo"` copy (`#540` + `#542` `0135`)**: `reconciliation.ts` & `order-detail.ts` now check `ledger_entries` only when historic rows exist; `topbar.tsx` renders `"Riwayat saldo"` only when non-zero; COD displays as `"3,33% termasuk PPN"` (`codFeeAllIn`) on `/checkout` & `/checkout/sukses`; `Keuangan`/`Penghasilan` show gross omzet + estimated net.
- **Shipping & COD UI consolidation (`SHIP-CONFIG-1204`, `#543` + `#544`)**: Super Admin `/pengiriman` consolidated into 4 tabs (`Kurir & COD` with `savePlatformCod` cap/provinces editor, `Akun toko`, `Perlu tindakan`, `Bagi hasil`); Seller `Pengaturan → Pengiriman` consolidated into 3 numbered steps; `Gratis Ongkir Otomatis` moved to `Diskon`; Panduan `mulai/pengiriman-dan-cod.mdx` & `profil-dan-alamat.mdx` updated.
- **UI-1207 (`#546`)**: `O-05` voucher `starts_at` schedule toggle (`"Mulai dalam N hari"`); `O-13`/`O-14`/`O-15` phone layouts on `Pelanggan`, `Keranjang`, `Follow-up`, `Saldo`, `Navigasi` + `?section=` URL sync in Seller `Pengaturan`; `O-16` Seller `countCustomers()` (cap 1,000), Super Admin `getStores()` uncapped, Seller Affiliate `"Siap dibayar"` SQL totals.

---

## Wave 1 — P0 Storefront Funnel Money & Live Public/Merchant Copy

- [ ] **P0-1 · Fix `/promo/[handle]` & `/lp/[slug]` COD funnel price & `/thanks` breakdown**
  - **Files:** `apps/storefront/src/components/OrderFunnel.astro:376-408`, `apps/storefront/src/pages/thanks.astro:135-156`
  - **Issue:** `#540`/`#542` updated `checkout.astro` & `checkout/sukses.astro`, **but missed `OrderFunnel.astro` & `thanks.astro`**. `orderTotal()` still omits `codFeeAllIn` (`3,33%` incl. PPN, min `Rp2.775`), so the submit button under-quotes every COD funnel order, `codBlockReason()` miscalculates near `COD_MAX`, and `/thanks` omits the `Biaya COD (3,33% termasuk PPN)` row so visible line items fail to add up to `Total COD`.
  - **Done when:** `OrderFunnel.astro` includes `codFeeAllIn(goods() + ship - autoFreeShip(ship))` in `orderTotal()` and `codBlockReason()`, renders the `Biaya COD (3,33% termasuk PPN)` row, `thanks.astro` renders `Biaya COD` so line items sum to `Total COD`, and a unit/browser check proves funnel preview === `/api/public/order` payable.

- [x] **P0-2 · Remove false / retired feature & fee claims on Landing (`tokophi.com`)** *(DONE 2026-12-09 on worktree `feat/landing-overhaul-1209`, uncommitted/unpushed awaiting owner approval — Borderless Gallery v2 7-band zero-overlap redesign, 8 bookable couriers, post-SOM Transfer Bank + BYOK plugin + COD copy & live checkout/storefront captures, zero stale `Saldo`/vendor claims, `check:landing` 0/0/0, 53/53 vitest guard tests PASS, `ui-audit` 0 FAIL across 6 routes, Playwright PASS, independent visual review `claude` Round 3 PASS)*
  - **Files:** `apps/landing/src/pages/fitur.astro:27,39,49,72,83`, `apps/landing/src/components/home/FeatureIndex.astro:8,11`, `apps/landing/src/pages/pembayaran-pengiriman.astro:59,65,71,85,91`, `apps/landing/src/lib/offer.ts:29-33`
  - **Issue:** Still advertises `"Chat di toko"` (`CHAT_ENABLED=false`), `"Stok per lokasi — beberapa gudang atau toko fisik"` (non-existent), `"CRM dan template WhatsApp"` for all stores (gated to `batiknusantara` at `apps/admin/lib/nav.ts:160`), `"tanpa akun kurir terpisah"` (false under per-seller Mengantar accounts), legacy buyer-paid `FEES.qris` / `FEES.va` (`Rp0` TokoΦ fee under `SOM-4`), and frozen `seller-saldo` screenshots.
  - **Done when:** Disabled/unbuilt features are removed or accurately scoped, SOM payment/shipping copy & screenshots reflect Transfer Bank + BYOK AutoLaris plugin + Mengantar account, and `check:landing` + `som-public-copy.test.ts` pass.

- [x] **P0-3 · Rewrite critical pre-SOM articles on Panduan (`panduan.tokophi.com`) + add Plugin guide** *(DONE 2026-12-09 — 53 Panduan pages complete incl. `/tampilan/plugin/`, `/promo/*`, `/afiliasi/*`, `/akun-pembeli/*`, 24 clean zero-PII screenshots, native `<dialog>` lightbox, `npm run check -w @tokophi/docs` & `ui-audit` 0 FAIL, Playwright checks pass, independent visual review `claude` PASS)*
  - **Files:**
    - `apps/docs/src/content/docs/uang/saldo-dan-penarikan.mdx:1-84` + `apps/docs/astro.config.mjs:13`, `HomeHero.astro:14`, `TopicGroups.astro:28-29`, `SearchExtras.astro:9` (still teaches `Keuangan → Saldo Saya` and 5-step `Tarik saldo` form closed in `SOM-6a`).
    - `apps/docs/src/content/docs/pesanan/retur.mdx:43-50` & `pesanan/tab-dan-status.mdx:35-57` (180° backwards: claims *"Pengembalian dana ke pembeli diurus TokoΦ, bukan oleh Seller"* and warns `Proses` is clickable on unpaid orders, which `O-10` already replaced with `Tandai lunas`).
    - `apps/docs/src/content/docs/uang/{biaya-pembeli,penghasilan,index}.mdx`, `referensi/{biaya,status-pesanan,angka-penting,kamus,peran-tim}.md`, `pesanan/{booking-pengiriman,cetak-label,index}.mdx`, `mulai/{pesanan-pertama,amankan-akun,daftar-toko,tampilan-toko,index}.mdx`, `tampilan/{artikel-blog,halaman-statis}.mdx`, `tim/{ganti-toko,ubah-peran-dan-hapus}.mdx`, `faq.md`.
    - **Missing article:** Add guide for **`Toko Online → Plugin`** (AutoLaris BYOK QRIS/VA setup & Kelola CRM).
  - **Done when:** Zero Panduan pages instruct active `Tarik saldo`, platform-handled buyer refunds, or obsolete UI bug workarounds (`artikel-blog` SEO, single-store switcher, `Keluarkan` confirm), `/plugin` is documented, and `npm run build -w @tokophi/docs` passes.

- [ ] **P0-4 · Fix `.env.coolify.example` deployment contract**
  - **File:** `.env.coolify.example:10-34`
  - **Issue:** Omits required `PLATFORM_DATABASE_URL`, warns *not* to wire `admin` to `APP_DATABASE_URL` (opposite of `docker-compose.coolify.yml` `DATABASE_RUNTIME_ROLE: app`), instructs calling `GET /api/cron/billing?secret=…` (rejected with `401`; compose crons send `x-cron-secret` header), and omits `INTEGRATION_TOKEN_KEY`, `MENGANTAR_*`, `STOREFRONT_BASE_DOMAIN`, `AFFILIATE_APP_URL`, `ACCOUNT_*`, `R2_*`.
  - **Done when:** `.env.coolify.example` matches every `${VAR:?}` and env forward in `docker-compose.coolify.yml`.

---

## Wave 2 — P1 Seller, Super Admin, Storefront, Account & Affiliate UI/UX Fixes

- [ ] **P1-1 · Seller (`apps/admin`) dead controls, error masking & RBAC polish**
  - `apps/admin/app/(admin)/diskon/[id]/discount-editor.tsx:151-156, 261-299`: Replace bare `catch` (which tells suspended/unauthorized users *"kode sudah dipakai"*) with `refusalOr(error, ...)`; disable form inputs when `!canWrite`.
  - `apps/admin/app/(admin)/produk/kategori/[id]/collection-editor.tsx:141, 819-846`: Remove dead `"Template tema"` card (mutates state, silently discarded by `buildInput()`).
  - `apps/admin/app/(admin)/pelanggan/pelanggan-client.tsx:283-286, 465-501`: Add WhatsApp/phone (`c.phone`) to customer search filter; remove dead row checkboxes (`selected` state has zero bulk actions).
  - `apps/admin/app/(admin)/pesanan/[id]/order-detail.tsx:1196-1201`: Wire AWB `<Copy>` icon to `navigator.clipboard.writeText` + toast.
  - `apps/admin/app/(admin)/produk/inventori/inventori-client.tsx:467-599`: Disable `−`/`+` buttons and stock `<Input>` when `!canWrite`.
  - `apps/admin/app/(admin)/pemasaran/pemasaran-client.tsx:217, 453-484, 641-646`: Mention `Advertiser` alongside `Pemilik` (`integrations:write`), gate `"Atur pelacakan"` CTA, and keep CAPI status visible when browser Pixel switch is off (`D5`).
  - Add `apps/admin/app/(admin)/not-found.tsx` (keep 404s inside Indonesian Seller chrome) and route-group `loading.tsx` using `@tokophi/ui/skeleton`; pin `timeZone: "Asia/Jakarta"` on `new Intl.DateTimeFormat` in `apps/admin/app/(admin)/tema/tema-client.tsx:81` (and extend `test/client-date-timezone.test.ts` to catch `Intl.DateTimeFormat`).

- [ ] **P1-2 · Super Admin (`apps/super-admin`) confirmation, stale sync state & Update Log**
  - `apps/super-admin/app/(platform)/toko/toko-client.tsx:200-206, 242`: Gate 1-click `"Cabut VIP"` behind `ConfirmDelete` with accurate read-only suspension outcome copy (matching `store-detail.tsx`).
  - `apps/super-admin/app/(platform)/pengaturan/pengaturan-client.tsx:110-112` (`O-21`): Re-seed `channels` state after `Sync` + `router.refresh()` so clicking `Simpan` next does not overwrite newly synced rows.
  - `apps/super-admin/lib/data/dev-logs.ts:28-40`: Backfill `/update-log` beyond `2026-11-25` (covering SOM, `0135`, `SHIP-CONFIG-1204`, `UI-1207`) in Bahasa Indonesia.
  - Gate/annotate `owner`/`admin`-only controls on `support`-floor `/toko` & `/toko/[id]` (`O-18`), and pin `timeZone: "Asia/Jakarta"` in `kode-daftar-client.tsx:21`.

- [ ] **P1-3 · Buyer Account (`apps/account`), Storefront & Affiliate UX**
  - **Before `BUYER-ACCOUNT-ENABLE`:** Render `payments.transfer_destination` (`0128` bank name, number, holder + WhatsApp proof link) on unpaid Transfer Bank orders in `apps/account/src/pages/orders/[number]/index.astro:84-96`.
  - **Storefront:** Clear/fix invalid demo TikTok Pixel ID on `batiknusantara` (`TRACK-DEMO-TIKTOK-ID`); enforce server-side refusal of `price <= 0` items in `/api/public/order`; complete `SF-REDESIGN-C` Phase 6 (`"Pakai susunan baru"` 6-section preset in Seller `Tema`) & Phase 7 (`ui-audit`); once checkout hold lifts, add COD RTS-prevention helpers (ETD, active-WA reminder, `"Kabari Orang Rumah"` WA share) on `/checkout/sukses`.
  - **Affiliate (`apps/affiliate`):** Add `ThemeToggle` (light/dark/system), allow post-join bank account edits, and close `F-A14` (`paid-then-returned` flag) + `F-A17` (PII erasure for rejected/inactive rows).

---

## Wave 3 — P1 Engineering, Contract & OpenAPI Documentation Sync

- [ ] **DOC-1 · Root entrypoints & automated count guard**
  - Refresh root `STATUS.md` (`2026-11-15` → current `0135` / SOM state), `README.md` (`Repo: public`, 7 apps + 4 packages, Seller-Owned Money, 62/63 + `stores` RLS), `ARCHITECTURE.md` (7 apps, 7 crons, dedicated VPS `tokophi-new-ops`, 99 tables · 136 migrations), `RELEASE.md`, `PRD.md` (link `AFFILIATE_SPEC`, `KELOLA_PLUGIN_SPEC`, `PAYMENT_PLUGIN_SPEC`; update ADR 0004 → ADR 0021/0023), `DECISIONS.md` (mark ADR `0023` `accepted`, annotate `0004/0015/0018/0019` & `DEC-005/010/011/012`), `OBSERVABILITY.md`, and root `TASKS.md` (close/supersede KiriminAja tasks `8.15/8.17/8.21` + add `Requirement:` tags to 26 orphan tasks).
  - Extend `packages/db/src/doc-counts.test.ts` to guard table/migration counts in root `ARCHITECTURE.md` / `STATUS.md` (or remove raw counts from pointer files).

- [ ] **DOC-2 · Surgical cleanup of `AGENTS.md` (9 stale blocks)**
  - Fix L50 (`aggregator API key`), L85 (`Toko Online → Plugin` `/plugin`, `kelola` + `autolaris`), L99/104–116/178 (7 apps + 4 packages incl. `db`, `sections`), L217/425 (Mengantar-only), L262 (`tokophi-new-ops`, never retired `45.77.33.112`), L326–335 (6 public routes incl. `pay/callback/[plugin]/[handle]`, `.tokophi.id`), L342–345 (remove claims that `apps/admin/components/ui`, `lib/format.ts`, and mock `lib/data/` exist).

- [ ] **DOC-3 · `specs/docs/`, ADRs, Rules & OpenAPI contracts**
  - Rewrite `specs/docs/PRICING.md` §§2–4 and `specs/docs/FINANCE.md` §§2–3 for `Rp0` TokoΦ prepaid fee, `3,33%` COD fee, and frozen `/saldo`.
  - Update `specs/docs/SCHEMA.md` §§2–7 (remove forbidden `npm run generate` on L576, add ~20 newer tables, fix `store_payment_methods` & `tokophi_platform`/`tokophi_app` roles).
  - Sync `specs/docs/{SYSTEM_MAP,CODE_MAP,SECURITY,SLA-DRP,DEPLOY,REQUIREMENTS,PAYMENT_PLUGIN_SPEC}.md`, `specs/README.md`, `specs/{AFFILIATE_SPEC,PROMO_SPEC,THEME_EDITOR_SPEC}.md`, `specs/decisions/{0004,0015,0018,0019,0020,0023}.md`, `specs/docs/rules/{shipping-cod,public-api,database-rls,super-admin,storefront-perf,testing-guards}.md`, and `specs/openapi/{admin-api,storefront-api}.yaml` (document all 7 crons + `/api/health/env`; mark `/api/public/pay/callback` subscription-only; drop deleted KiriminAja webhook security scheme).
  - Add prominent archive/supersession banners to `specs/PRD.md`, `specs/docs/TOKOPHI_MASTER_ENGINEERING_REPORT.md` (fix 6 broken `AUDIT_*.md` links & remove `wrangler deploy`), `specs/docs/KIRIMINAJA.md`, `specs/docs/SYSTEM_GUIDE.md`, and `specs/docs/GUIDE.md`; prune superseded Sep/Nov blocks in `specs/docs/tasks/OPEN.md`.

---

## Wave 4 — Strategic Product, Ops & Scale Enablers (Owner-Gated Where Noted)

- [ ] **OPS-1 · Workstation local parity**: Run `tokophi-sync-prod` (bringing local `tokophi` DB `133 → 136` so `verify-rls` passes and `pages.seo_*` / `0135` view columns exist) and `npm ci --include=dev` in the main checkout (resolving `@astrojs/react` for `check:account`).
- [ ] **OPS-2 · Production shipping & payment proof**: Merchant outreach for the 9 `awaiting_consent` stores (`tokophi-internal/ops/2026-12-02-mengantar-pending-consent-stores.md`); 1 real SPX + 1 real SPX-COD parcel (`SOM-8` gate); 1 live test-store AutoLaris payment per channel + written AutoLaris §5.3 confirmation (`SOM-4` gate).
- [ ] **OPS-3 · Off-box instant alerting, Vultr billing guard (`R-20`) & slim multi-stage Dockerfiles (`R-23`/`R-24`)**: Cut `1.3–2.7 GB` container images to reduce deploy disk spikes.
- [ ] **PROD-1 · Public guest Order Tracking (`/lacak`) + Transfer Proof upload** on Storefront; Seller manual order creation (`/pesanan/baru`) + Product media library picker & photo reorder; Transactional Email/WhatsApp provider; S3/R2 media storage; UU PDP approval (`PRIVACY-COMPLIANCE.md`) for `BUYER-ACCOUNT-ENABLE`.
