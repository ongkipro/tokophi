# AUDIT-BACKLOG-1208 — Reconciled System, Documentation & UI/UX Follow-Up Backlog

**Status:** PARTIAL — Wave A+B (`P0-4`, `DOC-1..3`, `CODEMAP.md`, repo hygiene) completed 2026-12-18 in `chore/devkit-audit-1218`; `P0-1`, `P1-1..3`, `OPS-1..3`, and `PROD-1` remain queued in root [`TASKS.md`](../../../TASKS.md).  
**Re-verified against:** `origin/main` @ `0744188e` (`2026-12-18`, 100 tables · 138 migrations `0000`–`0137`, post-`#540`–`#574`).

## 0. Already Closed Between 2026-12-05 and 2026-12-13 (Do Not Re-File)

- **Seller post-SOM reconciliation & `"Saldo"` copy (`#540` + `#542` `0135` + `#566`)**: `reconciliation.ts` & `order-detail.ts` check `ledger_entries` only when historic rows exist; `topbar.tsx` calls `getBalance()` and renders `"Riwayat saldo"` only when non-zero; COD displays as `"3,33% termasuk PPN"` (`codFeeAllIn`) on `/checkout` & `/checkout/sukses`; `Keuangan`/`Penghasilan` show gross omzet + estimated net; `Analitik` captions clarify line items are pre-voucher.
- **Shipping & COD UI consolidation (`SHIP-CONFIG-1204`, `#543` + `#544`)**: Super Admin `/pengiriman` consolidated into 4 tabs; Seller `Pengaturan → Pengiriman` consolidated into 3 steps; `Gratis Ongkir Otomatis` moved to `Diskon`; KiriminAja-era COD code removed.
- **UI-1207 (`#546`) & VOLUM-UI-1208 (`#556` + `#559`)**: voucher schedule toggle, phone layouts, `?section=` URL sync, `countCustomers()`/`getStores()`/`"Siap dibayar"` fixes, unified `design/admin-contract.json` sizing + AST guards, product title 70 / short description 180 limits + one-line titles (`#563`).
- **Landing & Panduan post-SOM overhauls (`P0-2` `#561`, `P0-3` `#557`)**: `tokophi.com` Borderless Gallery v2 redesign (removed unbuilt/disabled features & pre-SOM claims); `panduan.tokophi.com` 53-page post-SOM rewrite incl. `/tampilan/plugin/`, `/promo/*`, `/afiliasi/*`, `/akun-pembeli/*`, 24 clean screenshots, `<dialog>` lightbox.
- **Slim images, Update Log, skeletons, demo pixel & Mengantar Partner API 2.2 (`#550/#551`, `#553`, `#568`, `#570`, `#572`)**: multi-stage slim Dockerfiles across all 7 apps + `db-jobs`; Super Admin `/update-log` backfilled through `v1.18.0`; Seller + Super Admin `(admin)`/`(platform)` `loading.tsx` route skeletons; demo TikTok dummy pixel disabled; Mengantar partner webhook (`0137`) + hardened `SYSTEM_MAP.md` refresh.

---

## Wave 1 — P0 Storefront Funnel Money & Deployment Env Contract

- [ ] **P0-1 · Fix `/promo/[handle]` & `/lp/[slug]` COD funnel price & `/thanks` breakdown** *(queued in root `TASKS.md` Task 9.1)*
  - **Files:** `apps/storefront/src/components/OrderFunnel.astro`, `apps/storefront/src/pages/thanks.astro`
  - **Issue:** `#540`/`#542` updated `checkout.astro` & `checkout/sukses.astro`, **but missed `OrderFunnel.astro` & `thanks.astro`**. `orderTotal()` still omits `codFeeAllIn` (`3,33%` incl. PPN, min `Rp2.775`), so the submit button under-quotes every COD funnel order, `codBlockReason()` miscalculates near `COD_MAX`, and `/thanks` omits the `Biaya COD (3,33% termasuk PPN)` row so visible line items fail to add up to `Total COD`.
  - **Done when:** `OrderFunnel.astro` includes `codFeeAllIn(goods() + ship - autoFreeShip(ship))` in `orderTotal()` and `codBlockReason()`, renders the `Biaya COD (3,33% termasuk PPN)` row, `thanks.astro` renders `Biaya COD` so line items sum to `Total COD`, and a unit/browser check proves funnel preview === `/api/public/order` payable.

- [x] **P0-2 · Remove false / retired feature & fee claims on Landing (`tokophi.com`)** *(DONE 2026-12-09/10 — `PR #561` `09d7a718` live on `tokophi.com`)*
- [x] **P0-3 · Rewrite critical pre-SOM articles on Panduan (`panduan.tokophi.com`) + add Plugin guide** *(DONE 2026-12-08/09 — `PR #557` `95f5ddc0` & `PR #561` `09d7a718` live on `panduan.tokophi.com`)*

