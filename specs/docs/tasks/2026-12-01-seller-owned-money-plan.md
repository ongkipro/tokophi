# Seller-owned money — development plan (ADR 0023) · 2026-12-01

**Owner direction (2026-12-01):** TokoΦ "lepas": the seller holds their own money; Mengantar is the shipping
provider; AutoLaris becomes an opt-in **plugin** with the store's own key ("boleh autolaris jadi plugin"); the
platform AutoLaris key stays for TokoΦ's own subscription invoices only; the old platform-money and KiriminAja code
is cleaned out ("sistem … ini kita bersihkan"). "Update md dulu" — this file is the plan; **no code yet**.
**Decision record:** `specs/decisions/0023-mengantar-shipping-autolaris-payment.md` (Proposed). **Evidence:**
`2026-12-01-mengantar-only-readiness.md`. **Task line:** `TASKS.md` → `SHIP-MENGANTAR-ONLY`.

PR-sized steps in execution order (waves A–D, gates, proofs): `2026-12-01-som-work-breakdown.md`.

## 1. Approach — build the new path first, then delete the old one (recommended)

Not "delete then rebuild": a store must be able to take an order on every day of the move. Each slice below
(1) adds the new path behind a per-store switch, (2) moves stores, (3) makes the old path read-only, (4) deletes
it with a guard test that keeps it deleted. Old data (orders, ledger rows, payouts, invoices) is **kept for
history**; only code and future writes go away. Each slice is its own PR, merged and deployed serially.

Why it is cheap now (production, 2026-12-01): 4 non-demo orders, **0 successful buyer payments** through AutoLaris,
ledger balance Rp0, 0 payouts. The subscription invoices (28 paid) are TokoΦ's own revenue and keep AutoLaris.

## 2. Target state

| Concern | Today | Target |
|---|---|---|
| Buyer prepaid payment | Platform AutoLaris key (QRIS/VA), platform fee added | **Manual transfer to the seller's own bank account** (default) · **AutoLaris plugin** with the store's own key (opt-in) |
| Seller money | Platform collects → ledger → `/saldo` → payout by hand | Goes straight to the seller; no ledger, no payout |
| Buyer refund | Platform refund queue (`/pencairan`) | Seller refunds from their own bank / AutoLaris |
| Shipping | KiriminAja default, Mengantar for 1 store | **Mengantar for every store**, a NEW Mengantar account auto-registered at signup |
| COD | KiriminAja, SPX only; cash remitted to TokoΦ | Mengantar, every courier (SPX on by default, the rest switched on by the seller); cash lands in the seller's Mengantar wallet |
| Platform revenue | Subscription + payment fee + shipping margin | Subscription + Mengantar partner share (ADR 0023 §3) |
| Subscription billing | Platform AutoLaris key | **Unchanged** |

## 3. Tasks

IDs are new and checked against `TASKS.md` on 2026-12-01. Sizes: S < 1 day, M 1–3 days, L > 3 days.

### SOM-0 — Docs (this PR) · S · ✅ when merged
ADR 0023 + readiness survey + this plan; `DECISIONS.md`, `TASKS.md`, `BUILD-LOG.md`. Docs guards green.

### SOM-1 — Manual transfer to the seller's bank (new default prepaid method) · M
Full spec: `specs/docs/PAYMENT_PLUGIN_SPEC.md` (Parts A–D cover SOM-1, SOM-3, SOM-4, SOM-5).
- Seller: Pengaturan → Rekening (`components/admin/pengaturan/rekening-card.tsx` already stores bank / number /
  holder for payouts — reuse it as the transfer destination; reword its copy).
- Checkout: method "Transfer bank" (`payments.method = 'transfer'`, an existing unused enum value); no gateway call,
  no payment-admin fee. Success page shows the seller's account, the exact amount and a deadline.
- Seller marks paid: "Tandai lunas" on the order detail → `payments.status = 'berhasil'` + order status through
  `applyOrderStatusChange` (the one writer); capability-gated; audit line.
- Pixels: the prepaid Purchase is released when the seller marks paid (`releasePurchase`, today called only by the
  pay callback) — one release per order, idempotent.
- Unpaid transfer orders expire like other unpaid orders (reuse the existing expiry, do not add a second one).
- **Done when:** a real browser places a transfer order on a test store, the seller marks it paid, the order and
  payment rows read back correctly in SQL, the Purchase event is released once, console clean.
- Deferred (YAGNI): 3-digit unique code on the amount; buyer uploads a transfer receipt.

