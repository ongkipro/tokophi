# TokoΦ — Active Execution Queue

> **This file is the single active execution queue for TokoΦ** (verified by `scripts/verify-doc-authority.mjs`).
> Updated **2026-12-18** against `origin/main` `0744188e` (100 tables · 138 migrations `0000`–`0137`).
> Completed Stages 0–3, all finished (`[x]`) Stage 4–8 tasks, and superseded KiriminAja/Panduan items were moved verbatim to [`docs/archive/TASKS-2026-12-18.md`](docs/archive/TASKS-2026-12-18.md).
> **Standing rule:** Keep this file under 50 KB with active/open items newest-first; archive completed tasks cleanly rather than deleting history.

---

## Stage 9: Active Post-SOM Product, UI/UX, Ops & Hygiene Queue (2026-12-18)

### Task 9.1: Fix `/promo/[handle]` & `/lp/[slug]` COD Fee Preview (`OrderFunnel.astro`) and `/thanks` Breakdown (`P0-1`)
- **Requirement:** `F-S4`
- **Tracing:** `AUDIT-BACKLOG-1208` (`specs/docs/tasks/2026-12-08-system-docs-uiux-backlog.md` Wave 1 `P0-1`)
- **Target Files:** `apps/storefront/src/components/OrderFunnel.astro`, `apps/storefront/src/pages/thanks.astro`, storefront unit/browser checks.
- **Change:** Include `codFeeAllIn` (`3,33%` incl. PPN, min `Rp2.775`) in `OrderFunnel.astro` `orderTotal()` and `codBlockReason()`, render the `Biaya COD (3,33% termasuk PPN)` row on both funnel checkout and `/thanks`, and reconcile against `/api/public/order`.
- **Done when:** Funnel COD preview and `/thanks` line items sum to `/api/public/order` `payable` for both minimum-fee and percentage-fee orders, verified in unit tests and real Chromium (`0` console errors).
- **Status:** `[x]` **DONE 2026-12-22 on `feat/polish-integration-1222`, not deployed.** `order-funnel-total.test.ts` + Chromium with the courier and order API stubbed (missed when `#540`/`#542` updated `checkout.astro` and `checkout/sukses.astro`).

### Task 9.2: Seller & Super Admin UI/UX Polish & Timezone Pinning (`P1-1`, `P1-2`)
- **Requirement:** `NF-3`
- **Related requirement:** `SEC-8`
- **Tracing:** `AUDIT-BACKLOG-1208` Wave 2 (`P1-1`, `P1-2`)
- **Target Files:** `apps/admin/app/(admin)/not-found.tsx` (new), `apps/admin/app/(admin)/diskon/[id]/discount-editor.tsx`, `apps/admin/app/(admin)/produk/kategori/[id]/collection-editor.tsx`, `apps/admin/app/(admin)/pelanggan/pelanggan-client.tsx`, `apps/admin/app/(admin)/pesanan/[id]/order-detail.tsx`, `apps/admin/app/(admin)/produk/inventori/inventori-client.tsx`, `apps/admin/app/(admin)/pemasaran/pemasaran-client.tsx`, `apps/admin/app/(admin)/tema/tema-client.tsx`, `apps/super-admin/app/(platform)/toko/toko-client.tsx`, `apps/super-admin/app/(platform)/pengaturan/pengaturan-client.tsx`, `apps/super-admin/app/(platform)/kode-daftar/kode-daftar-client.tsx`, `test/client-date-timezone.test.ts`.
- **Change:** Fix Seller error masking (`refusalOr`), remove dead `"Template tema"` card and dead customer checkboxes, wire AWB clipboard copy and phone search, gate `!canWrite` inputs and `Advertiser` copy, add Indonesian Seller `not-found.tsx`, wrap `"Cabut VIP"` in `ConfirmDelete`, refresh Super Admin `channels` state after Sync (`O-21`), and pin `timeZone: "Asia/Jakarta"` on `Intl.DateTimeFormat`.
- **Done when:** All listed UI defects are closed, `test/client-date-timezone.test.ts` catches unpinned `Intl.DateTimeFormat`, `npm run lint` + `npm run test:db` + Chromium checks pass cleanly.
- **Status:** `[x]` **DONE 2026-12-22 on `feat/polish-integration-1222`**. "Template tema" and the pemasaran items were already gone.