- [x] **P0-4 · Fix `.env.coolify.example` deployment contract** *(DONE 2026-12-18 on `chore/devkit-audit-1218`)*
  - **File:** `.env.coolify.example`
  - **Closed:** Updated `.env.coolify.example` to list every `${VAR}` in `docker-compose.coolify.yml` (incl. `PLATFORM_DATABASE_URL`, `APP_DATABASE_URL`, `INTEGRATION_TOKEN_KEY`, `MENGANTAR_*`, `CF_EMAIL_*`, `STOREFRONT_BASE_DOMAIN`, `AFFILIATE_APP_URL`, `ACCOUNT_*`, `GOOGLE_*`, `R2_*`), removed the obsolete warning against wiring `APP_DATABASE_URL`, and fixed cron docs from `?secret=` (`401`) to `x-cron-secret`.

---

## Wave 2 — P1 Seller, Super Admin, Storefront, Account & Affiliate UI/UX Fixes

*(Tracked in root `TASKS.md` Tasks 9.2–9.3.)*

- [ ] **P1-1 · Seller (`apps/admin`) dead controls, error masking & RBAC polish**
  - `apps/admin/app/(admin)/diskon/[id]/discount-editor.tsx`: Replace bare `catch` (which tells suspended/unauthorized users *"kode sudah dipakai"*) with `refusalOr(error, ...)`; disable form inputs when `!canWrite`.
  - `apps/admin/app/(admin)/produk/kategori/[id]/collection-editor.tsx`: Remove dead `"Template tema"` card (mutates state, silently discarded by `buildInput()`).
  - `apps/admin/app/(admin)/pelanggan/pelanggan-client.tsx`: Add WhatsApp/phone (`c.phone`) to customer search filter; remove dead row checkboxes (`selected` state has zero bulk actions).
  - `apps/admin/app/(admin)/pesanan/[id]/order-detail.tsx`: Wire AWB `<Copy>` icon to `navigator.clipboard.writeText` + toast.
  - `apps/admin/app/(admin)/produk/inventori/inventori-client.tsx`: Disable `−`/`+` buttons and stock `<Input>` when `!canWrite`.
  - `apps/admin/app/(admin)/pemasaran/pemasaran-client.tsx`: Mention `Advertiser` alongside `Pemilik` (`integrations:write`), gate `"Atur pelacakan"` CTA, and keep CAPI status visible when browser Pixel switch is off (`D5`).
  - Add `apps/admin/app/(admin)/not-found.tsx` (keep 404s inside Indonesian Seller chrome); pin `timeZone: "Asia/Jakarta"` on `new Intl.DateTimeFormat` in `apps/admin/app/(admin)/tema/tema-client.tsx` (and extend `test/client-date-timezone.test.ts` to catch `Intl.DateTimeFormat`). *(Note: `(admin)/loading.tsx` & `(platform)/loading.tsx` already shipped in PR `#568`.)*

- [ ] **P1-2 · Super Admin (`apps/super-admin`) confirmation, stale sync state & Update Log**
  - `apps/super-admin/app/(platform)/toko/toko-client.tsx`: Gate 1-click `"Cabut VIP"` behind `ConfirmDelete` with accurate read-only suspension outcome copy (matching `store-detail.tsx`).
  - `apps/super-admin/app/(platform)/pengaturan/pengaturan-client.tsx` (`O-21`): Re-seed `channels` state after `Sync` + `router.refresh()` so clicking `Simpan` next does not overwrite newly synced rows.
  - Gate/annotate `owner`/`admin`-only controls on `support`-floor `/toko` & `/toko/[id]` (`O-18`), and pin `timeZone: "Asia/Jakarta"` in `kode-daftar-client.tsx`. *(Note: `/update-log` already backfilled through `v1.18.0` via `#553` & `#570`.)*

- [ ] **P1-3 · Buyer Account (`apps/account`), Storefront & Affiliate UX**
  - **Before `BUYER-ACCOUNT-ENABLE`:** Render `payments.transfer_destination` (`0128` bank name, number, holder + WhatsApp proof link) on unpaid Transfer Bank orders in `apps/account/src/pages/orders/[number]/index.astro`.
  - **Storefront:** Enforce server-side refusal of `price <= 0` items in `/api/public/order`; complete `SF-REDESIGN-C` Phase 6 (`"Pakai susunan baru"` 6-section preset in Seller `Tema`) & Phase 7 (`ui-audit`); once checkout hold lifts, add COD RTS-prevention helpers on `/checkout/sukses`. *(Demo TikTok dummy pixel already disabled in `#568`.)*
  - **Affiliate (`apps/affiliate`):** Add `ThemeToggle` (light/dark/system), allow post-join bank account edits, and close `F-A14` (`paid-then-returned` flag) + `F-A17` (PII erasure for rejected/inactive rows).