### SOM-2 — Copy that would become false · S · ships WITH SOM-1 (same PR or same deploy)
Landing: `Hero.astro`, `Pricing.astro` ("QRIS, Virtual Account 5 bank, dan COD"), `SiteFooter.astro`,
`FeatureIndex.astro`, `FeeTable.astro` (QRIS/VA fees, "Penarikan saldo"), `pages/pembayaran-pengiriman.astro`
("Status lunas otomatis"). Storefront: `checkout/sukses.astro` ("Pembayaran terverifikasi otomatis"). Panduan
(`apps/docs`) payment and Saldo pages. **Done when:** `check:landing` and the storefront verify suite are green and
no shipped page promises automatic verification for a manual transfer.

### SOM-3 — Plugin payment hook (amend ADR 0021) · M
ADR 0021 allows only `runOrderCreated` + cron and forbids checkout changes. Add one hook: a plugin may contribute
payment methods for a store and handle their start / retry / callback. Dormant plugin = zero effect (unchanged
rule). Pinned by a test like `order-hook-position.test.ts`. **Done when:** the ADR 0021 amendment is merged and a
no-op test plugin proves the hook is called only for an activating store.

### SOM-4 — AutoLaris plugin (store's own key) · L · after SOM-3
- `apps/admin/lib/plugins/autolaris/`: Seller pastes their AutoLaris key (sealed per store, scope
  `autolaris:<store_id>:v<n>`, `INTEGRATION_TOKEN_KEY`; never returned to a browser); "Uji koneksi" read-only.
- `api/public/order`, `api/public/pay/retry`, `api/public/pay/callback`, `api/cron/payment-advice` resolve the key
  **by the order's store**; the callback re-checks status with that key; a payment of store A can never settle an
  order of store B.
- No platform fee on plugin payments (`FINANCE.md` §3 schedule not applied); no ledger credit.
- **Done when:** a guard proves no order path reads the platform AutoLaris key; the cross-store callback test is red
  against a mutated copy; one sandbox payment per channel read back in SQL. Needs AutoLaris to confirm one account
  per seller and a callback per account.

### SOM-5 — Platform key off order paths · S · after SOM-1 (and SOM-4 if any store wants QRIS/VA)
Remove the platform-key branch from `api/public/order`, `pay/retry`, `pay/callback`, `cron/payment-advice` and
`lib/actions/payments.ts`. The platform key remains in `cron/billing`, `lib/actions/billing.ts`,
`packages/db/src/subscription-invoice.ts` and Super Admin → Pengaturan (relabelled "Pembayaran langganan TokoΦ").
**Done when:** a source guard (`codeOnly`) fails any order path that imports the platform-key resolver.

### SOM-6 — Ledger, Saldo, Pencairan, refund queue: read-only, then removed · M · after SOM-5
- Read-only first: `/saldo` (Seller), `/pencairan` + `toko/[id]` saldo section (Super Admin) show history only; no
  new `ledger_entries` (`ledger-credit.ts` `creditSaleForPayment`, `settleOrderLedger`), no payout request
  (`payout.ts`), no refund row (`refund-transition.ts`, `refundUncreditedPayment`).
- Removal after every balance is Rp0 and every payout/refund is terminal: delete the screens, actions and crons;
  **keep the tables and rows** (history); `verify-ledger` stays runnable on history.
- Rewrite `FINANCE.md` (§0 money map, §2, §3, §4) and `rules/billing.md`, `rules/order-ledger.md`.
- **Done when:** `npm run test:db` green; Seller and Super Admin nav have no money-holding screens; page map
  regenerated (`node scripts/gen-page-map.mjs`).

### SOM-7 — Mengantar for every store, auto-registered at signup · L · blocked on Mengantar
- Signup (`lib/actions/register.ts`, `lib/provision.ts`) registers a NEW Mengantar seller account through the
  Partner API (`partnerRegisterSeller`, `packages/db/src/mengantar-account.ts`) — mandatory, no paste-a-key path for
  new stores (owner 2026-12-01).
- Partner share per booking: pure function + table test (base below the points, extra sequential, rounding up,
  negative share alerted); `shipment_bookings` stores normal, seller price, Mengantar charge, platform share; Super
  Admin config in basis points with effective date and audit; shown as an estimate until Mengantar confirms.
