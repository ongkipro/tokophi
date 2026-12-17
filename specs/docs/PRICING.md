# PRICING — kartu harga TokoΦ (langganan, biaya admin pembayaran, pencairan)

> **Kartu harga, bukan mesin.** Angka di sini berlaku per **2026-12-18** (pasca-`ADR 0023` & migrasi
> `0128`–`0137` Seller-Owned Money); **mekanik, enforcement, dan kebenaran kanonik ada di
> [`FINANCE.md`](./FINANCE.md) + kode + test-nya** (`packages/lib/src/billing.ts` ·
> `payment-fees.ts` · `order-finance.ts` · `apps/admin/lib/ledger-credit.ts`). Kalau dokumen ini
> dan kode berbeda, kode menang dan dokumen ini bug — perbaiki. Mengubah HARGA = edit kode+test dulu
> (FINANCE.md §5 menyebut guard-nya), baru angka di sini mengikuti.

## 1. Langganan platform (seller → TokoΦ)

Satu paket, semua fitur. Harga adalah **DPP (belum termasuk PPN)**.

| Fase | Harga |
|---|---|
| Trial | **3 hari** gratis |
| Bulanan | **Rp178.500/bulan** sejak tagihan pertama (promo bulan pertama Rp50.000 DIHAPUS — ADR 0020) |
| Tahunan | **Rp1.713.600** = bulanan × 12 − 20% (setara Rp142.800/bulan; 13 bulan bila dibayar langsung dari trial) |
| Kode daftar / referral | potongan per kode (default Rp100.000) untuk tagihan langganan **pertama yang lunas**, sekali: bulanan Rp78.500, tahunan Rp1.613.600 |

- **PPN 11% langganan = toggle GLOBAL** (Super Admin → Pengaturan → Keuangan), **default OFF** saat
  launch — seller membayar DPP flat tanpa baris pajak. Saat ON, berlaku mulai invoice BERIKUTNYA;
  invoice yang sudah terbit tidak pernah ditulis ulang. PPN per-tenant tidak ada dan tidak dibangun.
- **VIP (`stores.comped`)** = bebas biaya langganan, keputusan Super Admin per toko.

## 2. Biaya pembayaran & COD di checkout (pembeli)

Sejak **Seller-Owned Money (`ADR 0023`, `SOM-1` s.d. `SOM-10`)**, toko aktif **tidak lagi memakai AutoLaris platform** untuk checkout pesanan. Pembayaran prabayar memakai **transfer bank langsung ke rekening seller** (`payments.method = 'transfer'`, bawaan bila rekening toko sudah lengkap, `0128`) atau **plugin AutoLaris BYOK** milik seller sendiri (`/plugin`), keduanya tanpa biaya admin platform TokoΦ (**Rp0**).

| Metode (aktif) | Biaya di checkout | Aliran dana & catatan |
|---|---|---|
| **Transfer bank manual** | **Rp0** | Langsung ke rekening bank milik seller (`payments.transfer_destination`); seller konfirmasi manual |
| **Plugin AutoLaris BYOK** | **Rp0** fee platform | Diproses dengan kredensial AutoLaris milik seller sendiri (`/plugin`, `SOM-4`) |
| **COD (Mengantar-only, `SOM-8`)** | **3,33 % termasuk PPN** (**min. Rp2.775**; 3% × 1,11) | Basis: **omset barang + ongkir yang ditagih** (`order-finance.ts`). Dana masuk dompet Mengantar seller & dipotong langsung oleh Mengantar |

- **Basis biaya COD** — PPN barang milik seller **tidak pernah** masuk basis biaya (`order-finance.ts`). Angka `3,33 %` tampil ke pembeli dan menjadi pass-through yang cocok persis dengan potongan biaya COD Mengantar (`0135`).
- Label metode pembayaran & kurir di storefront tetap generik/white-label kecuali penyebutan koneksi akun Mengantar di sisi seller (`ADR 0004` addendum, `ADR 0018`, `ADR 0023`).
- **Arsip historis pra-SOM (pesanan lama AutoLaris/KiriminAja platform-held):** pesanan sebelum transisi `SOM-5`/`SOM-6a` mencatat biaya admin platform pada QRIS `0,7%` (basis omset barang), VA BCA `Rp6.500`, VA bank lain `Rp3.000`, E-Wallet `3,0%`, dan Minimarket `Rp4.000` (`payment-fees.ts`). Kanal checkout platform tersebut tidak lagi dipakai untuk pesanan baru.

