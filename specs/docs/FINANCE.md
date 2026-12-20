# FINANCE — the one map of TokoΦ money

> Owner rulings 2026-08-24. This file is the summary; the CODE and its tests are the truth.
> The human-readable **price card** (langganan, tabel biaya admin, aturan pencairan) is
> [`PRICING.md`](./PRICING.md) — same numbers, merchant/ops-facing; change prices in code+tests
> first, then both documents follow.
> Engines: `packages/lib/src/billing.ts` (subscription) · `packages/lib/src/payment-fees.ts`
> (gateway fee schedule) · `packages/lib/src/order-finance.ts` (order money) ·
> `apps/admin/lib/ledger-credit.ts` (what the seller can withdraw).
> Boundary: `/api/public/order` prices every order server-side; `checkout.astro` only mirrors it.

## 0. The money map — one line per flow (updated after SOM-5 / SOM-6a, 2026-12-01)

> **Seller-Owned Money & Mengantar-Only (ADR 0023 · SOM-1–SOM-10):** Buyer order money no longer flows through a
> TokoΦ platform account. Orders settle directly to the seller via direct bank transfer (`transfer`,
> Rp0 platform fee), COD (settled directly through the store's own Mengantar account, `SOM-8`), or a per-store payment plugin. Platform AutoLaris is **TokoΦ subscription
> invoices only** (`SOM-5`). Shipping runs exclusively on each store's own Mengantar account (`SOM-9`; zero TokoΦ shipping ledger debits, KiriminAja runtime removed). `ledger_entries`, `payouts`, and `refunds` are **frozen read-only** for
> new orders (`SOM-6a`): historic rows remain readable and Super Admin can finish existing open rows,
> while no new sale credit, claw-back, shipping debit, payout request, or refund obligation is written.

| flow | engine (pure) | enforced at | stored in | shown on |
|---|---|---|---|---|
| Order total | `order-finance.ts` `calculateOrderFinance` | `/api/public/order` (server re-prices everything; `checkout.astro` mirrors) | `orders.{subtotal,shipping,tax,discount,total}_idr` + `order_financials` (frozen) | checkout summary, `/checkout/sukses`, order detail |
| COD fee | same — `max(Rp2.500, 3% × (omset + ongkir))` + PPN 11% on the fee (8.29) = **"3,33 % termasuk PPN, min. Rp2.775"** (`COD_FEE_DISPLAY`, `codFeeAllIn`; owner 2026-12-06) | same | `order_financials.cod_fee_*` (split kept for tax records) — **inside `orders.total_idr`** | ONE line "Biaya COD (3,33% termasuk PPN)" on checkout, sukses, order detail |
| Direct bank transfer (`transfer`, SOM-1a–1c) | Rp0 fee (`provider='manual'`, `+24h` expiry, immutable snapshot of store bank account) | `/api/public/order` → Seller confirms via `markTransferPaid` (`orders:write`) | `payments.{method='transfer', provider='manual', transfer_destination}` | checkout, `/checkout/sukses`, order detail `"Tandai lunas"` |
| Payment-plugin gateway fee (SOM-3 / SOM-5) | per-store payment plugin (platform AutoLaris removed from orders in SOM-5) | `/api/public/order` (post-commit) & `/api/public/pay/retry` | `payments.{amount_idr, admin_fee, total, provider}` | checkout, `/checkout/sukses` |
| Goods PPN | `tax.ts` `computeTax` (store `tax_enabled`, inclusive/exclusive) | order API | `orders.tax_idr`, `order_financials.included_sales_tax_idr` | checkout, order detail |
| Shipping | `shipping-quote.ts` (one price producer) → `createShipment` re-quotes; refuses `serverCost > shippingCharged` without ledger debit (SOM-6a) | booking | `shipment_bookings.{charged,actual,seller_debit=0,platform_margin}` — **no new `ledger_entries` debits** | order detail "Cek Ongkir" refusal |
| Seller entitlement (GROSS) | view `order_seller_entitlements` (0102/0104/0116/**0135**) = goods + added PPN − historic shipping debit; on Mengantar orders **+ buyer-paid shipping + buyer-paid COD fee (3,33 % incl. PPN)** — everything the courier collects into the seller's Mengantar wallet (owner 2026-12-06) | — | derived | `/keuangan` "Omzet", `/keuangan/penghasilan`, order detail "Hak Seller (omzet)" — **collected money only** (`financial_status='dibayar'`, 8.28) |
| Seller NET (estimate, 0135) | same view: `net_est_idr` = gross − `shipping_deduction_est_idr` (booking `mg_seller_price_idr`, else quoted ongkir) − `cod_deduction_est_idr` (Mengantar codFee = the same 3,33 %, measured 2026-12-06) − plugin `admin_fee` | — | derived | `/keuangan` "Hasil bersih (perkiraan)", Penghasilan, order detail — an ESTIMATE until Mengantar settlement is read |
| Ledger (frozen read-only, SOM-6a) | `ledger-credit.ts` (`creditSaleForPayment`, `settleOrderLedger`, `creditSalesForOrder`, `refundUncreditedPayment` are explicit no-ops; `collectCodOnDelivery` marks `payments.berhasil` / `orders.dibayar` only) | `applyOrderStatusChange` + `som-ledger-readonly.test.ts` | `ledger_entries` (historic rows preserved, balance = Σ by status) | `/saldo` (Riwayat), Super Admin `/pencairan` (Riwayat) |
| Refund to the buyer (frozen read-only, SOM-6a) | `refund-transition.ts` (CAS `menunggu → diproses → selesai/gagal` for existing open rows only) | no new rows inserted on `batal`/`retur` (`applyOrderStatusChange`) | `refunds` (historic rows preserved) | order detail historic rows, Super Admin `/pencairan` (Riwayat) |
| Payout (frozen read-only, SOM-6a) | `payout.ts` (`requestPayoutInTenant` closed); `payout-transition.ts` (CAS `diproses→selesai/gagal` for existing open rows only); `savePayoutPolicy` closed | Seller & Super Admin | `payouts`, `ledger_entries` (historic rows preserved) | `/saldo` (Riwayat), `/pencairan` (Riwayat) |
| Subscription | `billing.ts` (`quote`, `computeBilling`, `subscriptionCharge`) | **ONE creator** `createSubscriptionInvoice` (`@tokophi/db/subscription-invoice`, 8.24) via platform AutoLaris; callback settles `invoices` only | `invoices.{amount,tax}_idr`, `stores.{trial_ends_at,current_period_end,first_invoice_paid,comped}` | `/akun/langganan`, `/faktur/[number]`, Super Admin `/`, `/toko/[id]` |
| Comp ("Gratiskan N bulan") | `comp-invoice.ts` — a Rp0 `dibayar` invoice with `kind='comp'` (0113, 8.26) | Super Admin `compStore` | `invoices` (partial unique `invoices_one_comp_per_grant`) | `/akun/langganan` as "Gratis"; **excluded from MRR / "Pelanggan berbayar"** (`subscription-kpi.ts`) |
| Demo money | `stores.is_demo` (0113, 8.27; the seed flags its anchor store) | every Super Admin KPI read in `data.ts` filters it out | `stores.is_demo` | nowhere on the platform dashboard — it is flagged, not purged |
| PPN on subscription | global toggle `platform_finance.subscription_ppn_enabled` (**OFF** on prod since 2026-08-24) | the one creator at creation time | stored `tax_idr` | faktur renders the stored figure only ✅ |

## 1. Subscription (platform ← seller)

- One plan. **Prices are the DPP (ex-tax)** — ADR 0020 (2026-11-13): trial 3 days → **Rp178.500/mo** from the first invoice (the Rp50rb first-month promo is REMOVED)
  (annual **Rp1.713.600** = 178.500 × 12 − 20% = Rp142.800/mo, 13 months when paid straight from trial).
- **Signup-code discount (ADR 0020):** `signup_codes.discount_first_invoice_idr` (0119, per code, Super Admin form default
  Rp100.000, 0 = none) comes off the store's **first PAID** subscription invoice, once: first monthly Rp78.500, first
  annual Rp1.613.600. Decided ONLY inside `createSubscriptionInvoice` (`owedCodeDiscount` → `codeDiscountFor`), stored on the
  row (`invoices.code_discount_idr` + `discount_code`), PPN (when on) on the DISCOUNTED DPP. List price of any invoice =
  `amount_idr − tax_idr + code_discount_idr`. A cancelled/expired unpaid discounted invoice gives it back; at most one LIVE
  discounted invoice per store (`invoices_one_live_code_discount`). Comped stores never; a deactivated code still honoured.
- **Existing stores** move to the new price from their NEXT invoice; an issued invoice keeps its amount (a pending Rp50.000
  promo invoice issued before the change is still payable at Rp50.000 and is reused, never re-priced).
- **PPN 11% on the subscription is a GLOBAL toggle** — `platform_finance.subscription_ppn_enabled`
  (single row `id=1`, migration `0101`), switched in Super Admin → Pengaturan → **Keuangan**.
  Per-tenant PPN does **not** exist and must not be built.
  - **DEFAULT OFF at launch** (owner ruling): sellers pay the flat DPP — Rp178.500 (ADR 0020; was Rp275.000), no tax line.
  - Flipping it applies to the **next invoice** of every store, new or running. It never rewrites
    an issued invoice.
- `subscriptionCharge(base, ppnEnabled)` (`@tokophi/lib/billing`) is the ONE charge function, and
  **`createSubscriptionInvoice()` (`@tokophi/db/subscription-invoice`) is the ONE invoice creator**
  (Task 8.24, 2026-09-17). It reuses a pending `menunggu` invoice, reads the toggle at creation
  time, submits to the provider with `alCreateOrder` (fee netted — never `create_payment`, where the
  payer transfers `amount + admin` and the exact-amount gate in `pay/callback` would ignore the
  payment), names the store OWNER as payer, and stores BOTH numbers on the row
  (`invoices.amount_idr` = billed total, `invoices.tax_idr` = the PPN actually added, 0 when off).
  Three paths call it and none builds a bill of its own:
  1. billing cron — `apps/admin/app/api/cron/billing/route.ts` (`RENEWAL_CHANNEL = "VABCA"`; it
     used to send `"BCA"`, a bank nickname no provider knows, so no renewal invoice was ever written)
  2. merchant pay flow — `apps/admin/lib/actions/billing.ts` (`createSubscriptionPayment`)
  3. super-admin manual invoice — `apps/super-admin/lib/actions.ts` (`createManualInvoice`)
  Guard: `apps/admin/app/api/cron/billing/route.test.ts` (real Postgres, provider stubbed) — one
  invoice for a `past_due` store, reused on the next tick, none for comped/in-period, promo price
  when the first invoice was never paid; plus a source claim that the cron never calls
  `alCreatePayment` or inserts into `invoices` itself.
- **The faktur renders the STORED `tax_idr`, never a derived one** (`app/faktur/[number]/page.tsx`):
  an invoice billed with the toggle off must not display invented PPN. Display sites
  (`/akun/langganan`, the pay widget) read the same toggle so the number on screen equals the
  number that will be billed.
- Guards: `packages/lib/src/billing.test.ts` → `subscriptionCharge`.

## 2. Order money (buyer → seller / historical platform-custody pre-SOM)

> **Post-SOM update (`ADR 0023` / migration `0135`, active checkout since Dec 2026):** Active stores run under **Seller-Owned Money (Mengantar-only COD + manual transfer / BYOK plugin, Rp0 admin fee)**. Product omset, shipping, and COD fee (`3,33%` incl. PPN) flow through the seller's own Mengantar wallet or direct payment account, so `order_seller_entitlements` computes the gross seller entitlement (`seller_entitlement_idr`; the estimated net after courier tariff, Mengantar COD fee and gateway fee is `net_est_idr`) instead of holding seller product funds in platform custody. The historical pre-SOM calculation below still applies to legacy platform-held/AutoLaris orders already in the ledger.

`calculateOrderFinance` (`@tokophi/lib/order-finance`) is the canonical, immutable calculation; its
output is frozen into `order_financials` at order creation.

**Historical pre-SOM split (retained for legacy orders):**

> **The seller receives GOODS OMSET + GOODS PPN. Shipping fees and payment-admin fees are
> platform money.**

- `omset` = goods after goods-discount (`subtotal − goodsDiscount`).
- Goods PPN (the seller's own `tax_enabled` setting) goes **with the seller** — they remit it.
  - *Inclusive* mode: the sticker price already contains it → it is inside `goods_proceeds_idr`.
  - *Exclusive* mode: charged as a separate line on top → credited to the seller as
    `salesTaxAddedIdr`.
  - Both modes land the seller on the same all-in goods figure.
- `sellerEntitlementIdr = goodsProceeds + salesTaxAdded − sellerShippingDebit` (the debit is the
  merchant-absorbed gap when actual courier cost exceeds what the buyer was charged).
- Shipping charged to the buyer, any shipping margin, the COD fee (+ its VAT), and every gateway
  fee **never** enter seller proceeds — **except the Mengantar case below**.

### 2a. Mengantar Partner Business API orders — shipping is passed THROUGH to the seller (owner O3, 2026-11-05)

Under the Mengantar partner model every store has its own Mengantar seller account, and **the seller's
own Mengantar wallet pays the courier** (`POST /order` debits that wallet; a short wallet leaves the
booking unpaid until the seller presses "Bayar ongkir"). So on an order stamped
`orders.shipping_provider = 'mengantar'`:

- **No TokoΦ ledger debit** at booking: `shipment_bookings.seller_debit_idr = 0`, `platform_margin_idr = 0`,
  no `shipping-order-debit` / `shipping-balance-debit` rows (`apps/admin/lib/mengantar-shipping.ts`). A debit
  would charge the seller twice.
- **The buyer-paid shipping is the seller's money**: `creditSaleForPayment` credits
  goods + added PPN **+ `coalesce(order_financials.shipping_charged_idr, orders.shipping_idr)`**, and the view
  `order_seller_entitlements` carries the same figure as `shipping_pass_through_idr` (0116) inside
  `seller_entitlement_idr`. One expression, two readers — `ledger-credit.test.ts` pins them together.
- What Mengantar charges the seller (its own price / volume discount) is between the seller and Mengantar;
  the difference to what the buyer paid is the seller's, not the platform's.
- **COD travels Mengantar (SOM-8 / ADR 0023):** on Mengantar stores, COD is enabled per store (`store_settings.cod_enabled`) and per courier (`store_settings.cod_couriers`, defaulting to `['spx']`; seller toggles other couriers on/off), bounded by `platform_cod` (kill-switch + cap + province allow-list) and Mengantar's per-route capability (`!unsupported_cod && coverage_cod !== false`). COD cash settles directly into the seller's own Mengantar wallet (never TokoΦ's ledger).
- Historical KiriminAja orders (prior to `SOM-9` / migration `0133` which retired KiriminAja from runtime) and legacy non-Mengantar orders keep the pre-SOM split above: shipping is platform money, and the service delta is debited from the seller.
- A cancelled / returned Mengantar order reverses the WHOLE sale credit (goods + shipping) like any other
  order; whether Mengantar refunds the seller's wallet on cancel is UNVERIFIED (sandbox E2E step 8).

## 3. Payment-admin fee schedule (buyer → platform)

`PAYMENT_FEES` + `CHANNEL_FEE_OVERRIDES` (`@tokophi/lib/payment-fees`). ⚠️ Since 2026-08-24 these
are **ENFORCED in checkout pricing** (server: `/api/public/order`; mirror: `checkout.astro`) — the
old "display only" note is dead.

**Who collects the fee (Task 8.25, decision (a), 2026-09-17): WE do.** `/api/public/order` computes
the fee from this schedule, then bills the PSP via `alCreateOrder` (the `submit` endpoint) for
**`buyerPayableIdr` = order payable + our fee**, which the PSP treats as the grand total. The
provider's own fee (`admin` in its echo) **nets against our settlement** and is never added to what
the shopper pays. Consequences:
- The shopper pays **exactly the number shown at checkout**; the success page and the bill agree.
- `payments.amount_idr` = order payable · `payments.admin_fee` = OUR fee · `payments.total` =
  buyerPayable — all three written by us at insert, none by the provider.
- The paid callback matches `amount` against `payments.total` (or `amount_idr`), both ours.
- **Platform margin on a payment = our fee − the provider's fee.** QRIS is the tight one (ours
  0,7% of omset vs theirs 0,7% of the grand total — see the audit, F2).
- `providerFee` is echoed in the order response as evidence only; `feeMismatch` flags a provider
  grand total that differs from ours (should be impossible on `submit`, logged when it happens).
- Before this, `alCreatePayment` (`create_payment`) let the PROVIDER add its fee on top of our
  order total, so the shopper paid our prediction of their fee — wrong by design whenever the two
  schedules differ.

| Method | Fee | Base |
|---|---|---|
| **COD** | **3%, min Rp2.500**, then **PPN 11% on the fee** (`COD_FEE_RATE` / `COD_FEE_MIN_IDR`, Task 8.29) | goods omset + shipping charged |
| **QRIS** | **0,7%** | goods **omset** (never the payable) |
| **VA BCA** (`VABCA`) | **Rp6.500** flat | — |
| **VA other banks** | **Rp3.000** flat (diturunkan dari Rp3.500 — ruling owner 2026-09-10; `list_payment` menagih akun kita **Rp3.000 `fix`** untuk VABNI/VAPERMATA/VAMANDIRI/VABRI, diukur 2026-09-10, jadi Rp3.500 adalah **kelebihan tagih ke pembeli**, bukan margin) | — |
| E-Wallet | **3,0%** (dinaikkan dari 2,4% — ruling owner 2026-09-09, menyamakan dengan yang ditagih provider: `list_payment` melaporkan OVO 3,0% `persen`, diukur 2026-09-09) | payable |
| Minimarket/retail | Rp4.000 flat | — |

⚠️ **OVO's state (Task 8.30, recorded 2026-09-17):** `platform_payment_channels.OVO` is `enabled = true,
active = true` on production (measured 2026-09-16 by the finance audit, F7) even though it was switched
OFF on 2026-08-31 after two real `rc=68 EXT TIMEOUT` attempts and Task 8.10 (the daytime re-probe)
is still open — the re-enable was never recorded against 8.10. Both remedies are **owner-gated**
(a probe creates a real bill; a disable is a production write), so neither was done by the
2026-09-17 programme: **until 8.10 records a passing daytime probe, treat OVO as an unverified
channel** — the only two real OVO payments on production are the only two `gagal` prepaid attempts.
**Resolved 2026-09-17: the owner ruled "OVO matikan aja, fokusnya VA + QRIS" — OVO is `enabled = false` on production** (audit line in `platform_activity`; Task 8.10 closed without a probe). Live prepaid channels are VA (BCA, BNI, BRI, Mandiri, Permata) and QRIS.

- **`base` is part of a fee's identity.** A pct fee without a declared base is how QRIS was 1% of
  the payable for months. Server passes BOTH candidate bases; the schedule entry decides which is
  read. The client mirror reads `data-fee-base` — neither side may hardcode a denominator.
- **VA is per-BANK via the channel code** (`platform_payment_channels.channel`), so adding a bank
  with its own price is a data edit in `CHANNEL_FEE_OVERRIDES`, not new logic.
- **COD is not in the gateway table**: it changes the ORDER total, so it lives inside
  `calculateOrderFinance` (straight 3% — the old gross-up `×0.03/0.97` is dead).
- **The COD fee has a FLOOR of Rp2.500 before VAT** (Task 8.29, 2026-09-17). KiriminAja's T&C §5
  charges US 3% + PPN 11% with a Rp2.500 minimum, so a straight 3% on a base under Rp83.333 was
  a fee we paid and did not collect (base Rp50.000: shopper 1.500 + 165, courier 2.500 + 275 →
  −Rp1.110 per parcel). `codFeeBeforeVatIdr = max(COD_FEE_MIN_IDR, round(base × COD_FEE_RATE))`;
  `checkout.astro` mirrors it by importing the SAME two constants (no literal rate in the mirror —
  `apps/storefront/src/lib/checkout-cod-floor.test.ts` fails on one). ⚠️ The rate is per COURIER
  at the vendor (J&T Express is 4%); COD is SPX-only today, so ONE rate is honest. Widening COD to
  another courier means a per-courier rate in `order-finance.ts` FIRST, not a `codAllowed` flip.
- **NO TAX-ON-TAX**: the goods PPN line is **outside every fee base**. Fee-ing the PPN would charge
  admin over money that belongs to the state via the seller.
- Fees are shown to the shopper at `/checkout` per selected method; labels stay white-label
  (no PSP/courier brand — ADR 0004).

### Worked example — exclusive-PPN store, COD

Goods (after discount) Rp100.000 · seller PPN 11% exclusive · ongkir Rp20.000:

```
Buyer pays : 100.000 goods + 11.000 PPN + 20.000 ongkir
           + COD fee 3% × (100.000 + 20.000) = 3.600, + PPN 11% atas fee = 396
           = Rp134.996 total
Seller gets: 100.000 + 11.000 = Rp111.000   (remits the 11.000 PPN)
Platform   : 20.000 ongkir (vs courier cost) + 3.600 COD fee (+ remits the 396 fee-PPN)
```

Same store on QRIS: fee = 0,7% × 100.000 = Rp700 (the 11.000 PPN and the ongkir are NOT in the
base). On VA BCA: flat Rp6.500 whatever the amounts.

## 4. The ledger (frozen read-only history — SOM-6a, 2026-12-01)

> **SOM-6a status:** Buyer order money no longer enters a TokoΦ-held ledger (`ledger_entries`),
> new payout requests (`requestPayoutInTenant`) are closed, new payout policy edits (`savePayoutPolicy`)
> are closed, shipping bookings no longer write `shipping-order-debit` / `shipping-balance-debit` /
> reversal entries, and order cancellations/returns no longer create platform `refunds` obligations.
> Existing historic rows in `ledger_entries`, `payouts`, and `refunds` are preserved intact and
> viewable under Seller **Riwayat → Saldo (Riwayat)** (`/saldo`) and Super Admin **Riwayat → Pencairan**
> (`/pencairan`). Terminal compare-and-swap transitions (`payout-transition.ts` and
> `refund-transition.ts`) remain active solely so Super Admin can finish any pre-existing open rows.
> `collectCodOnDelivery` still marks a delivered COD order's payment `berhasil` and
> `orders.financial_status = 'dibayar'`, without writing any `ledger_entries` row.

Historical mechanics (preserved for existing pre-SOM-6a rows):

- `creditSaleForPayment` (now an explicit no-op) previously booked `goods_proceeds_idr + (orders.tax_idr − included_sales_tax_idr)` —
  omset plus the ADDED goods PPN, derived from stored facts, never recomputed. Inclusive stores get
  no add-back (the expression cancels). **LEGACY orders (no `order_financials`) credit
  `greatest(subtotal − discount, 0)` — goods only, from the order's own columns** (0104; the old
  `payments.amount_idr` fallback contained shipping — owner report 2026-08-24 — and existing rows
  were corrected by `ops/tokophi-legacy-credit-correction.sql`). The view uses the same legacy
  expression, so reports and the balance cannot disagree.
- Claw-backs reverse the **sale entry's own amount** (`−l.amount_idr`), so they stay symmetric with
  whatever formula credited it.
- Release/payout rules unchanged (`platform_payout.release_on`, CAS payout transitions).
- ⚠️ **COD remittance gap — the platform fronts the seller's COD cash** (Task 8.29). `collectCodOnDelivery`
  credits the seller at `selesai` (the courier reported delivery), but the courier remits the cash to
  US on its own settlement cycle, days to weeks later. Between those two moments the seller can
  withdraw money the platform has not yet received. The exposure is bounded only by
  `platform_payout.release_on` (a `selesai` release makes it immediate) and the minimum payout
  (`platform_payout.min_payout_idr` — default Rp50.000, **Rp200.000 on production** since the
  operator raised it on 2026-08-24; `PRICING.md` §4 states both) —
  nothing in the schema records when the courier actually settled: **there is no `cod_settled_at`,
  no remittance fact, and no reconciliation against the courier's COD report.** Until one exists,
  treat every `available` rupiah that came from a COD sale as a platform advance, and size the
  minimum payout / release delay against the courier's real settlement lag, not against seller
  convenience.
- Payouts are settled **manually by the Super Admin** (Pencairan → Proses → Tandai lunas). The
  "Tandai lunas" dialog takes an optional **bank-transfer reference**, written in the same CAS
  statement as the status flip. `payouts.note` is keyed by terminal status: `gagal` ⇒ rejection
  reason, `selesai` ⇒ transfer reference; both render on the merchant's `/saldo` Penarikan rows
  (and the CSV export's `Keterangan` column), so both sides can reconcile against the bank statement.
- **A paid PREPAID order that is cancelled or returned owes the BUYER — and that debt has a row
  (`refunds`, migration `0112`, Task 8.31 / audit F12).** `applyOrderStatusChange` writes one
  obligation per `berhasil` non-COD payment (amount = `payments.amount_idr`, the pre-gateway-fee sum
  the buyer paid US; the gateway's admin fee is theirs) in the SAME transaction as the claw-back, so
  the seller's credit cannot be reversed with the buyer's money silently kept. COD never appears here
  (cash at the door; a refused parcel collected nothing). One OPEN row per payment is a partial unique
  index, not a check. **Nothing about a refund touches the ledger**: this money never entered the
  seller's book, so paying it back posts nothing. Settled by hand on Super Admin → Pencairan → *Refund
  ke Pembeli*: `menunggu → diproses → selesai` (transfer reference on `note`) or `→ gagal` (reason
  on `note`, required — with no ledger row to reverse, the reason is the whole record). Each step is
  one compare-and-swap in `apps/super-admin/lib/refund-transition.ts`, the payout lesson applied
  first. The dashboard float card shows *Refund ke pembeli* as its OWN tile beside *Wajib
  ditransfer* — different creditor, never summed — and the seller's order detail shows the state.
  **PAY-RETRY (2026-11-13) adds the second writer, `refundUncreditedPayment` (`lib/ledger-credit.ts`),
  called only by the payment callback after `creditSaleForPayment`:** a collected prepaid payment the
  ledger did NOT credit is owed back — "Pembayaran ganda" when the order's one sale
  (`ledger_one_sale_per_order`) is booked on ANOTHER payment (a shopper paid an old instruction after
  "Bayar ulang" issued a new one), "Dibayar setelah pesanan ditutup" when PAID lands on a `batal`/`retur`
  order (it used to be a log line only). Same amount rule (`amount_idr`), same open-per-payment index,
  plus `not exists` so a callback replayed after the refund was SETTLED cannot reopen it.
- **"Bayar ulang" never re-prices (PAY-RETRY).** A new instruction for the same order copies
  `amount_idr`, `admin_fee` and `total` from the previous attempt — the bill the shopper agreed to at
  checkout — so `orders` money columns, `order_financials` and the ledger are untouched by a retry, and
  a later fee-schedule change does not move an existing order's bill. Same channel only (v1).

## 5. Guards

- `packages/lib/src/order-finance.test.ts` — COD 3%+VAT pin, seller-gets-PPN both modes, no
  tax-on-tax.
- `packages/lib/src/payment-fees.test.ts` — per-bank VA flats, QRIS omset base, base-field
  authority, no negative fee.
- `packages/lib/src/billing.test.ts` — `subscriptionCharge` on/off.
- `apps/admin/lib/ledger-credit.test.ts` — verifies SOM-6a read-only no-ops on `creditSaleForPayment`,
  `settleOrderLedger`, `creditSalesForOrder`, and `refundUncreditedPayment`, plus `collectCodOnDelivery`
  status updates without writing ledger rows (real Postgres).
- `apps/admin/lib/som-ledger-readonly.test.ts` — source-code guard + real-Postgres guard proving no
  order/shipping/payout runtime path inserts into `ledger_entries`, `payouts`, or `refunds`.

**If this file disagrees with the code, the code wins — and this file is a bug. Fix it.**
