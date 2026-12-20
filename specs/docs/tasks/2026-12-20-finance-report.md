# FIN-REPORT-1220 — Seller transaction report (Laporan Transaksi): research spec

> Status: **IMPLEMENTED 2026-12-21** (branch `feat/finance-report`, uncommitted; browser proof pending). Owner decisions in §G.
> Owner direction (2026-12-20, verbatim): "saranku riset dulu sesesui kebutuhan dna mempertahan ikan ini
> reporting, akurat. bukan kita yang mengelola saldo namun seller, termasuk hitungan yang presisi dari segi
> buyer, affiliate, seller, super amdin hanya memantau untuk point ini."
> Earlier: "cukup buat sistem finance yang presisi dan reportingnya dalam transaksi jual beli di dalam tokophi"
> and "penjualan, hpp mungkin, pengiriman, diskon, penambahan, admin, ppn, dll lengkap". Owner pick:
> "Transaction report + CSV".
>
> Principle: **TokoΦ holds no money and keeps no balance.** The report is a precise record of each sale,
> from each party's side. It describes where money went; it never claims to hold it. The code wins over this
> doc; every figure below cites the column it comes from.

## A. Benchmark — what comparable Seller finance reports show

Sources fetched 2026-12-20 are marked ✅. Items from memory or third-party blogs are marked **unverified**.

