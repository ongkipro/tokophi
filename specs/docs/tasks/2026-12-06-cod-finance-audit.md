# COD-FIN-1206 — COD cleanup + Seller money audit

Owner 2026-12-06: "lanjut bersih-bersih dan merapikan COD, juga cek perhitungan keuangan di seller admin,
review, dan audit juga sempurnakan". Two read-only audit agents (COD; Seller money), every P0 re-verified
by the main session against code + aggregate SQL on the local production copy before fixing.
Branch `fix/cod-finance-1206`. No migration, no data change.

## Fixed

| # | Finding | Evidence | Fix | Guard |
|---|---|---|---|---|
| F1 | **COD fee preview ≠ bill with free shipping** — checkout mirror used the LIST ongkir, the engine the CHARGED ongkir | Rp300.000 goods + Rp25.000 ongkir waived: preview Rp9.750 + Rp1.073, bill Rp9.000 + Rp990 | `codCharges()` subtracts `shipWaived(ship)` | `checkout-cod-floor.test.ts` behaviour case; red on the old formula |
| F2 | **Topbar chip showed the frozen ledger as live money** ("Saldo tersedia", tooltip "Dalam proses") | Demo: available 18.766.000 can't be withdrawn (payouts closed), pending 22.511.000 can never settle (`settleOrderLedger` no-op) | "Riwayat saldo", no "Dalam proses", chip only when the store has ledger rows | browser: aria-label "Riwayat saldo Rp 18.766.000" |
| F3 | "Dana … dilepas ke Saldo" on Tandai selesai | Nothing is released since SOM-6a | sentence removed (list + detail confirm) | — |
| F4 | Keuangan / Penghasilan "Dana dalam proses / Belum dilepas … ditahan sampai N pesanan selesai" | Ledger pending 22.511.000 over 70 orders vs `heldOrders` 76 live orders — two populations | cards relabelled "(riwayat)", past-tense hint, `heldOrders` no longer shown | browser |
| F5 | Dashboard "Uang tertahan … kirim untuk mencairkannya" summed `total_idr` | 41 orders: total 14.482.055 vs Hak Seller 13.911.000 (ongkir + COD fee) | sums the entitlement view; "nilai barang di N pesanan yang siap dikirim", neutral style | browser: Rp 13.911.000 |
| F6 | Sales-tile note said "termasuk ongkir & biaya COD" | view 69.221.000 vs total − tax 72.909.546 (all-time, demo) | note states what the view sums | — |
| F7 | Order-detail "Hak Seller" had its own formula (fallback `o.total`) | 169 of 219 demo orders disagreed with Keuangan; snapshot Mengantar order 45.000 vs view 50.700 | reads `order_seller_entitlements` | browser: PHI-555925447U5H Rp 50.700 = view |
| F8 | Reconciliation would flag every collected post-SOM-6a order (no ledger rows by design) | latent (0 today) | ledger clause only for orders that HAVE ledger rows (list + detail) | `daily-stats.test.ts` new DB case; red on the old clause |
| F9 | Booking dialog / Rekonsiliasi card described KiriminAja ("dipotong dari hasil pesanan", "margin pengiriman TokoΦ") | Mengantar bookings: debit 0, margin 0 | Mengantar wording; margin/debit/ledger rows only when non-zero (history) | — |
| F10 | Checkout hint "COD hanya untuk pengiriman SPX" | stores enable other COD couriers since SOM-8 | courier-neutral wording | — |
| F11 | Landing: COD cap "dihitung dari nilai barang ditambah ongkir" | server checks the TOTAL incl. COD fee + PPN | copy corrected | — |
| F12 | Panduan: "TokoΦ Kirim … mode uji, belum ada kurir yang datang" (3 pages), Same Day/Next Day/Kargo groups, Ninja Xpress, "biaya COD mengikuti tarif kurir", wrong error string | production `MENGANTAR_ENV=production`; fee is 3 % min Rp2.500 + PPN 11 % | pages updated, glossary entry rewritten | docs build |
| F13 | AGENTS.md / rules / analytics header said revenue = `total_idr − tax_idr` | view since 0104 | corrected | agents-md-size |

## Not fixed — needs a decision or a separate PR

| # | Item | Why not now |
|---|---|---|
| D1 | **Should Hak Seller include the COD fee?** Under SOM-8 the COD cash incl. the fee lands in the seller's Mengantar wallet, but the view treats the fee as platform money. | Owner policy: is the 3 % + PPN the seller's revenue (Mengantar then charges its own `codFee`) or a pass-through? Decide, then change view + FINANCE.md together. |
| D2 | Existing COD orders become unbookable if the seller later turns COD or a courier off (`orderRates` re-applies today's policy) | Behaviour change on the booking path; needs a sandbox run |
| D3 | Checkout quotes without `COD_AMOUNT`, the order re-quote sends it; dead `COD_REQUOTE` machinery in `checkout.astro` | Checkout is the money path; needs Mengantar sandbox evidence that the answer differs before rewiring |
| D4 | Dead COD policy branch (`cod-policy.ts` legacy `codAllowed`, `allows()`, `cod.ts` re-exports) and Super Admin `saveCodAllowed` switch that drives nothing | Safe but wide refactor + test rewrite; belongs to SHIP-CONFIG-1204 (one Pengiriman menu) |
| D5 | COD cap/provinces repeated as literals in landing `offer.ts` and Panduan; no Super Admin editor | Single-source with SHIP-CONFIG-1204's "Kurir & COD" tab |
| D6 | Jasa Kirim still groups by KiriminAja speed classes and shows the per-service `codAllowed` badge | SHIP-CONFIG-1204 |
| ~~D7~~ | Analitik product/category revenue is before the order-level discount | **Fixed 2026-12-10**: both cards say "Harga barang sebelum diskon voucher pesanan" (`topbar-balance.test.ts`) |
| ~~D8~~ | `topbar.ts` re-implements `getBalance()` | **Fixed 2026-12-10**: topbar calls `getBalance()` (now also returns `entries` for the history chip); no `ledger_entries` query left in `topbar.ts` (`topbar-balance.test.ts`) |

## Verified facts (local production copy, 2026-12-06)

`platform_cod` on, cap Rp2.000.000, 6 provinces; 1 of 17 stores has COD on (connected Mengantar);
31 COD orders, 29 historic without `order_financials`, 2 with `total_idr = order_payable_idr`;
COD amount sent to Mengantar = `orders.total_idr` (fee + PPN included) — correct.