## 3. Pembagian uang satu pesanan (Seller-Owned Money, `0135`)

> **Pesanan aktif (Mengantar / transfer / BYOK):** TokoΦ **tidak menahan kas penjualan produk**.
> Seluruh omzet penjualan dan COD dimiliki seller (`ADR 0023`, migrasi `0135` `order_seller_entitlements`).

- **Hak Seller kotor (pesanan Mengantar `0135`):** `omset barang + PPN barang + ongkir + biaya COD pass-through (3,33% incl. PPN)` — semuanya masuk ke dompet Mengantar seller.
- **Potongan estimasi Mengantar (`0135`):** `shipping_deduction_est_idr` (`mg_seller_price_idr` booking, atau ongkir checkout bila belum ada booking) + `cod_deduction_est_idr` (biaya COD 3,33% yang sama), sehingga **estimasi bersih seller** (`net_est_idr`) = `omzet kotor − potongan kurir − biaya COD − biaya admin plugin`.
- **Pendapatan platform dari Mengantar:** bagi hasil partner (`platform_mengantar_shares`, migrasi `0130`, dicatat terpisah pada level partner/estimasi di Super Admin) dan langganan TokoΦ (§1) — bukan pemegang dana order.
- **Pesanan historis pra-SOM (KiriminAja / AutoLaris platform-held):** mempertahankan rumus lama `omset (subtotal − diskon) + PPN barang − debit selisih ongkir` (`FINANCE.md` §2).

## 4. Pencairan dana & pengembalian (historical frozen, `SOM-6a`)

> **Dibekukan (`SOM-6a`, `ADR 0023`):** untuk toko aktif di atas Seller-Owned Money, kasir kustodian platform (`ledger_entries`, `/saldo` Seller, `/pencairan` Super Admin, dan antrean `refunds`) berstatus **read-only / arsip historis** dan tidak menerima kredit order baru maupun penarikan dana baru. Seller menarik dana COD langsung dari akun Mengantar miliknya, dan memproses refund langsung dari rekening/AutoLaris miliknya.

| Aturan historis (arsip saldo pra-SOM) | Nilai |
|---|---|
| Minimum penarikan (historis) | **default Rp50.000** (`platform_payout.min_payout_idr`; pernah diset **Rp200.000** pada masa kustodian pra-SOM) |
| Status ledger/pencairan kini | **Frozen read-only (`SOM-6a`)** — hanya menampilkan riwayat transaksi & saldo lama yang belum nol |
| Biaya pencairan | **Tidak ada** (`Rp0`) |

## 5. Sumber kebenaran per angka

| Angka | Kode yang meng-enforce | Guard |
|---|---|---|
| Langganan + PPN toggle (`ADR 0020`) | `billing.ts` `subscriptionCharge` | `billing.test.ts` |
| Fee COD `3,33%` incl. PPN (`min. Rp2.775`) | `order-finance.ts` `calculateOrderFinance` | `order-finance.test.ts` |
| Arsip fee QRIS/VA/e-wallet/retail (pra-SOM) | `payment-fees.ts` (`PAYMENT_FEES`, `CHANNEL_FEE_OVERRIDES`) | `payment-fees.test.ts` |
| Hak seller kotor/bersih (`0135`) & historis | view `order_seller_entitlements` (`0135`) + `ledger-credit.ts` | ledger & order-finance suites |
| Bagi hasil partner Mengantar (`0130`) | `platform_mengantar_shares` + `shipment_bookings.mg_*` | Mengantar & booking tests |
| Pencairan historis (`SOM-6a` frozen) | `platform_payout` + read-only `/saldo` & `/pencairan` | `payout-transition.test.ts` |