| Platform | Report | What it shows | Date basis | Transfers to us? |
|---|---|---|---|---|
| Shopify ✅ ([Finance reports](https://help.shopify.com/en/manual/reports-and-analytics/shopify-reports/report-types/default-reports/finances-report)) | Finance summary | Gross sales (price × qty, before discount) → Discounts (line + share of cart discount) → Sales reversals (returns) → **Net sales** → + Shipping charges + Return fees + Taxes = **Total sales**. Payments by gateway (gross, refunds, net). | Sales on **order date**. Returns on the **refund date**. Payments in the period they were captured. | **Yes.** It is the closest model: a sales ledger, not a balance. |
| Shopify ✅ (same page) | Gross profit / COGS | Net sales split **"with cost recorded" / "without cost recorded"**. Only lines with a cost count toward COGS and gross profit. Cost is recorded at the time of sale. | order date | **Yes.** It is the exact pattern for our HPP: unknown cost is never counted as Rp0. |
| Shopify Payments (memory, **unverified**) | Payouts / balance transactions | per-payout deposits, fees, reserve | payout date | **No.** That is custody. We have none. |
| TikTok Shop (third-party blogs [linkmybooks](https://linkmybooks.com/blog/tiktok-shop-transactions-reports), [coupler](https://blog.coupler.io/tiktok-shop-export-data/), **unverified**) | Finance → Statements export (xlsx, ≤90 days) | Order details: statement date, order id, SKU, gross sales, seller discounts, shipping lines, referral fee, **affiliate commission**. Sheets: Net sales / Shipping / Fees / Adjustments / Reserve. | **settlement** date | Partly. The per-order column set and **affiliate commission as its own column** transfer. Settlement dating and the reserve do not, because we settle nothing. |
| Shopee Seller Centre (memory + [bigseller](https://www.bigseller.com/blog/articleDetails/biaya-administrasi-penjual-shopee.3983.htm), **unverified**) | Keuangan → Penghasilan Saya → "Rincian Penghasilan" per order + "Laporan Penghasilan" export | original price, product discount, seller voucher, buyer-paid ongkir, ongkir discounts, admin fee, service fee, order-processing fee (Rp1.250 from 2025-07-20), **total penghasilan** per order. Split "akan dilepas / sudah dilepas". | **release** date | Partly. The per-order "gross → each deduction → what you keep" waterfall transfers. "Dana dilepas" (escrow release) does not, because we hold no escrow. Our equivalent is the **Dana** status (dibayar / COD at the courier / unpaid). |
| Tokopedia Seller (memory, **unverified**) | Saldo/penghasilan | escrow-based, like Shopee | release date | Only the waterfall shape. |

**What we take:**
1. Shopify's order of lines: gross goods → discounts → net goods → + PPN + ongkir + COD fee = what the buyer paid.
2. The marketplace per-order waterfall: what the buyer paid → third-party deductions (courier, Mengantar COD fee, gateway) → what the Seller keeps.
3. Affiliate commission as its own column, as TikTok does it.
4. HPP split into "cost known / cost unknown", as Shopify does it.
5. Dating by **order date (WIB)**, the same day rule the dashboard uses.

**What we do not take:** payouts, reserves, "dana dilepas", balances. A marketplace has these because it holds the money. We do not.

## B. The money map per order, derived from the code

### B.1 Columns, all stored at order time by `/api/public/order` (`apps/admin/app/api/public/order/route.ts`)

| Fact | Column | Written at |
|---|---|---|
| Catalogue goods total, before discount | `orders.subtotal_idr` | route.ts:1025 (schema.ts:971) |
| Goods discount (voucher price cut) | `order_financials.goods_discount_idr` | route.ts:1093 ← `voucherPriceOff` (route.ts:791) |
| Shipping discount (`gratis_ongkir` voucher or automatic free shipping, the larger of the two) | `order_financials.shipping_discount_idr` | route.ts:778 `shipOff`, route.ts:1094 |
| Both discounts combined | `orders.discount_idr` = goods + shipping discount | route.ts:779 |
| List ongkir quoted to the buyer | `orders.shipping_idr` | route.ts:1026 |
| Ongkir charged after discount | `order_financials.shipping_charged_idr` = `shipping_idr − shipping_discount_idr` | order-finance.ts:90 |
| PPN on goods: the whole liability | `orders.tax_idr` | route.ts:1027 (`computeTax` on goods after the voucher, route.ts:784) |
| PPN already inside the sticker price (inclusive mode) | `order_financials.included_sales_tax_idr` | route.ts:1095 |
| **PPN added on top** (exclusive mode). This is the only "penambahan" (addition) in the schema. | derived: `orders.tax_idr − included_sales_tax_idr`; the view column `sales_tax_added_idr` (0135) | — |
| Goods proceeds | `order_financials.goods_proceeds_idr` = `subtotal − goods_discount` | order-finance.ts:89 |
| COD fee, split for tax records | `cod_fee_before_vat_idr` = max(2.500, round(3 % × (goods + ongkir charged))); `cod_fee_vat_idr` = round(11 % × that); `cod_fee_final_idr` = their sum | order-finance.ts:105–111 |
| What the order costs the buyer | `orders.total_idr` = `order_financials.order_payable_idr` = goods proceeds + added PPN + ongkir charged + COD fee | order-finance.ts:112, route.ts:800/1029 |
| What the buyer is asked to pay (the payment instruction) | `payments.amount_idr`, `payments.admin_fee`, `payments.total` | route.ts:1145–1185 (all `admin_fee 0`); a plugin may overwrite them, route.ts:1556–1558 |
| Payment method / provider | `payments.method` (`transfer`, `cod`, `qris`/`va`/…), `payments.provider` (`manual`, `cod`, plugin id) | route.ts:1145–1185 |
| "The" payment of an order | `paid_at desc nulls last, id desc` (the one definition, also used by the view) | 0135 view, lateral `p` |
| Line items | `order_line_items.{variant_id, qty, price_idr, total_idr}`. There is **no cost snapshot**. | route.ts:1104–1113, schema.ts:1169 |
| Current variant cost (HPP) | `product_variants.cost_idr` (nullable, current value) | schema.ts:599 |
| Courier booking | `shipment_bookings.{status, shipping_charged_idr, mg_seller_price_idr, seller_debit_idr (=0 on Mengantar), platform_margin_idr (=0)}` | mengantar-shipping.ts:509–560 |
| Affiliate commission | `affiliate_commissions.{base_idr, commission_idr, status pending/dibayar/batal, eligible_at, paid_at}`, one row per order at most | schema.ts:2025; computed in the order txn (`attachAffiliateCommission`, affiliate-attribution.ts:30) |
| Provider stamp | `orders.shipping_provider` (`mengantar`, or NULL = legacy KiriminAja) | schema.ts:1057 |
| Money arrived | `orders.financial_status = 'dibayar'`. Set by the pay callback (prepaid), `markTransferPaidInTenant` (transfer-payment.ts:114), and `collectCodOnDelivery` at `selesai` (ledger-credit.ts:49) | — |
| Order lifecycle | `orders.status` (`baru/diproses/dikirim/selesai/batal/retur`). Only one writer: `applyOrderStatusChange`. | order-status.ts |

### B.2 The four views of one order (the Mengantar order, the normal case since SOM-9)

**BUYER, what they paid:**
```
goods (subtotal_idr)
− goods discount (goods_discount_idr)
+ PPN added on top (tax_idr − included_sales_tax_idr)      ← "penambahan"
+ ongkir (shipping_idr) − ongkir discount (shipping_discount_idr)
+ COD fee incl. PPN (cod_fee_final_idr), COD only
= orders.total_idr                                         (= order_payable_idr)
+ payment admin fee (payments.admin_fee)                   (Rp0 today; a plugin may set it)
= payments.total                                           (what the instruction asked for)
```

**SELLER, gross (Hak Seller, view `order_seller_entitlements.seller_entitlement_idr`, 0135):**
`goods_proceeds + added PPN − seller_debit (0) + ongkir charged + COD fee` = **`orders.total_idr` exactly** on a
Mengantar order that has `order_financials`. Everything the buyer paid for the order belongs to the Seller.

**THIRD PARTIES take back (estimates, view 0135):**
- Courier tariff `shipping_deduction_est_idr` = the accepted booking's `mg_seller_price_idr`, or else the ongkir the buyer was charged. Prepaid: debited from the Seller's Mengantar saldo at booking. COD: assumed netted from the COD remittance (**unverified**: we do not read Mengantar settlement yet).
- Mengantar COD fee `cod_deduction_est_idr` = the order's own `cod_fee_final_idr` (measured 2026-12-06: 3,33 %, the same rate the buyer paid, so it cancels out).
- Gateway fee = `payments.admin_fee` of the effective payment.
- `net_est_idr` = gross − the three. This is what the Seller keeps before their own costs.

**AFFILIATE, what they earn:** `affiliate_commissions.commission_idr` = Σ lines `line_total × goods_proceeds/subtotal × rate`, floored to whole rupiah (AFFILIATE_SPEC F-A6). It is frozen at order time. `batal`/`retur` sets an unpaid commission to `batal` (affiliate-attribution.ts:108). A `dibayar` commission stays `dibayar` (F-A14). The Seller pays it **outside TokoΦ**. It is never in the ledger.

**SELLER, what they keep (report-only arithmetic, nothing stored):**
```
net_est_idr
− affiliate commission (status pending or dibayar; batal = 0)
− HPP estimate (Σ qty × current product_variants.cost_idr; unknown if any line has no cost)
= gross margin (estimate), shown only when HPP is fully known
```

**Where each rupiah lands (from `payments.method` / `provider`):**

| `payments.method` / provider | Dana tujuan (label) | Who pays the courier |
|---|---|---|
| `transfer` / `manual` | Rekening bank Seller (snapshot `payments.transfer_destination`) | Seller's Mengantar saldo, at booking |
| `qris`/`va`/`ovo`/`gopay`/`dana` / plugin id | Akun pembayaran Seller (plugin) | Seller's Mengantar saldo, at booking |
| `cod` / `cod` | Saldo Mengantar Seller (the courier collects it) | Assumed netted from the COD remittance (**unverified**) |
| no payment row | "—" (it is never invented) | — |

`Mengantar` already appears in Seller copy ("Saldo Mengantar", "Ongkir dibayar dari saldo Mengantar", "Biaya COD Mengantar (perkiraan)"), so it may be used. KiriminAja and AutoLaris must never appear.

### B.3 Reconciliation identities (they will be test-pinned)

For an order **with** `order_financials`:
1. `orders.discount_idr = goods_discount_idr + shipping_discount_idr`
2. `orders.total_idr = (subtotal_idr − goods_discount_idr) + (tax_idr − included_sales_tax_idr) + (shipping_idr − shipping_discount_idr) + cod_fee_final_idr`, and it equals `order_payable_idr`
3. `payments.total = payments.amount_idr + payments.admin_fee` (holds for every row the order route writes. A plugin overwrite is trusted as returned.)
4. On a Mengantar order: `seller_entitlement_idr = orders.total_idr`. Equivalently, **buyer total = Seller gross**, and the third-party take = `gross − net_est`.
5. Report totals = Σ rows, per column.

**Cases where an identity does NOT hold, which the report must label:**

| Case | What breaks | How the report shows it |
|---|---|---|
| **Legacy, no `order_financials`** (orders from before 0094) | No goods/shipping discount split, no included-PPN split, no COD fee split. Entitlement = `subtotal − discount_idr`, and `discount_idr` may contain a shipping discount, so goods can be understated. | Row flag "Data lama". Breakdown columns "—", never 0. Hak Seller from the view (its legacy arm). |
| **KiriminAja / pre-SOM-9 orders** (`shipping_provider IS NULL`, with financials) | Ongkir and the COD fee were platform money then, so `entitlement = goods + added PPN − seller_debit` ≠ total. | Row flag "Pra-Mengantar". Ongkir/COD columns are shown as buyer-paid, but "masuk ke" reads "TokoΦ (riwayat)". |
| **`batal`** | No sale. The commission is voided. Money may have been paid (a prepaid order cancelled after payment), and a refund happens outside TokoΦ with no `refunds` row since SOM-6a. | Visible in the table, Dana = "Batal". Excluded from every collected total. |
| **`retur`** | The goods came back. A COD return collected nothing. A prepaid return may have been refunded outside TokoΦ (unknown to us). Who pays the return shipping is unknown. | Visible, Dana = "Retur". Excluded from collected totals (the same rule as Keuangan's `SALES`, finance.ts:71). |
| **Unpaid VA/transfer** (`financial_status = 'pending'`, not COD) | Nothing has arrived. Cron order-expiry later sets it to `batal`. | Visible, Dana = "Belum dibayar". Excluded from collected totals. |
| **COD in transit** (method `cod`, `financial_status = 'pending'`, status `baru/diproses/dikirim`) | The money is with the courier, not yet collected. | Dana = "COD di kurir". Its own total bucket, not counted as collected. |
| **`refund` / `refund_sebagian`** financial status | No code path writes these since SOM-6a. They exist only on historic rows. | Dana = "Refund (riwayat)". Excluded from collected. |
| **Plugin admin fee > 0** | If a plugin adds a fee on top (`total = amount + admin_fee`), the buyer paid it, yet `net_est_idr` subtracts it from the Seller. See OQ-4. | Its own column, "Biaya admin pembayaran". |

### B.4 KPI definitions for the report (proposed)

Order set **K (collected)** = `o.status not in ('batal','retur') and o.financial_status = 'dibayar'`. This is the same set as `finance.ts` `SALES` + `COLLECTED`, so Ringkasan, Penghasilan and the report agree to the rupiah.
Day = `timezone('Asia/Jakarta', o.placed_at)::date` between `dari` and `sampai` (the `day-bucket.ts` rule).

| KPI | Definition, summed over K |
|---|---|
| Penjualan kotor (barang) | `subtotal_idr` |
| Diskon barang / Diskon ongkir | `f.goods_discount_idr` / `f.shipping_discount_idr` (legacy: `orders.discount_idr` in one "Diskon (data lama)" figure) |
| PPN | `tax_idr`, split "termasuk harga" (`included_sales_tax_idr`) and "ditambahkan" (`tax_idr − included`) |
| Ongkir dibebankan | `coalesce(f.shipping_charged_idr, o.shipping_idr)` (= view `shipping_charged_idr`) |
| Biaya COD (dibayar pembeli) | `f.cod_fee_final_idr` |
| Total dibayar pembeli | `orders.total_idr` (+ `payments.admin_fee` shown separately) |
| **Hak Seller (omzet)** | `e.seller_entitlement_idr`, the same figure as Keuangan "Omzet" |
| Potongan pihak ketiga (perkiraan) | `e.shipping_deduction_est_idr + e.cod_deduction_est_idr + payments.admin_fee` |
| Hasil bersih (perkiraan) | `e.net_est_idr` |
| Komisi affiliate | `ac.commission_idr` where `ac.status <> 'batal'`, split "sudah dibayar / belum" |
| HPP (estimasi dari harga modal saat ini) | Σ `qty × v.cost_idr` over orders where **every** line has a cost. The "with / without cost recorded" split is reported as two counts. |
| Margin kotor (perkiraan) | `net_est − komisi − HPP`, only over orders with full HPP. Its own order count. |
| Per payment method / per Dana tujuan | the same figures grouped by `payments.method` / the mapping in B.2 |
| Side totals (not K) | "COD di kurir" Σ total, "Belum dibayar" Σ total, "Batal/Retur" count. Each is labelled with its own set. |

⚠️ **The Dashboard does NOT use set K.** `getDailyStats` sums the entitlement over `status <> 'batal'` (analytics.ts:170). That set includes unpaid orders and `retur`. So "Hak Seller in the report = the dashboard" is false by construction for any range that holds an unpaid or `retur` order. See OQ-1.

## C. Super Admin monitor (design only, read-only, no implementation now)

The platform **sees**. It never acts on Seller money: there is no balance, no payout, and no "mark paid".

| Figure | Definition | Per store + platform total |
|---|---|---|
| GMV dipesan | Σ `total_idr`, `status <> 'batal'`, demo excluded. This is the current `apps/super-admin/lib/data.ts:109/265` definition. Keep the name, and add the two below beside it. | ✓ |
| GMV terkumpul | Σ `total_idr` over set K | ✓ |
| COD di kurir | Σ `total_idr`, method `cod`, `financial_status='pending'`, status `baru/diproses/dikirim` | ✓ |
| Belum dibayar (prepaid) | Σ `total_idr`, non-COD, `pending`, status `baru` | ✓ |
| Retur rate COD | count `retur` / count of COD orders that reached `dikirim` | ✓ |
| Komisi affiliate | Σ `commission_idr` by state: ditahan (pending, not eligible) / siap dibayar (pending + eligible) / dibayar. **Owed by the Seller to the affiliate. Not platform money.** | ✓ |
| Data health | orders without `order_financials` after 0094; orders where identity B.3#2 fails; Mengantar orders where `entitlement ≠ total` | ✓ (an alert list, not a button) |

Rules: owner-pool read (Super Admin has no tenant), `platformRouteGate` floor `support`, no mutating action on the screen, copy "dipantau" and never "saldo". It is built by the engineer who owns `apps/super-admin`, after Saldo removal lands.

## D. Open questions for the owner (each with a recommended default)

| # | Question | Recommended default |
|---|---|---|
| OQ-1 | Dashboard "Penjualan" counts unpaid and `retur` orders (`status <> 'batal'`). Keuangan counts only collected money. Should the Dashboard switch to the collected set? | **Keep both, labelled.** The report shows set K and a second line "Termasuk belum dibayar: Rp…", which reconciles to the Dashboard total. Changing the Dashboard is a separate decision. |
| OQ-2 | HPP uses the **current** modal price (there is no snapshot). Should we add a cost snapshot? | **Yes, as a follow-up migration:** add `order_line_items.unit_cost_idr money NULL`, written in the order txn from `product_variants.cost_idr`, with `comment on column`. Old rows stay NULL and fall back to the "estimasi" label. Until then the UI says "HPP (estimasi dari harga modal saat ini)". |
| OQ-3 | On a COD `retur`, who pays the return ongkir, and does Mengantar charge the outbound tariff anyway? | **Show it as unknown** ("—"). Read it from Mengantar settlement when that integration exists. Do not estimate it. |
| OQ-4 | If a payment plugin ever adds an admin fee on top of the total, is it the buyer's cost (pass-through) or the Seller's? Today it is Rp0, yet the view subtracts it from the Seller. | **Treat it as the Seller's cost** (the gateway bills the Seller's account) and show it as its own column. Revisit when a plugin with a fee ships. |
| OQ-5 | Affiliate commission: deduct it in "Margin kotor" even while it is `pending` (not yet paid)? | **Yes, deduct it when it is `pending` or `dibayar`.** It is owed once the order stands. A `batal` commission = 0. |
| OQ-6 | Date basis: order date (like Shopify and the Dashboard) or payment/collection date (like the marketplaces)? | **Order date (WIB).** A "Tanggal dibayar" column goes in the CSV for anyone reconciling a bank statement. |
| OQ-7 | Should KiriminAja-era (pre-SOM-9) and legacy rows appear at all? | **Yes, flagged** ("Pra-Mengantar" / "Data lama"), with "—" where a split is missing. Hiding them would make the totals disagree with Penghasilan. |

## E. Implementation plan (after the go-ahead, unchanged in scope)

`apps/admin/lib/data/finance-report.ts` (one read module, `withCurrentTenant`, the seam `financeReportRows(db, span, page)`), a page at
`app/(admin)/keuangan/laporan/` + a client table, and an `export/route.ts` CSV. The CSV reuses `csvCell` from
`lib/affiliate-commission-csv.ts`: RFC-4180, BOM, `'` prefix against formula injection, integer IDR, WIB dates.
It is gated by the same requirement as other Keuangan reads. Today the `/keuangan` pages check no capability and rely on session + RLS; the report will match that, and no new capability will be added. `pickSpan` will be
extracted from `keuangan/penghasilan/page.tsx` into a shared module so both pages use the same parser. DB test patterned on
`finance-collected.test.ts` asserting the B.3 identities, set-K exclusions, unknown HPP, and tenant isolation.

## F. Contradictions found in code vs docs/brief

1. `order-finance.ts` comment: "Inclusive sales tax is removed from seller proceeds". The code does **not** remove it: `goodsProceedsIdr = subtotal − goodsDiscount` (order-finance.ts:89), and inclusive PPN stays inside the proceeds. FINANCE.md §2 says "inside `goods_proceeds_idr`". FINANCE.md is right and the code comment is wrong.
2. The brief asked that the report's Hak Seller equal `getDailyStats`. Those are different order sets (see B.4 ⚠️ / OQ-1).
3. FINANCE.md §2 post-SOM note (line 81) calls `net_est_idr` the "gross seller entitlement". It is the net estimate, and `seller_entitlement_idr` is the gross.
4. Brief: "find the capability used by keuangan reads". There is none. `/keuangan` and `/keuangan/penghasilan` call no `requireCapability`. Reads rely on session + RLS, and the RBAC matrix has no read capability except `chat:read`.

## G. Owner decisions (2026-12-20) and what was built

| # | Decision | Built |
|---|---|---|
| OQ-1 | Keep both sets. The Dashboard stays order-based and gains one labelled line. | `dailyStatsRows` (still the only producer) also returns `uncollected` per day: Σ entitlement where `financial_status <> 'dibayar' or status = 'retur'`, over the same rows. `getSummary().uncollectedSales` feeds the chart note "Termasuk belum dibayar/retur: Rp…". The label names retur too, because a paid-then-returned order is in the Dashboard figure and not in Keuangan's. Dashboard − that line = Keuangan/Laporan Hak Seller (test-pinned). |
| OQ-2 | Snapshot the cost. | Migration `0143_order_line_unit_cost` adds `order_line_items.unit_cost_idr bigint NULL` (hand-written, idempotent, commented, no backfill). `/api/public/order` writes it from the same `product_variants` row that prices the line. That read happens before the txn, like the price; the insert is in the order txn. HPP = Σ qty × coalesce(snapshot, current cost). Any fallback marks the order "estimasi". Any line with neither cost, or an order with no lines, gives "—". |
| OQ-3 | Return ongkir is "—" until Mengantar settlement is read. | Stated under the KPI tiles. No column was invented. |
| OQ-4 | The plugin admin fee is the Seller's cost. | It has its own column and counts in "Potongan". |
| OQ-5 | Margin deducts commissions in `pending` + `dibayar`; `batal` = 0. | `commissionOwed`. |
| OQ-6 | Rows are dated by order date (WIB). | `dayOf(placed_at)`. The CSV has an extra "Tanggal dibayar (WIB)" column. |
| OQ-7 | Old and KiriminAja-era orders are shown, flagged. | They carry the badge "Data lama" / "Pra-Mengantar", with "—" where a split is missing. |

**Documented contradictions**
- **F1:** the Dashboard set ≠ the Keuangan set. They are reconciled through OQ-1.
- **F2:** there is no read capability for finance. `/keuangan`, `/keuangan/penghasilan`, `/keuangan/laporan` and its export are gated by the Seller session + RLS only, so any store role that can sign in can read them. **Follow-up:** a `finance:read` capability, classified in `rbac-census.test.ts` and checked on all four. This was deliberately not added here.

**Fixed contradictions**
- The `order-finance.ts` comment about inclusive PPN.
- FINANCE.md §2 calling `net_est_idr` "gross".

**Files**
- `lib/data/finance-report.ts`: the SQL seam `financeReportRows(db, storeId, span)`.
- `lib/data/finance-report-model.ts`: the pure `toReportRow` / `summarize`.
- `lib/finance-report-csv.ts`: the encoder, reusing `csvCell`.
- `lib/day-span.ts`: the shared `pickSpan`.
- `app/(admin)/keuangan/laporan/{page,period-picker}.tsx` and `export/route.ts`.

**Tests**
- `lib/data/finance-report.test.ts`
- `lib/finance-report-csv.test.ts`
- `app/api/public/order/line-cost.test.ts`