- Registration at signup is **buildable today** with the existing Partner API (readiness §8): change the three gates
  in `mengantar-account.ts` (store on `mengantar`, TokoΦ approval, owner consent) — consent moves onto the signup form.
  An email that already has a Mengantar account gets a conflict: the owner ruled (readiness §9) that the store
  then uses a DIFFERENT email for its new Mengantar account — no paste-a-key path. Store a separate
  "email akun Mengantar"; show the conflict as a plain sentence.
- Sync, read-only, the seller's Mengantar balance, invoices and COD payout status into the Seller dashboard; no
  withdraw action (the money is the seller's, in Mengantar).
- Seller deactivation follows the store lifecycle (readiness §9.3): suspended/closed store → no new Mengantar calls,
  in-transit tracking continues; a seller disabled by Mengantar pauses that store's Mengantar checkout.
- **Blocked on:** **O2** (the production Partner origin now appears in the 2026-11-25 private docs — confirm and fill
  `MENGANTAR_ORIGINS`; the egress IP allow-list is still open), the registration cap (q8), written partner terms
  (q1–q5), partner deactivation (q9), the first real booking + cancel. The per-seller share is NOT a Partner API feature — it needs Mengantar's
  answer (q4/q5) and is recorded as an estimate meanwhile.

### SOM-8 — COD on Mengantar, every courier, SPX on by default · M · after SOM-7
Owner ruling 2026-12-01: "COD full pakai Mengantar, all ekspedisi; secara default COD aktif SPX, sisanya diaktifkan
seller sendiri."
- COD travels Mengantar only; KiriminAja COD ends with this slice. Cash lands in the seller's Mengantar wallet
  (no TokoΦ ledger).
- Every Mengantar courier can carry COD. Per store, per courier, the seller switches COD on/off in Pengaturan →
  Pengiriman; a new store starts with **SPX on and every other courier off**. This replaces the SPX-only
  allow-list (`platform_couriers.services[].codAllowed`, `cod-policy.ts`) as the seller's choice.
- Mengantar still has the last word per quote: a rate with `unsupported_cod: true` (or `coverage_cod: false`) is
  never offered as COD whatever the seller chose; Pos refuses COD for a `new_seller` account
  (`MengantarPosCodIneligibleError`) — show it as unavailable, not as an error.
- Keep the platform kill-switch (`platform_cod.enabled`) and the cap; `apps/admin/lib/cod.ts` stays the ONE place
  that answers "is COD allowed here".
- Lift the three COD locks (`shipping-quote.ts`, `api/public/order`, `mengantar-shipping.ts`) behind a flag.
- **Gate:** one SPX and one SPX-COD booking through Mengantar on production, owner-approved, delivered and the cash
  seen in the seller's Mengantar wallet. **Done when:** a COD order per enabled courier quotes, books and tracks;
  a courier the seller left off is never offered; a quote with `unsupported_cod` is never offered.

### SOM-9 — KiriminAja removed · L · after SOM-8 and every store on Mengantar ≥ 14 days
Full remove / rewrite / keep inventory: §7. First step: close the area-bridge gap (§7.3).
Delete quoting/booking/tracking/cancel/webhook/roster sync and `KIRIMINAJA_*` env. Runtime files today (2026-12-01,
`git grep -i kiriminaja`, ~60): `lib/shipping-quote.ts`, `lib/actions/{shipping,bulk-shipping,payments,register}.ts`,
`lib/{ka-tracking,cancel-reconcile,cod-policy,shipment-payment,pickup-address,shipping-weight,kelurahan-pick}.ts`,
`api/public/{kiriminaja/webhook,ongkir,order,pay/callback}`, `api/cron/tracking`, Seller `pengaturan`
(`jasa-kirim-card`, `sender-address-card`), `pesanan/*` (label, bulk), storefront `checkout.astro` / `keranjang`,
Super Admin `pengiriman`, `pengaturan` (`provider-keys`), `kode-daftar`, `toko/[id]/shipping-provider-card`.
**Keep:** `kiriminaja_areas`, `kelurahan`, the CSV and `lib/data/areas.ts` as reference data (the whole address
model is keyed on them; a neutral area table is a separate decision). `stores.shipping_provider` default →
`mengantar`. **Done when:** a guard fails any runtime import of `@tokophi/lib/kiriminaja` (area data excepted);
`npm run test:db` and the storefront verify suite green; a real checkout end to end on production.

### SOM-10 — Housekeeping after each slice · S each
`STATUS.md` numbers, `CODE_MAP.md` / `SYSTEM_MAP.md` / `PAGE_MAP.md` regenerated, `AGENTS.md` one-line rules
rewritten in the same PR as the code they describe ("COD NEVER via Mengantar", "Payment channels are a PLATFORM
decision", the ledger and payout lines), `CHANGELOG.md`, Panduan.

## 4. Order and what can start now

| Now (no external dependency) | Waits on someone else |
|---|---|
| SOM-0 → SOM-1 + SOM-2 → SOM-5 → SOM-6 | SOM-3/4: owner go on the ADR 0021 amendment; AutoLaris per-account callback |
| SOM-3 (design + ADR amendment) | SOM-7: O2 (origin confirm + IP allow-list) + registration cap + written terms |
| | SOM-8: SOM-7 + real-money test bookings (owner approval) |
| | SOM-9: every store on Mengantar |

## 5. Open owner rulings

1. ~~COD route~~ **Ruled 2026-12-01:** COD only through Mengantar, all couriers, SPX on by default, the seller turns
   on the rest (SOM-8). Still open: **COD in the gap before SOM-8 lands** — KiriminAja COD sends the cash to TokoΦ.
   Recommended: new stores start without COD; existing stores keep KiriminAja COD until SOM-8, then it ends.
2. **Stores that never add a bank account.** Recommended: prepaid checkout hidden until the account is filled; COD
   (when allowed) still works.
3. **Counsel** on the payment-licence reading and on whether the Mengantar share is a commission (rebate) or a
   resale price — before public launch, not before development.

## 6. Risks

- Manual transfer turns "paid" into a seller action: a seller who forgets to mark paid delays shipping and the
  Purchase event. Mitigation: a "Menunggu konfirmasi transfer" count on the Seller dashboard.
- Every order path that assumed `payments` is written by a gateway (the pay-retry token, the payment-advice cron,
  the Kelola plugin's "prepaid only once paid" rule) must be re-read for the transfer method in SOM-1.
- Deleting code that money passed through: each deletion lands with a guard that it stays deleted, and history
  tables are never dropped.

## 7. KiriminAja cleanup inventory (owner: "yang dibersihkan di sistem kita") — measured 2026-12-01

**Usage today (local production copy, 2026-12-01):** 17 stores on `kiriminaja`, 1 on `mengantar` (demo); 4 non-demo
orders, all with `orders.shipping_provider` NULL (= KiriminAja): 3 `batal`, **1 `diproses`** — that one must be
shipped or closed before SOM-9. Area data: 7.030 districts in `kiriminaja_areas`; 71.285 of 78.764 kelurahan
(90,5 %) carry a Mengantar area id.

Rule for every row below: **remove / rewrite / keep**. Removal waits for SOM-9's gate (every store on Mengantar
≥ 14 days, no KiriminAja order in transit). Counts are `git grep -ci kiriminaja` hits per file on `main`
`5a2e9831`, a rough size, not a line count.

### 7.1 REMOVE — the KiriminAja integration itself

| Area | Files |
|---|---|
| API client | `packages/lib/src/kiriminaja.ts` (60), `kiriminaja-tracking.ts` + their tests (`kiriminaja.test.ts`, `-v62`, `-cache-scope`, `-tracking`) |
| Quote | the `quoteKiriminaja` branch + fallback in `apps/admin/lib/shipping-quote.ts` (27) |
| Booking / cancel / label | KiriminAja paths in `apps/admin/lib/actions/shipping.ts` (50), `actions/bulk-shipping.ts`, `lib/cancel-reconcile.ts`, `lib/shipment-payment.ts`, `components/admin/pesanan/shipping-label.ts`, `data/bulk-labels.ts`, `data/bulk-shipping.ts` |
| Tracking | `apps/admin/lib/ka-tracking.ts`, the KiriminAja sweep in `api/cron/tracking/route.ts` |
| Webhook | `apps/admin/app/api/public/kiriminaja/webhook/route.ts` (and its entry in `public-guard`) |
| Courier roster sync | `syncCouriersFromKiriminaja` (Super Admin) — replaced by a Mengantar roster (`packages/lib/src/couriers.ts` key mapping stays) |
| Credentials | `platform_*` KiriminAja key rows (0111) and their UI: `apps/super-admin/lib/provider-credentials.ts` (34), `pengaturan/provider-keys.tsx` (15), `pengaturan-client.tsx` (17), `lib/ka-probe.ts`; `packages/lib/src/provider-config.ts` (41) + `packages/db/src/provider-config.ts` (24) KiriminAja halves; env `KIRIMINAJA_API_KEY`, `_ENV`, `_ORDER_PREFIX`, `_SRC` (`env-health.ts`, `.env.example`, Coolify) |
| Dev logs | KiriminAja sections of `apps/super-admin/lib/data/dev-logs.ts` (27) |
| Ledger | `shipping-*-debit` / KiriminAja COD remittance (`collectCodOnDelivery`) — goes with SOM-6 |

### 7.2 REWRITE — code that names KiriminAja but stays

| Area | Files | Change |
|---|---|---|
| Provider choice | `stores.shipping_provider` default (schema 316), `shipping_provider_config.active_provider` default (2227), `apps/super-admin/lib/store-shipping-provider.ts`, `toko/[id]/shipping-provider-card.tsx`, `kode-daftar/*`, `packages/lib/src/signup-code.ts` | default → `mengantar`; the per-store switch is removed once there is one provider (YAGNI: no multi-aggregator layer — `shipping-quote.ts` stays the one seam if a second provider ever returns) |
| COD policy | `apps/admin/lib/cod.ts`, `cod-policy.ts`, `platform_couriers.services[].codAllowed` | per store, per Mengantar courier, SPX on by default (SOM-8) |
| Seller Pengaturan | `jasa-kirim-card.tsx` (courier/service picks keyed by KiriminAja codes), `sender-address-card.tsx`, `mengantar-card.tsx` | one shipping card for Mengantar; pickup address saved with its Mengantar area id |
| Order detail / Pesanan | `pesanan/[id]/order-detail.tsx` (9), `page.tsx`, `massal/massal-client.tsx`, `data/order-detail.ts` | provider-neutral wording; historic KiriminAja orders still render read-only |
| Storefront | `checkout.astro` (8), `keranjang.astro`, `OrderFunnel.astro`, `api/checkout-session.ts`, `promo/[handle].astro` | comments and copy only — the shopper never saw the brand (ADR 0004); the area picker stays |
| Super Admin | `pengiriman/*`, `analitik/page.tsx`, `lib/data.ts` (35), `lib/actions.ts` (40), `lib/shipping-data.ts`, `mengantar-overview.ts` | drop KiriminAja columns/panels; keep history readable |
| Signup / provisioning | `apps/admin/lib/actions/register.ts`, `lib/provision.ts`, `daftar-form.tsx` | Mengantar registration at signup (SOM-7) |
| Kelola plugin | `lib/plugins/kelola/sync.ts` | provider-neutral courier field |
| Product editor | `produk/[id]/product-editor.tsx` | weight/dimension copy only |

### 7.3 KEEP — reference data the address model stands on

`kiriminaja_areas` (districts), `kelurahan` (+ `ka_kelurahan_id`, `mengantar_area_id`), the CSV and its loaders
(`packages/db/src/seed-areas.ts`, `scripts/build-kelurahan.mjs`, `build-ka-kelurahan-ids.mjs`, `build-area-coords.mjs`,
`area-coords.ts`, `mengantar-bridges.ts`), `apps/admin/lib/data/areas.ts` (29), `kelurahan-pick.ts`,
`orders.ship_district_id` / `store_settings.sender_kecamatan_id`. Checkout, kode pos, COD province and every
historic order are keyed on these ids. **Only the live calls go** (`kaAddressByName` name-search fallback).
Renaming the tables to a neutral name is a separate migration decision, not part of this cleanup.

**Known gap before KiriminAja can go:** 9,5 % of kelurahan (7.479) and ~1,8 % of districts have no Mengantar area
id (readiness R11). Today those fall back to KiriminAja; after SOM-9 they would be unshippable. SOM-9 therefore
starts with a bridge-coverage task: re-run the bridge, hand-map what remains (or resolve through Mengantar
`address/search` at checkout), and measure 0 unbridged districts that have ever received an order.

### 7.4 Columns and tables kept for history (never dropped in this cleanup)

`orders.shipping_provider` (NULL = KiriminAja), `shipment_bookings` KiriminAja rows, the KiriminAja key table
(rows wiped of secrets, table kept until a later migration), `ledger_entries` shipping debits.

### 7.5 Docs to rewrite in the same PRs

`AGENTS.md` "Shipping & COD" section, `specs/docs/rules/shipping-cod.md`, `FINANCE.md` §2/§2a/§4, `FLOWS.md` §5,
`DEPLOY.md` (KiriminAja env + webhook), `SECURITY.md` (webhook boundary), `STATUS.md`, `CODE_MAP.md`,
`SYSTEM_MAP.md`, `PAGE_MAP.md` (regenerate), Panduan shipping pages, the `kiriminaja-*` skill references if any.