### Task 9.3: Buyer Account Transfer Details, Storefront Checkout Gates & Affiliate UX (`P1-3`)
- **Requirement:** `F-K11`
- **Tracing:** `AUDIT-BACKLOG-1208` Wave 2 (`P1-3`)
- **Target Files:** `apps/account/src/pages/orders/[number]/index.astro`, `apps/admin/app/api/public/order/route.ts`, `apps/storefront/src/pages/checkout/sukses.astro`, Seller `Tema` preset (`SF-REDESIGN-C` Phase 6–7), `apps/affiliate/src/**`.
- **Change:** Render `payments.transfer_destination` on unpaid Transfer Bank orders in `apps/account` before `BUYER-ACCOUNT-ENABLE`; enforce server-side `price <= 0` item refusal in `/api/public/order`; complete `SF-REDESIGN-C` Phases 6–7; ~~add `ThemeToggle`~~ (done 2026-12-22), bank edit (owner decision: it changes where money goes), `F-A14` flag, and `F-A17` erasure in Affiliate.
- **Done when:** Account unpaid transfer instructions display real snapshot data, `price <= 0` orders fail closed, and Affiliate/Storefront browser + vitest checks pass.
- **Status:** `[~]` **PARTIAL — `apps/account` transfer details (`G-07`) done 2026-12-22 on `feat/polish-integration-1222`; `G-19` Rp0 refusal and `F-A17` affiliate erasure (0146) and `F-A19` affiliate UTM (0147) and `F-A20` affiliate portal redesign (0148) and `G-12` order emails to buyers (0149) and `G-20` segment rules done the same day; the other items are open**.

### Task 9.4: Local DB Sync & Owner-Gated Mengantar / AutoLaris Production Proofs (`OPS-1`, `OPS-2`)
- **Requirement:** `F-S9`
- **Tracing:** `AUDIT-BACKLOG-1208` (`specs/docs/tasks/2026-12-08-system-docs-uiux-backlog.md`), `specs/docs/tasks/2026-12-13-checkpoint.md`
- **Target Files:** local workstation DB (`tokophi-sync-prod`), Super Admin Pengiriman settings (production runtime), `BUILD-LOG.md`.
- **Change:** Run `tokophi-sync-prod` locally (`137 → 138` migrations); store production Mengantar Partner Webhook Secret and confirm test delivery; obtain Mengantar sandbox partner credentials (`D2`/`D3`); complete merchant consent outreach for 9 `awaiting_consent` stores; execute owner-authorized 1 SPX + 1 SPX-COD parcel (`SOM-8`), 1 AutoLaris BYOK test payment (`SOM-4`), and 1 `PAY-QRIS-EXPIRY` probe.
- **Done when:** Local DB parity matches production 138 migrations with `test:release` green, and production proofs are logged in `BUILD-LOG.md`.
- **Status:** `[ ]` **BLOCKED — owner actions & local `tokophi-sync-prod`**.

### Task 9.5: Strategic Product Roadmap (`PROD-1`) — Guest Tracking, Manual Orders, Media Reorder, Email & Buyer Account Launch
- **Requirement:** `F-K11`
- **Related requirement:** `F-C5`
- **Tracing:** `AUDIT-BACKLOG-1208` (`specs/docs/tasks/2026-12-08-system-docs-uiux-backlog.md`) (`BUYER-ACCOUNT-ENABLE`, `SUPPORT-EMAIL-1208`)
- **Target Files:** `apps/storefront/src/pages/lacak.astro` (planned), `apps/admin/app/(admin)/pesanan/baru/` (planned), `apps/admin/lib/actions/media.ts`, `specs/docs/PRIVACY-COMPLIANCE.md`, `.env.coolify.example` / Coolify runtime envs.
- **Change:** Design and deliver guest order tracking (`/lacak`) + transfer proof upload, ~~Seller manual order creation (`/pesanan/baru`)~~ (shipped, `ORDER-MANUAL`), product media reorder/"jadikan utama", `hello@tokophi.com` workspace support address (`SUPPORT-EMAIL-1208`), S3/R2 media storage migration, and owner UU PDP + Google OAuth sign-off for `BUYER-ACCOUNT-ENABLE`.
- **Done when:** Approved sub-items are promoted to dedicated implementation tasks and verified end to end.
- **Status:** `[ ]` **OPEN — owner-gated & roadmap**.

