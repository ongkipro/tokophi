# Shipping & COD (Mengantar-Only — SOM-9 / ADR 0023)

> **Updated 2026-12-01 (SOM-9 / ADR 0023):** TokoΦ ships **exclusively** through each store's own
> Mengantar seller account (`Mengantar Partner Business API`) for BOTH prepaid and COD orders.
> All KiriminAja runtime code, webhook, credential slots, and platform switch were deleted in SOM-9
> (enforced by `packages/lib/src/no-kiriminaja-runtime.test.ts`). Static area reference tables
> (`kiriminaja_areas`, `kelurahan`) and historic pre-cutover order rows (`orders.shipping_provider IS NULL`)
> remain intact and read-only. **If this file and the code disagree, the code wins — fix this file.**

> **2026-12-13 (0137, partner docs 2.2):** status updates may also arrive through the Mengantar **partner
> webhook** (`/api/public/mengantar/webhook`, one URL + one Webhook Secret per env for every seller TokoΦ
> registered). It is a trigger only — it pulls that order via `refreshMengantarFromWebhook` through the same writer
> as `cron-tracking`. Super Admin → Pengiriman shows each seller's KYC / email / phone verification from the partner
> seller list. Rules: `specs/docs/rules/public-api.md`.

> **2026-12-20 docs re-read (SHIP-MENGANTAR-DOCS-SYNC-1220):** partner docs still **2.2.0** (unchanged since the
> 2026-12-10 snapshot); Public API docs moved to **2.4.0** — 2.3.0 added a Ticket API (no ticket webhook) and 2.4.0
> an optional `sku` on `customProducts` plus a documented `productOrders` in `GET /order`. TokoΦ uses none of them
> (no ticket calls, `customProducts` is never sent, `productOrders` is ignored by the tracking parser), so no
> behaviour changed. Partner client, refusal mapping, key rotation/refresh, seller verification and the partner
> webhook were re-audited against 2.2.0 and match.

> **2026-12-22 docs re-read:** both versions unchanged (partner **2.2.0**, Public **2.4.0**), but the client was
> re-checked field by field against them and these documented behaviours were missing; all are now handled:
> - `POST /order/pay-unpaid` answers `data: { count, cnote_no }` for lion / anteraja / pos / **spx** (a number for the
>   others); `PAY_UNPAID_FAILED` may have paid part of the batch (outcome-unknown); "nothing left to pay" stays in
>   flight for tracking, never "belum dibayar" again.
> - Middle-mile statuses (`OUTGOING`, `ON TRANSIT`, `GATEWAY PROCESS`, `ON PROCESS`, …) mean `dikirim`; holds, damage and
>   a return still on its way raise the problem flag; only `RTS` is `retur`. Source: the Order Status Reference Sheet.
> - Pickup hour: SPX only inside a window of `pickupSchedule` (its estimate entry), AnterAja never on a Sunday
>   (`pickupFits`). No open window = refused before anything is reserved.
> - COD above the courier's own maximum (`COURIER_COD_MAX_IDR` in `cod-policy.ts`: Rp2jt SAP / AnterAja / POS, Rp5jt the
>   rest) is refused at `/api/public/order`, even when the platform cap is 0.
> - 503 `IDEMPOTENCY_UNAVAILABLE` on `POST /order` is a known no-op; every other 5xx stays outcome-unknown.

> **2026-12-22 delivery proof + courier tickets (COURIER-CARE-1222):** TokoΦ now calls the Ticket API and reads
> `proofHistory`. `apps/admin/lib/courier-care.ts` is the one server path:
> - Read LIVE from the store's own account; no table, no copy. The waybill comes from OUR order row, never the browser,
>   and a ticket is shown only when its waybill is that order's.
> - 🔴 A reply is NOT idempotent at the provider: an unreadable answer means "maybe sent". The screen re-reads the
>   conversation and keeps the draft; never add an automatic retry. Creating is safe to repeat.
> - A failed read is an error on the screen, never "belum ada tiket".
> - The bell count never waits for the provider: last known value, refreshed behind at most every 5 minutes per store.
> - Attachments are public links at the provider: photos only, redrawn in the browser (which drops the location data).

> - "Buat tiket" on `/pesanan/tiket` only picks the order (`findTicketableOrders`); the form lives on the order page (`?buat=1`).
> - Refusals are logged as status + code, never the provider's text (it can carry a waybill).
> - `QuotedRate.codMax` (`courierCodMax`) lets checkout and `OrderFunnel` stop offering COD above the courier's maximum;
>   `/api/public/order` stays the boundary.

## Core Shipping & Quoting Rules

- **`apps/admin/lib/shipping-quote.ts` is the ONE place a shipping PRICE is produced.** `/api/public/ongkir`
  quotes the checkout and `/api/public/order` RE-QUOTES the order before writing `orders.shipping_idr`.
  `body.shipping.cost` is never read; a picked service absent from the fresh quote is rejected.
- **Origin is the seller's own Mengantar area id** (`store_settings.sender_mengantar_area_id`, derived when
  saving Pengaturan → Alamat). Never let the client choose the origin; never fall back to a store-city fuzzy guess.
- **Destination bridging:** the storefront selects districts from the static reference catalog
  (`kiriminaja_areas` + `kelurahan`), bridged deterministically to `mengantar_area_id` (`mengantarDestination`
  + deterministic live `mgSearchArea` fallback in `resolveMengantarDestinationFallback`). Price quotes always
  target the district's representative area so checkout and order re-quote agree; the picked kelurahan's
  `mengantar_area_id` is stamped onto `orders.ship_mengantar_area_id` for booking.