---

## Wave 3 — P1 Engineering, Contract & OpenAPI Documentation Sync

*(Executed 2026-12-18 on `chore/devkit-audit-1218`.)*

- [x] **DOC-1 · Root entrypoints, `CODEMAP.md` & hot-file archiving** *(DONE 2026-12-18 on `chore/devkit-audit-1218`)*
  - Added machine-checked root `CODEMAP.md` (`codemap --check` PASS across 127 members / 1,170 eligible files), archived completed/superseded `TASKS.md` entries & pre-SOM `specs/docs/STATUS.md` history into `docs/archive/`, removed stray `pnpm-workspace.yaml` & empty root `drizzle/`, synced `STATUS.md`, `README.md`, `ARCHITECTURE.md`, `RELEASE.md`, `PRD.md`, `DECISIONS.md` (`ADR 0023` accepted), `OBSERVABILITY.md`, and extended `scripts/verify-doc-authority.mjs` (`README.md`, `PRD.md`, `CODEMAP.md`).
- [x] **DOC-2 · Surgical cleanup of `AGENTS.md`** *(DONE 2026-12-18 on `chore/devkit-audit-1218`)*
  - Synced stale lines (`7 surfaces`, 4 packages, `Toko Online → Plugin`, 7 public routes, `ssh tokophi-new-ops`, `@tokophi/ui`/`@tokophi/lib/format`, single queue wording, `CODEMAP.md` workflow) while keeping `< 90k` chars and preserving `doc-counts.test.ts` headline anchor.
- [x] **DOC-3 · Core `specs/` alignment (`specs/README.md`, `specs/PRD.md`, `DEVELOPMENT_READINESS.md`, `CODE_MAP.md`, `SCHEMA.md`, `FINANCE.md`, `PRICING.md`, `TOKOPHI_MASTER_ENGINEERING_REPORT.md`, `KIRIMINAJA.md`, `AUDIT-SUMMARY.md`, `OPEN.md`)** *(DONE 2026-12-18 on `chore/devkit-audit-1218`)*
  - Note: remaining secondary/older specs (`PROMO_SPEC.md`, `THEME_EDITOR_SPEC.md`, `AFFILIATE_SPEC.md`, older `specs/decisions/0004..0020`, `specs/docs/rules/*` not updated in this pass) carry existing annotations and can be refreshed incrementally when their domain code changes.

---

## Wave 4 — Strategic Product, Ops & Scale Enablers (Owner-Gated Where Noted)

- [ ] **OPS-1 · Workstation local parity** *(queued in root `TASKS.md` Task 9.4)*: Run `tokophi-sync-prod` (bringing local `tokophi` DB `137 → 138` for migration `0137`).
- [ ] **OPS-2 · Production shipping & payment proof** *(queued in root `TASKS.md` Task 9.4)*: Store Mengantar Webhook Secret (`0137`) + confirm test delivery; Mengantar sandbox partner credentials (`COD-FIN-1206` D2/D3); merchant outreach for the 9 `awaiting_consent` stores (`tokophi-internal/ops/2026-12-02-mengantar-pending-consent-stores.md`); 1 real SPX + 1 real SPX-COD parcel (`SOM-8` gate); 1 live test-store AutoLaris BYOK proof + `PAY-QRIS-EXPIRY`.
- [~] **OPS-3 · Slim images, external uptime & Vultr billing guard**: Slim multi-stage Dockerfiles **DONE (`#550/#551`)**; off-box HTTP/DB probe **LIVE** via `.github/workflows/uptime.yml` (10-min schedule). Remaining: instant Telegram/SMTP pager + SSH disk/heartbeat alerting (`Task 8.1`) and Vultr balance auto-top-up/alert (`Task 8.2`).
- [ ] **PROD-1 · Strategic product & compliance queue** *(queued in root `TASKS.md` Task 9.5)*: Public guest Order Tracking (`/lacak`) + Transfer Proof upload on Storefront; Seller manual order creation (`/pesanan/baru`) + Product media library picker & photo reorder; Transactional Email/WhatsApp expansion (`SUPPORT-EMAIL-1208` `hello@tokophi.com`); S3/R2 media storage; UU PDP approval (`PRIVACY-COMPLIANCE.md`) for `BUYER-ACCOUNT-ENABLE`.