### Task 9.10: Close the Ecosystem Gaps (Seller, Super Admin, Affiliate, Buyer Account)
- **Requirement:** `F-K11`
- **Tracing:** `specs/docs/tasks/2026-12-22-ecosystem-gap-audit.md` (gaps `G-01`…`G-19`, evidence and order)
- **Target Files:** `apps/admin/app/login/`, `apps/admin/lib/actions/`, `packages/db/drizzle/` (Seller reset tokens), `apps/super-admin/app/(platform)/` (buyer accounts), one cross-surface DB test.
- **Change:** The items with no task yet: Seller self-service password reset (`G-04`), buyer-account support tooling in Super Admin (`G-06`), and one test that follows an order across all surfaces (`G-09`). `G-01` stays in Task 9.1; `G-07` and `G-19` stay in Task 9.3.
- **Done when:** `G-04`, `G-06` and `G-09` each meet the "Done when" in the analysis, with tests and browser proof.
- **Status:** `[x]` **DONE 2026-12-22 on `feat/polish-integration-1222`** — `G-04` (0145), `G-06`, `G-09`; not merged or deployed yet, and the independent review of `G-04` is still owed.

### Task 9.6: CI Action SHA Pinning & Watchdog Default UUID Parameterization
- **Requirement:** `NF-14`
- **Related requirement:** `SEC-19`
- **Tracing:** 2026-12-18 Wave B hygiene & CI review follow-up (`specs/docs/tasks/2026-12-08-system-docs-uiux-backlog.md`)
- **Target Files:** `.github/workflows/ci.yml`, `.github/workflows/uptime.yml`, `ops/tokophi-watchdog.sh`, `test/public-repo-hygiene.test.ts`
- **Change:** Pin GitHub Actions (`actions/checkout`, `actions/setup-node`, `actions/cache`) to immutable full commit SHAs; inject `TOKOPHI_APP_UUID` from VPS `/etc/cron.d/tokophi-watchdog` env so the hardcoded fallback UUID can be removed from `ops/tokophi-watchdog.sh` and `FORBIDDEN_UUID_ALLOWED_FILES` in `test/public-repo-hygiene.test.ts`.
- **Done when:** Workflows reference pinned SHAs and pass on GitHub Actions; `ops/tokophi-watchdog.sh` runs on VPS with env-provided UUID and zero UUID literals remain in public `HEAD`.
- **Status:** `[ ]` **OPEN — follow-up after Wave B**.