- **Weight:** `weightForCart` / `weightForOrder` (`apps/admin/lib/shipping-weight.ts`) sums every cart line's
  `product_variants.weight_grams` with a 1 kg (`1000 g`) floor and sends KG to Mengantar. Item prices come
  from `product_variants`, never from the cart.
- **Two-level courier control:** `platform_couriers.enabled` (Super Admin → Pengiriman → Kurir & COD) ∩
  `store_shipping_methods` (Seller → Pengaturan → Pengiriman → Jasa Kirim). Instant couriers are out of scope
  and refused at read and write boundaries.
- **`MENGANTAR_ENV` must be explicitly named** (`sandbox` or `production`) in every runtime container
  (`envSource === "env"`). Unset defaults to `sandbox` and fails closed: `shippingConfigured()` returns
  `false`, `quoteShipping` refuses to quote, and account registration parks (`configuration_blocked`).
- **Partner origin (0127):** `MENGANTAR_ORIGINS` holds sandbox; production's Partner origin is stored by the
  Owner in Super Admin → Pengiriman → Kurir & COD (`shipping_provider_config.production_partner_origin`, restricted
  to `https://<host>.mengantar.com`).

## COD Rules (SOM-8 + SOM-9)

- **COD is a CHAIN of agreements** (`apps/admin/lib/cod.ts` + `lib/cod-policy.ts` is the ONE answer;
  `/api/public/order` is the boundary; never `if (courier === "spx")`):
  1. `platform_cod.enabled` (+ cap + allow-listed provinces — all three edited in Super Admin → Pengiriman → Kurir & COD,
     `savePlatformCod`; Pembayaran langganan no longer carries a COD switch — resolved from `orders.ship_district_id`
     never from typed `address.provinsi`);
  2. `store_settings.cod_enabled` (default `false`; merchant opts in);
  3. `store_settings.cod_couriers` (migration `0131`, default `['spx']`; merchant toggles additional couriers in
     Pengaturan → Jasa Kirim);
  4. Mengantar's live per-route capability (`!unsupported_cod && coverage_cod !== false`).
- **Mutual exclusion on booking:** `bookMengantar` sends `COD` (omitting `goodsValue`) for COD orders, and
  `goodsValue` (omitting `COD`) for prepaid orders. POS COD ineligibility surfaces `MengantarPosCodIneligibleError`
  as a seller-readable refusal.
- **Seller-owned money:** COD settlement goes directly from Mengantar to the seller's Mengantar balance —
  zero TokoΦ ledger credits, zero platform shipping debits.
- **`codRequote: false`:** `/api/public/ongkir` always returns `codRequote: false` because Mengantar quotes
  already carry the effective per-rate `cod` flag. Shoppers never see provider names (ADR 0004); Seller UI
  may name Mengantar (`provider-label.test.ts`).

## Booking, Tracking, Cancel & Lifecycle

- **Universal per-store Mengantar accounts (SOM-7a / SOM-9):** every store uses its own Mengantar seller
  account (`store_mengantar_accounts`), created automatically on signup/approval with owner consent (or via
  Pengaturan → Pengiriman). Email conflicts (`email_taken`) are resolved via `store_settings.mengantar_email`.
- **Booking & wallet:** `bookMengantar` re-prices server-side, requires `payments.status = 'berhasil'` for
  prepaid orders (or `method = 'cod'`), reserves an active `shipment_bookings` row under advisory + row lock,
  and stamps `mg_env` + `mg_seller_id`. A short seller wallet creates `mg_is_paid = false` (no waybill yet);
  the seller tops up in Mengantar and clicks **Bayar ongkir** (`payMengantarUnpaid`, CAS `false → null → true`).
- **Waybills & automatic tracking:** `orders.awb` holds ONLY a real courier `cnote_no`, never the booking
  ref (`mg_order_code` / `mg_order_id`). `cron-tracking` (`apps/admin/app/api/cron/tracking/route.ts`) sweeps
  booked Mengantar orders via `sweepMengantarTracking` (polling every 15 min; `syncOrderFromTracking` in
  `apps/admin/lib/shipment-tracking-sync.ts` advances status forward-only) and retries queued account
  registrations (`retryMengantarAccounts`).
- **Cancel:** `cancelMengantar` cancels by Mengantar `_id` (works even before a waybill is issued), recording
  `cancellation_requested` under advisory + row lock BEFORE calling `mgCancel` (`cancel-shipment.test.ts`).
- **Unknown outcomes:** timeout / 5xx / unreadable 2xx on `POST /order` leaves the booking `unknown` and
  blocks retries until reconciled by an Owner on Super Admin `/pengiriman`.
- **Store suspension (SOM-7c):** suspended stores pause new Mengantar quotes/bookings (`store_suspended`)
  while in-transit tracking continues with `{ allowSuspendedStore: true }`.
- **Historic pre-cutover orders (`orders.shipping_provider IS NULL`):** kept read-only on `/pesanan/[id]`;
  booking, re-quoting, tracking, and cancellation actions cleanly refuse them with a read-only notice.
- **Deploy area bridge:** `seed-areas.ts` truncates and reloads `kiriminaja_areas` + `kelurahan` and rebuilds
  `mengantar_area_id` via `bridgeMengantarAreas` (`packages/db/src/mengantar-bridges.ts`).
- **Owner-attached accounts (O11):** `ops/mengantar-attach-own-key.ts` attaches an existing owner Mengantar
  account (`partner_id = NULL`, never rotated via Partner API).