### Task 9.7: Pembaruan (changelog) + Status pages, and landing legal follow-ups (`PS-0`…`PS-6`, `LEGAL-MAIL-1218`)
- **Requirement:** `NF-3`
- **Tracing:** `specs/docs/tasks/2026-12-18-pembaruan-status-pages.md` (proposal; owner decisions in its §6), `specs/docs/TASKS.md` "Pembaruan & Status".
- **Target Files:** `packages/lib/src/store-slug.ts` (`RESERVED_SLUGS`), `apps/landing/src/pages/pembaruan/`, `.github/workflows/uptime.yml`, a Cloudflare Pages status site, `apps/landing/src/pages/privasi.astro`.
- **Change:** **PS-0 first** — reserve `status`, `logs`, `changelog`, `pembaruan` (only `panduan` is reserved today) after a read-only production check for stores already holding them. Then owner decisions (PS-1), Pembaruan pages + backfill (PS-2/PS-3), off-VPS status data + site (PS-4/PS-5), redirects (PS-6). `LEGAL-MAIL-1218`: `/privasi` predates the transactional mailer (#548) and must mention it.
- **Done when:** each PS item meets the done-when in the proposal's §5; `status.tokophi.com` renders with the VPS unreachable.
- **Status:** `[~]` **IN PROGRESS — `PS-0` DONE 2026-12-18** (`status`/`logs`/`changelog`/`pembaruan` reserved in `RESERVED_SLUGS`; read-only prod query: 0 stores held them). `PS-1` (owner decisions) blocks `PS-2`..`PS-6`; `LEGAL-MAIL-1218` DONE (privasi now names transactional email).

### Task 9.8: Front doors and a Chamjo-guided UI pass over Seller, Super Admin, Affiliate and Akun (`AUTH-UI-1218`)
- **Requirement:** `NF-3`
- **Target Files:** `apps/admin/components/admin/front-door/`, `apps/admin/app/login/`, `apps/admin/app/daftar/`; then `apps/admin`, `apps/super-admin`, `apps/affiliate`, `apps/account` screens against `design/admin-contract.json`.
- **Change:** DONE 2026-12-18: login/daftar side swap + login polish (see BUILD-LOG). OPEN: the wider tidy-up the owner asked for ("merapikan keseluruhan halaman admin dashboard, super admin, affiliate, akun; mungkin menggabungkan Shopee, Tokopedia, Lazada"). Chamjo holds MOBILE BUYER app screens, so it informs account/affiliate/mobile Seller patterns, not desktop tables. The scope (~170 pages, money paths included) needs the owner's phasing before any edit.
- **Done when:** per phase, ui-audit + both-width browser proof + the admin-contract guards green; no money/checkout behaviour changes.
- **Status:** `[~]` **IN PROGRESS — phase 1 (owner chose Akun + Affiliate first) front doors DONE for Seller, Affiliate, Akun (2026-12-18).** Still open in phase 1: the SIGNED-IN affiliate/akun screens (dashboard, komisi, akun, pesanan) — need a throwaway DB with fixtures (`ai-testdb`) to render. Later phases: Seller Dashboard + Pesanan, Super Admin.

### Task 9.9: Mobile UI/UX Polish Across All 9 `apps/landing` Routes
- **Requirement:** `NF-3`
- **Scope ID:** `LANDING-MOBILE-1218`
- **Target Files:** `apps/landing/src/styles/global.css`, `apps/landing/src/components/SiteHeader.astro`, `apps/landing/src/components/SiteFooter.astro`, `apps/landing/src/components/home/Hero.astro`, `apps/landing/src/components/home/OrderStory.astro`, `apps/landing/src/components/home/Compare.astro`, `apps/landing/src/components/home/Closing.astro`, `apps/landing/src/components/Pricing.astro`, `apps/landing/src/components/PageIntro.astro`, `apps/landing/src/components/DetailSection.astro`, `apps/landing/src/pages/index.astro`, `apps/landing/src/pages/fitur.astro`, `apps/landing/src/pages/cara-kerja.astro`, `apps/landing/src/pages/harga.astro`, `apps/landing/src/pages/pembayaran-pengiriman.astro`.
- **Change:** Polished mobile (`360/390/412`) and tablet (`768`) layouts without altering `1440` desktop, copy claims, or `scroll-timeline` longhands: fixed `768px` `--header-h` ruler clip, fitted hero `.hero-terms` above the fold at `360x740` and capped `768px` hero void, cleared all 3 `lcp-entrance` FAILs, fixed `Compare` `.switch` `360px` clipping and removed 7 boxed mobile rows, raised non-inline targets to `>= 44px` and body prose to `>= 16px`, removed mobile menu indices / jump pills / step badge cards / legal borders / `Closing` internal overflow.
- **Done when:** `astro check` (`0` errors), `npm run build -w @tokophi/landing`, `vitest run apps/landing test/som-public-copy.test.ts` (`14/14` pass), 39 Playwright production checks (`0` overflow/errors/small targets/broken images), `ui-audit` (`0` new FAIL; `lcp-entrance` cleared across inner routes), `check-page.mjs` (`0 fail, 0 warn`), and independent visual critique (`PASS`) all succeed; logged in `BUILD-LOG.md` and opened PR without merge/deploy.
- **Status:** `[x]` **DONE** (2026-12-18; PR #582 / branch `fix/landing-mobile-1218`, logged in `BUILD-LOG.md`; stopped at PR before merge/deploy).

---

## Stage 5–8: Remaining Open / Partial / Owner-Blocked Engineering Tasks

### Task 5.19: Resolve COD Return Economics and Reserve Policy
- **Requirement:** `F-S9`
- **Related requirement:** `F-S10`
- **Target Files:** one new numbered decision record under `specs/decisions/`, `apps/super-admin/app/(platform)/pengiriman/`, `packages/db/src/schema.ts`, COD policy tests and canonical product/release docs.
- **Change:** Obtain written Mengantar/SPX return-cost terms (`SOM-8` / `ADR 0023`) and record the owner decision. Keep default `store_settings.cod_couriers` on `['spx']` unless widened by seller opt-in, and do not activate `platform_cod.fee_pct` without an explicit approved money contract.
- **Done when:** The decision record cites written provider terms or records their absence; UI, schema status, policy code, and release claims agree.
- **Status:** `[ ]` **BLOCKED — on written Mengantar/SPX return terms (owner/provider)**. Honest-label UI and dead `platform_cod.fee_pct` schema note are in place; `ADR 0023` and `0131_store_cod_couriers` govern Mengantar COD today.

### Task 5.20: Verify the Real Google OAuth Contract
- **Requirement:** `F-T6`
- **Target Files:** `apps/admin/app/api/auth/google/start/route.ts`, `apps/admin/app/api/auth/google/callback/route.ts`, `apps/account/src/`, auth/session tests, `specs/docs/DEPLOY.md`.
- **Change:** With owner-provided Google OAuth credentials supplied only through the environment, exercise start, state validation, callback, existing-user login, new-user policy, provider denial, replay, and disabled-feature behavior (shared with `BUYER-ACCOUNT-ENABLE`).
- **Done when:** A real test-account browser run completes the accepted login/session flow; invalid state, replay, denial, and disabled configuration fail safely.
- **Status:** `[ ]` **BLOCKED — on owner-provided Google OAuth credentials** (also gates `BUYER-ACCOUNT-ENABLE`).

### Task 6.6: Split the Two Oversized Release-Critical Modules
- **Requirement:** `NF-12`
- **Target Files:** `apps/storefront/src/pages/checkout.astro`, `apps/admin/app/(admin)/produk/[id]/product-editor.tsx`, `scripts/verify-source-size.mjs`.
- **Change:** When functional changes stabilize, extract cohesive state/behavior into stack-native modules while keeping the line-budget guard strict.
- **Done when:** Both entry files sit below accepted maintainability thresholds and all browser/checkout/product contracts stay green.
- **Status:** `[~]` **GUARD DONE 2026-09-09 (`npm run verify:source-size`); split deliberately deferred** (`checkout.astro` 2,916 / ceiling 2,955; `product-editor.tsx` 1,426 / ceiling 1,562).

### Task 8.1: External Uptime Monitoring and Instant Paging
- **Requirement:** `NF-8`
- **Tracing:** 2026-09-07 incident; `specs/docs/tasks/2026-08-06-alerting-gaps.md` ⓕ
- **Target Files:** `OBSERVABILITY.md`, `specs/docs/SLA-DRP.md`, `specs/docs/DEPLOY.md`, `ops/tokophi-probe.sh`.
- **Change:** Add an instant alert channel (Telegram/SMTP) to `ops/tokophi-probe.sh::notify()` plus off-box SSH disk/L1-heartbeat alerting beyond `.github/workflows/uptime.yml` (which skips SSH because of the `/32` firewall).
- **Done when:** Synthetic failure triggers an alert to the owner's chosen channel after ≥ 2 consecutive failures without deploy-swap false positives, and `SLA-DRP.md` records the alert route.
- **Status:** `[~]` **PARTIAL — `.github/workflows/uptime.yml` LIVE every 10 min (`TOKOPHI_PROBE_SKIP_SSH=1`)**; instant Telegram/SMTP pager and off-box disk/heartbeat alerting remain **owner-gated** ("telegram nanti aja").

### Task 8.2: Vultr Balance Guard — Auto-Top-Up or Low-Balance Alert Procedure
- **Requirement:** `NF-8`
- **Tracing:** 2026-09-07 billing outage
- **Target Files:** `specs/docs/SLA-DRP.md`, `specs/docs/DEPLOY.md`, `BUILD-LOG.md`.
- **Change:** Enable Vultr auto-top-up / automatic invoice charging or low-balance alert, and confirm automated notification in `BUILD-LOG.md`.
- **Done when:** Owner confirms auto-top-up or a live low-balance alert on the Vultr console and logs the confirmation in `BUILD-LOG.md`.
- **Status:** `[ ]` **BLOCKED — owner action on the Vultr console** (`SLA-DRP.md` §6 and `DEPLOY.md` detect/resume docs are already written; only the Vultr console billing automation remains).

### Task 8.8: Close the Publicly Reachable Coolify Panel and Origin-by-IP Bypass
- **Requirement:** `SEC-19`
- **Tracing:** BUILD-LOG 2026-08-31 audit ①/②
- **Target Files:** VPS firewall / Vultr firewall group; `specs/docs/SECURITY.md`, `specs/docs/DEPLOY.md`.
- **Change:** Restrict Coolify panel ports (`:8000`, `:6001`, `:6002`, `:8080`) via allow-list or SSH tunnel and record the residual Cloudflare origin-by-IP policy on the dedicated host in `SECURITY.md`.
- **Done when:** Unauthorized probes to Coolify ports are refused, `SECURITY.md` records the active firewall/origin policy, and normal deploys/probes continue working.
- **Status:** `[ ]` **BLOCKED — owner decision & firewall verification on dedicated VPS** (SSH `:22` is restricted to `<owner-home-ip>/32`; Coolify panel & origin `:443` status on the dedicated host needs explicit recording in `SECURITY.md`).

### Task 8.19: Confirm AutoLaris `advice` Paid Settlement Mapping
- **Requirement:** `F-M13`
- **Tracing:** `ongkipro/autolaris` (`POST /api/h2h/advice`); `autolaris-h2h` rules 7–8; `ADR 0023` (`specs/decisions/0023-mengantar-shipping-autolaris-payment.md`)
- **Target Files:** `packages/lib/src/autolaris.ts`, `apps/admin/lib/plugins/autolaris/`, `apps/admin/app/api/cron/payment-advice/route.ts`, `apps/admin/app/api/cron/plugins/route.ts`.
- **Change:** Obtain AutoLaris vendor confirmation on which exact `advice` response codes signify settled `PAID` funds, then evaluate updating `ADVICE_SETTLED` (today intentionally empty so `payment-advice` for platform subscriptions is observe-only and BYOK plugin `00/PAID` checks remain strictly bounded).
- **Done when:** Vendor confirmation is recorded, `ADVICE_SETTLED` is populated or explicitly kept empty by decision, and tests prove non-settled statuses (`02/*`, `SUCCESS`, `BERHASIL`, `DELIVERED`) never mark orders/invoices paid.
- **Status:** `[~]` **OBSERVE-ONLY BY DESIGN** — `cron-payment-advice` (subscriptions) and `cron-plugins` (BYOK AutoLaris) are live and bounded; full `ADVICE_SETTLED` mapping still awaits written AutoLaris confirmation.

---

## Stage 7: Release Gate

After target remediation tasks are integrated:

1. `npm run lint` (`admin` + `super-admin`)
2. `npm test` (offline) + `npm run test:release` (against `_test` DB: `verify-migrations`, `test:db`, `verify-rls`, `verify-rls-app`, storefront `verify` 8/8)
3. `npm run build:all` (all 7 deployable surfaces incl. `@tokophi/docs`)
4. Browser verification across modified surfaces (desktop + 320/390 px mobile, keyboard paths, 0 console errors)
5. `npm run verify:guards` (`verify:source-size`, `verify:openapi`, `verify:doc-authority`, `verify:traceability`, `verify-migrations`, `verify-rls`) + `codemap --check`
6. Re-verify modified requirement/audit claims and update `STATUS.md`, `RELEASE.md`, and `BUILD-LOG.md`.

- **Status:** `[~]` **RUNNABLE — CI runs steps 1–3 & DB/RLS/Astro/build checks on PRs**; `verify:guards` (`source-size`, `openapi`, `doc-authority`, `traceability`, `migrations`) and `codemap --check` run locally/in Vitest (`release-guards.test.ts`). Full cross-surface browser matrix & formal AA audit (`NF-7`) remain manual/partial.

---

## Archived Task Index

Full verbatim history of completed and superseded tasks is stored in [`docs/archive/TASKS-2026-12-18.md`](docs/archive/TASKS-2026-12-18.md):

- **Stages 0–3** (`Tasks 0.1–0.2, 1.1–1.3, 2.1–2.3, 3.1`): historical intake (verified or superseded by Stage 4).
- **Stage 4 (`4.1–4.13`)**: 13/13 `[x]` DONE (P0 release blockers closed).
- **Stage 5 (`5.1–5.18, 5.21–5.26`)**: 24/26 `[x]` DONE (`5.19`, `5.20` remain active above).
- **Stage 6 (`6.1–6.5, 6.7–6.13`)**: 12/13 `[x]` DONE (`6.6` remains `[~]` above).
- **Stage 8 (`8.3–8.7, 8.10–8.14, 8.16, 8.18, 8.20, 8.22, 8.24–8.33, 8.35–8.36, OUT-1028`)**: `[x]` DONE; **`8.9, 8.15, 8.17, 8.21, 8.23, 8.34, 8.37`** archived as superseded by `SOM-9` (`ADR 0023`), Mengantar Partner API 2.2 (`#570`), or shipped in `PANDUAN-OVERHAUL-1209` (`#557`).
