# TokoΦ — Review Sistem Menyeluruh & Analisis Kebutuhan (2026-12-02)

> **Status: 📝 DRAFT — MENUNGGU REVIEW ULANG OWNER.** Dicatat 2026-12-02 atas permintaan owner ("catat ke doc md, dan biarkan nanti di review ulang"). Belum ada temuan/rekomendasi di sini yang menjadi keputusan atau task aktif; jangan dieksekusi sebelum ditinjau. Checklist review di bagian paling bawah ("Catatan Review Ulang").
>
> **Cakupan:** Keseluruhan arsitektur & infrastruktur · Dashboard Admin (**Seller** `apps/admin` & **Super Admin** `apps/super-admin`) · User Pembeli (**Storefront** `apps/storefront`, Public API, **Akun TokoΦ** `apps/account`) · Sistem **Affiliate** (`apps/affiliate` + lintas surface).  
> **Baseline kode:** `main` @ `5a3a92e4` (2026-12-02, setelah merge PR #521–#527: SOM Wave A–D2, UI-UNIFY 5a/6/7, REV-1130 P2 polish).  
> **Metode:** Audit read-only langsung ke source code, schema/migrasi, `docker-compose.coolify.yml`, `PAGE_MAP.md`, ADRs (`0016`–`0023`), dan `BUILD-LOG.md`. Kode dan log eksekusi menjadi sumber kebenaran di atas dokumen yang usang; temuan yang bersumber dari dokumen lama atau belum dijalankan di runtime ditandai eksplisit.

---

## Ringkasan Eksekutif

TokoΦ secara fondasi teknis **sudah matang dan melampaui tahap prototipe**: monorepo 7 aplikasi + 4 paket, **100 tabel PostgreSQL**, **133 migrasi (`0000`–`0132`)**, isolasi multi-tenant RLS dua-pool (`tokophi_app` vs `tokophi_platform`), 123 halaman & 42 endpoint terpetakan otomatis (`PAGE_MAP.md`), serta rangkaian uji terakhir tercatat **292/292 file (2.637 tes hijau, 0 lint error, CI 7/7 hijau)**.

Per **2026-12-01/02**, arsitektur bisnis TokoΦ baru saja melewati pivot besar **Seller-Owned Money (ADR 0023 / SOM)**:
- **Pengiriman:** 100% **Mengantar** per akun seller masing-masing (KiriminAja runtime sudah dihapus di SOM-9 / migrasi `0132`; origin produksi `https://app.mengantar.com` terverifikasi live pada 2026-12-01; COD Mengantar terbuka untuk semua kurir dengan default SPX).
- **Pembayaran & Uang:** Kunci AutoLaris platform sudah dicabut dari alur order pembeli (SOM-5) dan hanya dipakai untuk **tagihan langganan TokoΦ**. Pembeli membayar via **Transfer Bank langsung ke rekening seller** (SOM-1) atau **COD Mengantar** (uang masuk dompet Mengantar seller). Ledger, `/saldo`, `/pencairan`, dan antrean refund platform kini **beku read-only** (SOM-6a).

### Skor Kematangan & Status per Domain

| Domain | Surface / App | Status Saat Ini | Kekuatan Utama | Gap Terbesar |
|---|---|---|---|---|
| **Arsitektur & Infra** | Monorepo, DB, Compose, Cloudflare | 🟢 Solid (single-VPS) | RLS dua-pool, enkripsi AES-GCM, backup lokal + R2 immutable (teruji restore), 7-service watchdog | Tidak ada alerting off-box (uptime cron GH jalan tiap 5–9 jam), belum ada email/WA provider, upload masih volume Docker lokal, UU PDP masih draft |
| **Dashboard Seller** | `apps/admin` (59 hal, 21 API) | 🟢 Kuat di inti, 🟡 ada fitur setengah jadi | Order state machine, Mengantar + bulk resi/label, transfer `Tandai lunas`, CAS stok varian, RBAC 6 role/19 cap, CAPI dedup, **plugin AutoLaris BYOK (SOM-4, PR #528)** | SOM-4 belum terbukti dengan pembayaran nyata, Notifikasi palsu (O-22), CRM masih terkunci demo/seed, tidak ada order manual (`/pesanan/baru`), tidak ada media picker/reorder, tabel mobile & limit 50/300 |
| **Super Admin** | `apps/super-admin` (15 hal, 2 API) | 🟢 Sangat terstruktur | Rank re-read DB tiap request, impersonation 1× grant, audit trail bernamakan operator (O-02), UI semantic token 0 raw palette (5a), hub `/pengiriman` | Sync Pengaturan bisa menimpa flag (O-21), limit 50 toko tanpa paginasi, inkonsistensi tampilan tombol per rank (O-18), belum ada mailer untuk pengingat bayar |
| **User Pembeli — Storefront** | `apps/storefront` (19 hal, 11 API) | 🟢 Checkout cepat, 🔴 lemah pasca-beli | HTML-first Astro, ongkir live Mengantar, validasi ID `novalidate`, cart recovery WA, COD funnel `/lp` & `/promo` | **Tidak ada halaman publik "Cek Status / Cek Resi"**, tidak ada upload bukti transfer, tidak ada konfirmasi order (email/WA), tidak ada submit ulasan/wishlist |
| **User Pembeli — Akun TokoΦ** | `apps/account` (11 hal, 5 API) | ⚪ Terbangun, **DORMANT (503)** | Consent eksplisit per toko, HMAC claim token 30 hari, zero auto-match email/HP, session per-device, penutupan akun bersih | Belum aktif di produksi (butuh Google OAuth + `ACCOUNT_CLAIM_SECRET` + persetujuan UU PDP), tidak ada saved address/autofill, tidak ada ekspor data UU PDP, tidak ada login non-Google |
| **Sistem Affiliate** | `apps/affiliate` (10 hal, 2 API) + Seller/SA/SF | 🟢 **LIVE** (v1.1) | Akun mandiri (`affiliate.tokophi.com`), atribusi `?ref=` (30h) + kode + `/lp`, hold period + CSV export, proteksi PII masking | Tidak ada self-service reset password, tidak ada analitik klik/konversi, F-A17 erasure & F-A14 paid-then-returned belum dibuat, self-referral mudah dibypass (HP tanpa OTP), limit 200/300 baris |

### 5 Blocker / Keputusan Owner Paling Mendesak

0. **🔴 BARU (review ulang 2026-12-02): checkout 9 toko aktif tidak bisa menghitung ongkir di produksi.** Sejak SOM-9, Mengantar adalah satu-satunya jalur kirim, tapi akun Mengantar 9 toko itu masih `pending` menunggu persetujuan pemiliknya (`awaiting_consent`). Hanya toko demo yang `connected`. Booking Mengantar nyata di produksi: 0. Solusinya: pemilik toko menekan "Hubungkan Mengantar" sendiri, bukan diubah lewat kode atau SQL. Lihat "Hasil Review — Produksi: booking Mengantar & 9 akun `pending`".
1. **Go-live SOM-4 (AutoLaris BYOK Plugin):** *(direvisi saat review ulang, lihat "Hasil Review — SOM-4")* Plugin sudah di-merge **dan terdeploy** (PR #528, image `5076a47b` jalan di produksi), tetapi belum ada bukti satu pembayaran sandbox/nyata per channel dengan kunci toko uji (acceptance `PAYMENT_PLUGIN_SPEC.md` §8) dan belum ada jawaban AutoLaris atas §5.3 (1 akun/seller, `callback_url` per transaksi dihormati, fee per akun).
2. **Mekanisme Partner Share Mengantar & Legal (ADR 0023):** Perlu kepastian tertulis dari Mengantar soal cara pencairan share (rebate periodik vs diskon akun seller) + 1 transaksi nyata SPX & SPX-COD di produksi untuk menutup gerbang SOM-8/SOM-9 secara penuh.
3. **Alerting Off-Box & Billing Guard (R-20 / BACKUP-OWNER step 3):** Memilih monitor eksternal (UptimeRobot / healthchecks.io) + `BACKUP_HEARTBEAT_URL` + alert saldo Vultr agar insiden outage 70 jam (Sep 2026) tidak terulang.
4. **Aktivasi Akun TokoΦ (`BUYER-ACCOUNT-ENABLE`) & UU PDP:** Menyetujui teks privasi di `PRIVACY-COMPLIANCE.md`, menetapkan retensi `buyer_sessions`, dan mengisi kredensial Google OAuth di Coolify — atau membangun halaman publik **Cek Resi/Pesanan** untuk pembeli guest terlebih dahulu.
5. **Keputusan Produk Terbuka (`D1`–`D6` & `OD-A1`/`OD-A6`):** Model Diskon Terjadwal (`D1`), Halaman SEO (`D2`), Kategori Otomatis (`D3`), tampilan role & mobile Super Admin (`D4`), master switch pixel vs CAPI (`D5`), aturan `paid-then-returned` Affiliate (`OD-A1`).

---

## Bagian 1 — Review Keseluruhan Sistem

### 1.1 Peta Monorepo & Topologi Runtime

| Komponen | Stack | Host / Peran | Status Produksi |
|---|---|---|---|
| `apps/admin` | Next.js ≥16 (App Router) | `app.tokophi.com` — Dashboard Seller, `/api/public/**`, `/api/cron/**` | 🟢 Live |
| `apps/super-admin` | Next.js ≥16 | `rich.tokophi.com` — Control plane lintas tenant | 🟢 Live |
| `apps/storefront` | Astro 7 SSR (Node) | `toko.tokophi.com`, `<slug>.tokophi.id`, custom domains (Host-resolved, ADR 0009) | 🟢 Live |
| `apps/landing` | Astro 7 (static, tanpa DB) | `tokophi.com` / `www` | 🟢 Live |
| `apps/docs` | Astro Starlight + nginx | `panduan.tokophi.com` — Pusat Panduan Seller | 🟢 Live |
| `apps/account` | Astro 7 SSR | `account.tokophi.com` — Akun Pembeli (ADR 0016) | ⚪ Dormant (503) |
| `apps/affiliate` | Astro 7 SSR | `affiliate.tokophi.com` — Portal Affiliate (ADR 0022) | 🟢 Live (saat `AFFILIATE_APP_URL` terisi) |
| `packages/db` | Drizzle ORM 0.45.4, postgres.js | Schema (100 tabel), 133 migrasi, `verify-rls`, `verify-migrations`, `verify-ledger` | 🟢 Shared |
| `packages/lib` | Pure TS + `jose` 6.2.3 | ~50 modul domain (billing, mengantar, autolaris, crypto, validate, affiliate, tracking-ids) | 🟢 Shared |
| `packages/ui` | Base UI 1.6, Tailwind v4, Recharts 3.9, Tiptap 3.32 | Design system bersama & komponen `@tokophi/ui/admin/*` | 🟢 Shared |
| `packages/sections` | Pure TS | Registry section Store Builder (dipakai Puck Seller & Astro Storefront) | 🟢 Shared |

**Topologi Docker Compose (`docker-compose.coolify.yml`, 19 service):**
- **1 Postgres 16** (`postgres:16-alpine`) + 2 one-off (`migrate`, `seed`).
- **7 web container** selalu menyala (jendela swap deploy terukur ~7–8 detik/surface, ADR 0017; `ops/tokophi-watchdog.sh` kini mengawasi ke-7 service).
- **7 cron sidecar** (`alpine:3.20`, header `x-cron-secret`):
  1. `cron` (billing, 24 jam)
  2. `cron-tracking` (Mengantar tracking & retry registrasi seller, 15 mnt)
  3. `cron-tracking-events` (Meta CAPI / GA4 / TikTok Events queue, 60 dtk)
  4. `cron-plugins` (retry & lead sync plugin aktif, 15 mnt)
  5. `cron-order-expiry` (kedaluwarsa order prepaid belum bayar, 5 mnt)
  6. `cron-payment-advice` (observe-only tagihan langganan, 15 mnt)
  7. `cron-domains` (verifikasi custom domain Cloudflare for SaaS, 5 mnt)
- **2 backup service:** `backup` (dump tiap 6 jam + `--globals-only` + `pg_restore --list` + retensi 14 hari) dan `backup-offsite` (rclone ke R2 tiap jam `--immutable`, skip prune jika dump lokal basi).
- **Infrastruktur VPS:** 1 VPS dedicated Singapore (`tokophi-new-ops`, disk per 2026-12-02: **28% / 65 GB bebas** setelah optimasi), di belakang Cloudflare (`tokophi.com` strict + HSTS, `tokophi.id` strict, `tokophi.cc` CF-for-SaaS CNAME).

### 1.2 Database, Multi-Tenant RLS & Integritas Data

- **Skala:** 100 `pgTable` di `packages/db/src/schema.ts`, 133 migrasi hand-written & idempoten (`0000`–`0132_default_shipping_mengantar`), semua FK memiliki leading index sejak migrasi `0126` (`fk-indexes.test.ts`).
- **Isolasi Tenant Dua-Pool:**
  - `DATABASE_URL` (`tokophi_platform`, nosuperuser + bypassrls): dipakai auth pra-sesi, `/api/public/**`, cron, Super Admin, Storefront, Account, Affiliate.
  - `APP_DATABASE_URL` (`tokophi_app`, restricted + RLS aktif): khusus `withTenant()` / `withCurrentTenant()` di Dashboard Seller. Boot gagal keras (`process.exit(1)`) jika role tidak sesuai.
  - **Aturan Child-Table tanpa `store_id`:** ~11 tabel anak (`order_line_items`, `product_media`, `menu_items`, `collection_products`, `purchase_order_items`, `flash_sale_items`, dll.) tidak memiliki `store_id` & RLS — keamanan bergantung pada disiplin membaca induk di dalam transaksi `withTenant` yang sama sebelum menulis anak.

**Gap Database yang Masih Terbuka:**
1. **N16 (Over-privileged `tokophi_app`):** Migrasi `0012` memberi DML penuh ke `tokophi_app` tanpa `REVOKE` pada tabel platform; policy `stores` adalah `FOR ALL`.
2. **Bootstrap superuser `tokophi`:** Service `migrate` dan `seed` masih memakai superuser; belum diturunkan haknya.
3. **Tabel & kolom mati (legacy cleanup):**
   - `customers.orders_count`, `total_spent_idr`, `segment`, `last_order_at` (tidak dibaca lagi sejak O-03).
   - `platform_cod.fee_pct`, `store_settings.payment_fee_bearer`, `ship_kelurahan_*`.
   - Tabel historis/tidak dipakai: `analytics_daily` (pensiun), `stock_transfers`, `wa_messages`, `notification_templates`.
4. **Area bridge:** 6.990/7.030 kecamatan (**99,43%**) dan 71.489/78.764 kelurahan (**90,76%**) sudah terhubung ke ID Mengantar, dengan fallback live `mgSearchArea` untuk sisa area. Model alamat masih bertumpu pada tabel referensi `kiriminaja_areas`/`kelurahan` (disengaja, tidak dihapus di SOM-9).

### 1.3 Status Model Bisnis & Uang (ADR 0023 / SOM)

| Slice | Deskripsi | Status di `main` | Catatan Verifikasi |
|---|---|---|---|
| **SOM-1** | Transfer bank manual (`payments.method='transfer'`, `transfer_destination` `0128`, `markTransferPaid` + `releasePurchase`) | ✅ Merged | `apps/admin/lib/actions/transfer-payment.ts` aktif; demo bank ter-seed |
| **SOM-2** | Sweep copy Landing, Storefront & Panduan | ✅ Merged (`0868763a`) | `test/som-public-copy.test.ts` + `transfer-copy-guard.test.ts` |
| **SOM-3** | Plugin payment hook (amandemen ADR 0021) | ✅ Merged | `registry.ts`: `paymentMethods`, `startPayment`, `retryPayment`, `handleCallback` + `transferFallback` |
| **SOM-4** | **Plugin AutoLaris BYOK (kunci per toko)** | ✅ Merged (PR #528, `5076a47b`) | `apps/admin/lib/plugins/autolaris/{index,wire,sync}.ts` + callback `/api/public/pay/callback/[plugin]/[handle]`. Belum: bukti deploy, pembayaran nyata per channel, jawaban AutoLaris §5.3 |
| **SOM-5** | Cabut kunci AutoLaris platform dari seluruh jalur order | ✅ Merged | Hanya untuk langganan (`invoices.kind='subscription'`), guard `no-platform-autolaris-in-orders.test.ts` |
| **SOM-6a** | Bekukan Ledger, `/saldo`, `/pencairan`, Refunds jadi read-only | ✅ Merged | `som-ledger-readonly.test.ts`; CAS terminal tetap aktif untuk baris lama |
| **SOM-6b** | Hapus layar & kode ledger/payout setelah saldo Rp0 | ⏳ Menunggu | Bertahap setelah seluruh baris historis selesai |
| **SOM-7a/b/c** | Registrasi Mengantar di signup (`0129`), partner share (`0130`), sync dompet/invoice read-only & lifecycle pause | ✅ Merged + O2 Live | Origin `https://app.mengantar.com` aktif (2026-12-01). **Belum final:** mekanisme settlement partner share dari Mengantar (rebate vs diskon akun) & konsultasi legal |
| **SOM-8** | COD penuh di Mengantar, semua kurir, default SPX (`0131`) | ✅ Merged · ❌ gerbang belum | **Gerbang produksi belum terpenuhi** (direview 2026-12-02): 0 booking Mengantar nyata, SPX maupun SPX-COD. Lihat "Hasil Review — Gerbang SOM-8" |
| **SOM-9 & 10** | Hapus runtime KiriminAja (`0132`), default `mengantar` | ✅ Merged (`7f310632`) | 20 file KiriminAja dihapus, data historis & tabel area dipertahankan |

### 1.4 Keamanan, Privasi (UU PDP) & Operasional

**Sudah Kuat:**
- Enkripsi AES-256-GCM ber-AAD untuk seluruh kredensial provider (`INTEGRATION_TOKEN_KEY`).
- Cookie sesi seragam lewat `@tokophi/lib/session-cookie` (`HttpOnly`, `SameSite=Lax`, `Secure` prod); fail-closed `AUTH_SECRET`.
- Rate limiting per-IP & failure streak per-akun; `payToken` 256-bit untuk Bayar Ulang; uniform 404 anti-enumeration.
- Backup lokal + R2 immutable telah diuji restore (termasuk `--globals-only` ke cluster kosong).

**Risiko & Kebutuhan Sistem Terbuka:**
1. **🔴 Tidak ada alerting off-box & billing guard (`R-20`):** `uptime.yml` GitHub Actions jalan tidak teratur (5–9 jam sekali), `notify()` di `ops/tokophi-probe.sh` masih stub, `BACKUP_HEARTBEAT_URL` belum diisi, dan belum ada alert saldo Vultr.
2. **🔴 Tidak ada Transactional Email & WA Provider:** Memblokir reset password mandiri (Affiliate & Seller), notifikasi order pembeli, notifikasi Affiliate (F-A16), pengingat bayar Super Admin, dan Seller Notifikasi (O-22).
3. **🔴 Media uploads di volume Docker lokal (`tokophi-uploads`):** Disajikan oleh container `admin` (`/api/uploads/`), belum memakai S3/R2 object storage — menjadi hambatan scaling horizontal & pemisahan tanggung jawab.
4. **🟠 UU PDP (`PRIVACY-COMPLIANCE.md`) masih DRAFT:** Belum direview/disetujui owner & legal; tidak ada DPA dengan Kelola CRM (yang mengirim PII nama/HP/alamat ke `kelolatim.com` saat diaktifkan); tidak ada job pembersihan `buyer_sessions` lama; belum ada alur Data Subject Request / ekspor data; belum ada keputusan transfer data lintas batas (server Singapore untuk data WNI).
5. **🟠 Hardening Sesi JWT & Keamanan Minor:**
   - *(direview 2026-12-02, lihat "Hasil Review — `aud` JWT")* JWT Seller dan Super Admin memang **tanpa `aud`**, tetapi **tidak bisa dipertukarkan** untuk akses: `getSession()` mewajibkan `userId`+`storeId` lalu membaca ulang `store_users`, dan `getPlatformSession()` mewajibkan `adminId` lalu membaca ulang `platform_admins`. Celah yang tersisa kecil: middleware edge di kedua app meloloskan JWT apa pun yang ditandatangani `AUTH_SECRET` (termasuk token recovery keranjang), sehingga request hanya sampai ke halaman/route lalu ditolak di sana. Hardening, bukan kebocoran.
   - *(direview 2026-12-02, lihat "Hasil Review — `CRON_SECRET`")* ~~Default kosong `CRON_SECRET:-` di compose~~ **aman**: `cronAuthorized()` menolak semua request cron saat secret kosong di `NODE_ENV=production`. Yang tersisa hanya soal kenyamanan: deploy tanpa secret tidak gagal, cron-nya diam-diam ditolak terus.
   - `tokophi.id` masih `min_tls_version=1.0` (T-4) & Cloudflare Email Obfuscation + long-cache TTL (`N2`) belum diterapkan di zona.
   - `R-12` Google sign-in Seller melewati TOTP 2FA; `R-13` perubahan password/2FA saat impersonation belum diblokir/diaudit eksplisit; `R-14` beberapa baris di `media.ts` masih memakai owner `db`.
   - `R-23`/`R-24`: Dockerfiles single-stage jalan sebagai `root`, `COPY . .` sebelum `npm ci` (memperbesar image ~1.7 GB & memakan disk VPS).
   - `R-31` (8.8): Panel Coolify & origin IP masih terbuka langsung tanpa allow-list/tunnel.
6. **🟡 Observability Minimal:** Belum ada structured JSON logging, error tracking (Sentry/sejenis), atau OpenTelemetry metrics — seluruh diagnosa masih bergantung pada `docker logs` dan `cron_runs`.

---

## Bagian 2 — Review & Kebutuhan Dashboard Admin (Seller & Super Admin)

> **Catatan Penamaan:** Sesuai konvensi TokoΦ, "admin dashboard" terdiri dari dua aplikasi terpisah: **Dashboard Seller** (`apps/admin`, untuk pemilik/tim toko) dan **Super Admin** (`apps/super-admin`, untuk operator platform).

### 2A. Dashboard Seller (`apps/admin` — 59 halaman · 21 API routes)

#### Inventori & Status Nyata per Modul

| Grup Navigasi | Layar / Fitur | Status | Kondisi Kode & Catatan |
|---|---|---|---|
| **Dashboard** | `/` (KPI, Antrian Kerja, Status Pesanan, Grafik 7/30h, Banner Mengantar/Rekening) | 🟢 Real | Agregat SQL penuh (UIR-03), 1 sumber `getDailyStats()` WIB, tidak memakai `analytics_daily` |
| **Pesanan** | `/pesanan`, `/pesanan/[id]`, `/pesanan/massal`, `/pesanan` (Pengembalian) | 🟢 Real | State machine tunggal (`applyOrderStatusChange`), Cek Ongkir & book Mengantar, bulk resi/label 100×150mm, `Tandai lunas` transfer (SOM-1), guard `unpaid-order` (O-10), `ConfirmDelete` di batal/selesai (UIR-04/O-17) |
| **Pesanan** | Buat pesanan manual (`/pesanan/baru`) | 🔴 Tidak ada | Order hanya bisa dibuat dari storefront (`/api/public/order`) |
| **Keuangan** | `/keuangan`, `/keuangan/penghasilan` | 🟢 Real | Ringkasan omzet/penghasilan dari order aktual |
| **Riwayat** | `/saldo` | 🧊 Frozen | Read-only pasca SOM-6a; penarikan & kebijakan payout ditutup permanen |
| **Produk** | `/produk`, `/produk/[id]`, `/produk/inventori`, `/produk/pembelian` | 🟢 Real | Harga/angka aman (UIR-01), stok CAS varian (O-04/O-12), PO auto-create supplier (O-07), arsip dengan konfirmasi (UIR-05) |
| **Produk** | Impor Produk · Media Picker / Reorder / Video · Undo PO diterima | 🔴 Belum ada | Tombol "Impor" disabled; upload hanya tambah baru (belum bisa pilih dari `/files` atau urutkan utama); PO `diterima` tidak punya UI penyesuaian balik |
| **Produk** | `/produk/kategori` (Manual vs Otomatis) | 🟡 Parsial | Manual real; **Otomatis belum ada evaluator** (`collection_conditions` tidak dijalankan, opsi dinonaktifkan di editor agar tidak hapus data — UIR-06 / D3) |
| **Pelanggan** | `/pelanggan`, `/pelanggan/[id]`, `/pelanggan/segmen`, `/pelanggan/ulasan`, `/pelanggan/keranjang` | 🟢 Real (ada cap) | Total belanja/order kini dihitung live dari `orders` (O-03); abandoned cart recovery lewat WA. **Limit tersembunyi 50 pelanggan** (O-16) & tabel mobile terpotong (O-13) |
| **Pelanggan** | `/pelanggan/akun` (Akun Pembeli) | ⚪ Dormant | Tersembunyi & 404 saat `ACCOUNT_CLAIM_SECRET` belum aktif |
| **Pelanggan** | `/affiliate` | 🟢 Real | Approval, edit, invite, rate per produk, tandai dibayar, ekspor CSV. **Limit 300 komisi** tanpa paginasi (O-16) |
| **Promo** | `/promo`, `/diskon`, `/flash-sale`, `/promo/html` (`/lp`) | 🟢 Real, 🟡 1 bug | Flash sale menembus varian & pakai jam server; `/lp` HTML mentah owner-only (`landing:html`). **Bug O-05 (D1):** toggle `Aktif/Terjadwal/Nonaktif` tidak menulis `starts_at` saat edit voucher |
| **Analitik & Pemasaran** | `/analitik`, `/pemasaran` | 🟢 Real | 3 channel kanonik Meta/Google/TikTok (O-06), feed XML, config CAPI/Pixel + antrean delivery |
| **Toko Online** | `/tema` (Puck Builder), `/plugin`, `/halaman`, `/blog`, `/files`, `/navigasi` | 🟡 Campuran | `/tema` real (tapi field gambar masih ketik path manual, `template_id` per kategori/produk belum tersimpan); `/plugin` real tapi baru ada **Kelola CRM**; `/files` real + in-use check (O-08); **Halaman SEO dibuang saat simpan (O-11/D2)**; **Blog Tag & kolom Dilihat/Komentar dekoratif (O-23)**; **Navigasi rusak di 390px (O-15)** |
| **CRM** | `/crm`, `/crm/followup`, `/crm/pipeline`, `/crm/template` | 🟡 Terkunci & seed-only | Hanya tampil untuk slug `batiknusantara` (`CRM_STORE_SLUGS`); 5 dari 6 tipe follow-up tidak punya writer nyata; pipeline hanya data seed |
| **Obrolan** | `/obrolan` | ⚪ Hidden | Dimatikan global oleh `CHAT_ENABLED=false` (meski cursor & composer sudah diperbaiki di O-25) |
| **Pengaturan** | Profil, Pengiriman/Mengantar, Alamat, Domain, Rekening, Pajak, Pengguna, Affiliate, Layanan Pembeli (dormant) | 🟢 Real | Semua save DB-backed + RBAC (`settings:write` owner-only), PPN tervalidasi (UIR-02), layout mobile menumpuk 700px di atas konten (O-14) |
| **Pengaturan** | **Notifikasi** | 🔴 **Fake** | 5 toggle `useState` tanpa penyimpanan DB/action; 2 default ON (`O-22`) |
| **Akun & Bantuan** | `/akun/{profil,keamanan,langganan}`, `/faktur/[number]`, `/bantuan` | 🟢 Real | 2FA TOTP, status lock langganan jujur (UIR-09), tiket ke Super Admin |

**RBAC Seller (`apps/admin/lib/rbac-policy.ts`):** 6 role (`owner`, `admin`, `staff`, `gudang`, `advertiser`, `cs`) × 19 capability yang dipin oleh `rbac-census.test.ts`. `admin` dibentuk lewat pengurangan (tanpa `settings:write`, `integrations:write`, `landing:html`, `plugins:manage`).

#### Kebutuhan Pengembangan Dashboard Seller (Prioritas)

- **P0 — Kritis Bisnis & Integritas:**
  1. **Buktikan Plugin AutoLaris BYOK (`SOM-4`) di produksi:** kode sudah ada (PR #528). Sisa: konfirmasi deploy, satu pembayaran per channel dengan kunci toko uji (QRIS + VA) dibaca balik di SQL, callback lintas toko ditolak di runtime, dan jawaban AutoLaris §5.3 dicatat.
  2. **Selesaikan Model Diskon (`O-05` / `D1`):** Izinkan edit `starts_at` + `ends_at` eksplisit untuk voucher terjadwal, atau sederhanakan UI menjadi switch `Aktif/Nonaktif` + rentang tanggal agar tidak menipu seller.
  3. **Sembunyikan atau Bangun Notifikasi (`O-22`):** Hapus/sembunyikan 5 toggle palsu di Pengaturan → Notifikasi sampai ada backend notifikasi nyata.
- **P1 — Fitur Operasional Harian Seller:**
  4. **Pesanan Manual / Draft Order (`/pesanan/baru`):** Sangat krusial untuk seller Indonesia yang menerima order via WhatsApp/DM namun ingin stok, resi Mengantar, affiliate, dan laporan tetap tercatat di satu tempat.
  5. **Media Picker & Pengurutan Foto Produk:** Pilih gambar yang sudah ada di `/files` dari editor Produk, Kategori, Blog, dan Store Builder `/tema` (bukan upload ulang/ketik path manual), plus drag-reorder & tombol "Jadikan gambar utama".
  6. **CRM Follow-up WA Nyata (`CRM-FU-1..3`):** Ganti data seed menjadi antrean follow-up dinamis dari `checkout_sessions`, `orders`, `payments` (mis. belum bayar transfer, paket terkirim/minta ulasan, repeat order) dan jadikan plugin opt-in agar bisa dipakai semua toko (bukan hanya `batiknusantara`).
  7. **Tutup Fitur Setengah Jadi:** Putuskan & selesaikan Halaman SEO (`O-11`/`D2`), Kategori Otomatis (`D3`), hapus atau bangun Impor Produk CSV, dan hubungkan assignment `template_id` per kategori/produk di `/tema`.
  8. **Paginasi Data Skala Nyata (`O-16`):** Hapus batas keras 50 pelanggan dan 300 komisi affiliate (hitung total agregat di SQL, bukan di client).
  9. **Status Paket Bermasalah (`problem`-parcel):** Tampilkan badge & filter pada Pesanan jika tracking Mengantar melaporkan kendala pengiriman/gagal kirim (saat ini hanya tercatat di log cron).
- **P2 — Polish UX & Mobile Seller:**
  10. **Responsif 390px:** Konversi tabel Pelanggan, Keranjang Ditinggal, Follow-up WA, dan Saldo Mutasi ke `ResponsiveTable`/`DataCard` (`O-13`); buat Pengaturan memakai navigasi ringkas + sync URL (`O-14`); perbaiki baris menu bersarang Navigasi (`O-15`).
  11. **Loading Skeletons (`loading.tsx`):** Saat ini 0 file `loading.tsx` di `apps/admin` padahal seluruh halaman `force-dynamic`.
  12. **Bersihkan Kontrol Mati (`O-23`) & Selesaikan UI-UNIFY Phase 5b:** Hapus checkbox tanpa bulk action, kolom Dilihat/Komentar, Tag dekoratif Blog, serta migrasikan 804 raw Tailwind palette class Seller ke semantic tokens (setelah keputusan `D1`).
  13. **Multi-channel Payment Plugin Readiness:** Siapkan arsitektur `Plugin.nav` (`PLUG-NAV-2`) begitu plugin ke-2/ke-3 hadir (mis. Midtrans/Xendit/Duitku selain AutoLaris).

---

### 2B. Dashboard Super Admin (`apps/super-admin` — 15 halaman · 2 API routes)

#### Inventori & Status Nyata per Modul

| Route | Floor Rank | Status | Kondisi Kode & Catatan |
|---|---|---|---|
| `/` (Dashboard) | `admin` | 🟢 Real | MRR jujur (O-20), PPN copy dinamis, status backup lokal + R2 (read-only mount), grafik `@tokophi/ui/chart` |
| `/toko` & `/toko/[id]` | `support` | 🟢 Real (ada cap) | Provisioning, approval queue, suspend (wajib alasan ≥5 char), comp/VIP, trial extend, impersonate 30 mnt, reset password (O-19), `isUuid` aktif (SA-3 tertutup). **Cap 50 toko** (O-16) & tabel mobile terpotong (O-13) |
| `/paket` | `admin` | 🟢 Real | Single plan Rp178.500/bln & Rp1.713.600/thn, faktur manual, flip status (bookkeeping only) |
| `/kode-daftar` | `owner` | 🟢 Real | Kode pendaftaran dengan diskon faktur pertama (ADR 0020) & routing shipping provider |
| `/pengiriman` | `admin` (rotasi/lepas `owner`) | 🟢 Real | Hub multi-seller Mengantar (status akun, retry, rotasi key, adopt/release booking, kartu konfigurasi `platform_mengantar_shares`) |
| `/pencairan` | `admin` | 🧊 Frozen | Riwayat read-only pasca SOM-6a; CAS terminal untuk baris lama tetap aktif |
| `/affiliate` | `admin` | 🟢 Real | Pencarian akun affiliate (limit 200), reset password 1× + cabut sesi, nonaktifkan/aktifkan |
| `/tiket` & `/tiket/[id]` | `support` | 🟢 Real | Balas & tutup tiket bisa dilakukan rank `support` (UIR-11), `isUuid` aktif, audit bernamakan operator (O-02) |
| `/log-sistem` | `admin` | 🟢 Real | Audit log `platform_activity` terfilter & terpaginasi di DB (shared `ListPagination`), operator bernama (O-02) |
| `/analitik` | `admin` | 🟢 Real | Finansial platform, konversi, cron liveness (`cron-liveness.ts`) |
| `/pengaturan` | `admin` (tim/keys `owner`) | 🟡 1 bug | Pembayaran langganan TokoΦ, kurir, COD kill-switch/cap/provinsi, PPN global, tim platform, kunci provider terenkripsi. **Bug O-21:** setelah "Sync", state list tidak di-reseed sehingga "Simpan" berikutnya dapat menimpa flag |
| `/update-log` | `support` | 🟢 Real | Changelog produk terpaginasi, KPI diturunkan dari `DEV_LOGS` |

#### Kebutuhan Pengembangan Super Admin (Prioritas)

- **P0 — Kritis Operasional:**
  1. **Perbaiki `O-21` (Pengaturan Sync stale overwrite):** Pastikan aksi Sync memperbarui state client sebelum tombol Simpan aktif kembali.
  2. **Paginasi & Pencarian Server-Side `/toko` (`O-16`):** Begitu jumlah toko melewati 50, pencarian dan daftar antrean review akan terpotong.
- **P1 — Tata Kelola & Kejelasan Operator:**
  3. **Konsistensi Tampilan Rank (`O-18` / `D4`):** Tetapkan satu aturan jelas (sembunyikan tombol yang dilarang vs tampilkan disabled dengan penjelasan) agar `support` dan `admin` tidak melihat tombol `owner`-only yang selalu ditolak.
  4. **Rekonsiliasi & Laporan Partner Share Mengantar:** Tambahkan ringkasan estimasi vs aktual share per bulan/kurir di `/pengiriman` atau `/analitik` beserta peringatan jika muncul *negative share* (ADR 0023 §3).
  5. **Integrasi Mailer untuk Pengingat Bayar & Reset Kredensial:** Saat ini "Catat pengingat bayar" hanya mencatat log tanpa mengirim pesan ke seller; kredensial sementara juga masih harus disalin & dikirim manual.
- **P2 — UX & Hygiene:**
  6. **Responsif Mobile (`/toko`, `/log-sistem`):** Terapkan `ResponsiveTable`/`DataCard` (`O-13`/`D4`) dan besarkan tap target `< 28px` di `/log-sistem`.
  7. **Pemantauan Kesehatan Platform Terpadu:** Tampilkan status external uptime probe & metrik gagal/dead-letter CAPI/plugin lintas toko di Dashboard/Analitik.
  8. **Aksi Massal & Bersihkan Kolom Mati:** Bulk filter/export daftar toko, serta bersihkan `platform_cod.fee_pct` (Task 5.19).

---

## Bagian 3 — Review & Kebutuhan User Pembeli (Storefront & Akun TokoΦ)

### 3A. Storefront (`apps/storefront` — 19 halaman · 11 endpoints) & Public API

**Yang Sudah Sangat Baik:**
- **Kecepatan & SEO:** Astro SSR HTML-first, font Inter self-hosted, responsive `srcset` dari disk, pixel iklan (Meta/TikTok/GA4) ditunda sampai interaksi pertama (10 dtk backstop), `sitemap.xml` ber-`lastmod`, product feeds Google & TikTok memakai `retailerId()` yang sama persis dengan CAPI.
- **Katalog & PDP:** Varian lengkap, ketersediaan stok server-rendered (kombinasi tidak mungkin ditolak), harga Flash Sale menembus varian + countdown, ulasan nyata dari DB (tidak mengarang rating jika kosong).
- **Checkout (`checkout.astro`, ~2.918 baris) & `/api/public/order`:**
  - Guest checkout murni (tanpa wajib daftar akun).
  - Validasi lokal Indonesia via `<form novalidate>` + `@tokophi/lib/validate` (tidak over-validate nomor HP/nama/alamat, tanpa focus trap blur).
  - Ongkir live Mengantar dari alamat pickup seller (`shipping-quote.ts`), promosi tarif termurah otomatis, 5 syarat COD server-side (`cod.ts`).
  - Pembayaran mendukung **COD**, **Transfer Bank langsung ke rekening seller** (`payments.method='transfer'`, Rp0 fee), serta **QRIS/VA lewat plugin AutoLaris milik toko** (SOM-4, PR #528; tetap ada `transferFallback` bila plugin gagal/`broken_at`).
  - Voucher (`/api/public/promo`), kode affiliate (`?ref=` / ketik manual), PPN toko, cart recovery via link WA bertanda tangan (`?r=`, 7 hari), serta funnel iklan khusus `/lp/[slug]` & `/promo/[handle]`.
- **Halaman Sukses (`/checkout/sukses`):** Menampilkan nomor order asli, instruksi transfer/VA/QRIS, batas waktu bayar, fitur "Bayar ulang" (`payToken`, khusus plugin), link WhatsApp kirim bukti, dan CTA "Simpan ke Akun TokoΦ" (muncul otomatis saat `ACCOUNT_APP_URL` aktif).

**Gap Terbesar pada Pengalaman Pembeli (Storefront):**
1. **🔴 Tidak ada halaman publik "Cek Status Pesanan / Cek Resi":** Di seluruh `apps/storefront/src/pages/`, tidak ada fitur pelacakan order/AWB bagi pembeli guest. Begitu pembeli menutup tab `/checkout/sukses` (dan Akun TokoΦ masih dormant), satu-satunya cara tahu resi/status adalah chat manual ke WhatsApp seller.
2. **🔴 Tidak ada notifikasi konfirmasi order / resi otomatis:** Tidak ada email atau WhatsApp otomatis setelah order dibuat, pembayaran dikonfirmasi, atau resi terbit — pembeli harus menyimpan nomor order sendiri.
3. **🟠 Tidak ada upload bukti transfer langsung:** Pembeli transfer manual hanya diarahkan ke tombol `wa.me` untuk mengirim foto bukti ke penjual; seller tidak melihat bukti transfer di layar `/pesanan/[id]`.
4. **🟠 Tidak ada form submit ulasan pembeli:** Toko bisa menampilkan dan memoderasi ulasan di Seller `/pelanggan/ulasan`, tetapi pembeli di storefront **tidak memiliki jalur untuk mengirim ulasan** setelah pesanan selesai.
5. **🟡 Tidak ada Wishlist & Alamat Tersimpan:** `ProductCard.astro` secara eksplisit belum memiliki wishlist; pembeli repeat (guest) harus mengetik ulang nama, WA, kecamatan, kelurahan, kode pos, dan alamat setiap kali belanja.
6. **🟡 Live Chat nonaktif (`CHAT_ENABLED=false`):** Kontak hanya bergantung pada WhatsApp eksternal.
7. **🟢 Redesign Storefront (`SF-REDESIGN-C`) sudah live** *(direview 2026-12-02, lihat "Hasil Review — SF-REDESIGN-C")*: fase 1–5 di-merge lewat PR #451 dan dideploy 2026-11-05, monochrome reset sudah dijalankan di produksi. Yang belum: fase 6 (preset 6-section + tombol Tema "Pakai susunan baru") dan fase 7 (`dotuiux compare` + review visual independen). Status di `specs/docs/TASKS.md` sudah dikoreksi.

### 3B. Akun TokoΦ (`apps/account` — 11 halaman · 5 endpoints · ADR 0016)

**Status Kode:** Seluruh Phase 1 sudah dibangun dan kontainer sudah terdeploy, tetapi **sengaja DORMANT (HTTP 503 `/belum-dibuka`)** hingga variabel `GOOGLE_CLIENT_ID`/`SECRET`, `ACCOUNT_CLAIM_SECRET`, dan `ACCOUNT_APP_URL` diaktifkan.

**Yang Sudah Terbangun dengan Rapi:**
- **Autentikasi:** Google OAuth (wajib email terverifikasi; `/masuk/dev` diblokir keras di build produksi).
- **Privasi & Isolasi Ketat:**
  - Order diklaim secara sadar via `/klaim` (HMAC token 30 hari dari `/checkout/sukses`) + persetujuan eksplisit per toko (`CONSENT_VERSION = "2026-11-14"`).
  - **Tidak pernah** auto-match order berdasarkan email/nomor HP.
  - Proyeksi data pembeli ketat (allowlist: status, resi, item, alamat kirim, WA toko, janji retur/komplain toko — tanpa catatan internal/biaya/provider ID).
- **Layanan Mandiri:** Daftar pesanan (`/orders` + filter), detail pesanan + resi + cetak struk (`/orders/[number]/receipt`), daftar toko terhubung (`/stores` + putus tautan), manajemen perangkat/sesi aktif (`/account`), dan penutupan akun permanen (`closeAccount` menghapus klaim, memutus tautan, membersihkan PII).

**Kebutuhan & Kekurangan User Pembeli (Prioritas):**

| Prioritas | Kebutuhan | Dampak ke Pembeli & Konversi |
|---|---|---|
| **P0** | **Halaman Publik "Lacak Pesanan / Cek Resi"** (`/lacak` di storefront, butuh Nomor Order + 4 digit akhir WA / nomor WA, rate-limited, proyeksi allowlist) | Menutup lubang UX terbesar bagi pembeli guest *hari ini*, bahkan sebelum Akun TokoΦ dibuka |
| **P0** | **Notifikasi Order & Resi (WA / Email)** | Mengurangi pertanyaan manual ke CS seller & mencegah pembeli lupa bayar transfer/VA |
| **P0** | **Upload Bukti Transfer di Halaman Sukses / Lacak** (terhubung ke `/pesanan/[id]` Seller) | Mempercepat verifikasi "Tandai lunas" oleh seller & mengurangi gesekan berpindah ke WA |
| **P1** | **Aktivasi Akun TokoΦ (`BUYER-ACCOUNT-ENABLE`)** — Google OAuth + `ACCOUNT_CLAIM_SECRET` + `ACCOUNT_APP_URL` + persetujuan teks UU PDP + job pembersihan `buyer_sessions` | Membuka riwayat belanja lintas toko, cetak struk, dan klaim order resmi |
| **P1** | **Ekspor Data Pribadi Pembeli (Hak Akses UU PDP)** di `/account` | Melengkapi hak subjek data selain penutupan akun sebelum launch penuh |
| **P2** | **Timeline Tracking Per-Event Mengantar** di `/orders/[number]` & `/lacak` | Saat ini pembeli hanya melihat 4 tahap status internal (`baru/diproses/dikirim/selesai`), bukan riwayat lokasi paket dari kurir |
| **P2** | **Alamat Tersimpan & Autofill Checkout** (spec F-K13, khusus pembeli login) | Meningkatkan konversi repeat buyer secara signifikan di mobile |
| **P2** | **Form Submit Ulasan Terverifikasi** (khusus order `selesai`, lewat link unik atau Akun TokoΦ) | Menghidupkan fitur Ulasan yang saat ini tidak punya pintu masuk dari pembeli |
| **P2** | **Wishlist** (localStorage untuk guest, tersinkron untuk Akun TokoΦ) | Standar belanja fashion/retail di Indonesia |
| **P2** | **Komplain / Retur Terstruktur In-App** | Saat ini tombol komplain di Akun TokoΦ hanya mengarah ke link WhatsApp toko |
| **P3** | **Login Alternatif (OTP WhatsApp / Email Magic Link)** di `apps/account` | Google OAuth saja membatasi sebagian pembeli mobile Indonesia yang lebih akrab dengan nomor WA |

---

## Bagian 4 — Review & Kebutuhan Sistem Affiliate

### 4.1 Arsitektur & Alur End-to-End Saat Ini (ADR 0022)

Sistem Affiliate **sudah LIVE** sejak 2026-11-14 (`AFFILIATE_APP_URL` aktif di produksi, program nyala di toko demo) dengan 4 titik sentuh terintegrasi:
1. **Database (`0125_affiliate_programme`):** `affiliate_accounts` + `affiliate_sessions` (platform-scoped, RLS aktif tanpa policy) dan `affiliates` + `affiliate_commissions` (store-scoped dengan `tenant_isolation`, `UNIQUE (store_id, code)`, `UNIQUE (store_id, phone)`, `UNIQUE (order_id)`, composite FK `(affiliate_id, store_id)`, `CHECK commission_idr >= 0`).
2. **Portal Affiliate (`apps/affiliate`, `affiliate.tokophi.com` — 10 halaman + 2 endpoints):** Daftar/masuk (email + password scrypt, cookie `tphi_affiliate` 30 hari, rate-limit IP + failure streak), gabung toko via slug (`/gabung?toko=`), terima undangan seller (`/undangan?t=`, 7 hari single-use), ringkasan komisi lintas toko (`ditahan`/`siap`/`dibayar`), share kit (WhatsApp `wa.me`, salin link `?ref=`, salin kode), buku komisi (`/komisi`), detail per toko (`/toko/[id]`, rekening tersamar).
3. **Storefront & Atribusi:** Halaman `/affiliate` per toko (menampilkan rate & masa hold, 404 jika program off), capture `?ref=` via `MarketingPixels.astro` ke `localStorage["tphi:ref"]` selama **30 hari** (last-click), dukungan input kode manual di `/checkout` (kode ketik menang atas `?ref=`), serta atribusi `?ref=` di `/lp` dan `/promo` (`OrderFunnel.astro`). Semua dieksekusi dalam savepoint saat order dibuat sehingga error affiliate tidak pernah menggagalkan transaksi.
4. **Seller (`/affiliate`) & Super Admin (`/affiliate`):** Seller mengatur switch program, rate default (default 10% / `1000 bps`), masa hold (default 3 hari), override rate per produk (`0` = tanpa komisi), approve/reject/suspend/edit/undang affiliate, tandai komisi dibayar (pembayaran di luar TokoΦ), dan ekspor CSV komisi (`affiliates:write`, aman dari CSV injection). Super Admin menangani reset password 1× dan blokir akun.

### 4.2 Matriks Kelengkapan Spesifikasi (`AFFILIATE_SPEC.md`)

| Kode | Requirement | Status | Catatan / Deviasi |
|---|---|---|---|
| **F-A1** | Switch program per toko | ✅ Built | Storefront `/affiliate` 404 & atribusi dilewati saat off |
| **F-A2** | Daftar saat login (ADR 0022) | ✅ Built | Cap 5 pengajuan/akun/jam di DB; form anonim & phone oracle dihapus |
| **F-A3** | Approve / reject / suspend / tambah | ✅ Built | Gated `affiliates:write` |
| **F-A4** | Kode ketik menang atas `?ref=` | ✅ Built | Fallback ke `?ref=` jika kode ketik tidak valid |
| **F-A5** | Tolak kode tidak aktif / self-referral | ✅ Built (catatan) | Jika nomor HP pembeli = HP affiliate, mengembalikan `null` tanpa mencoba `?ref=`; **HP tidak terverifikasi OTP** sehingga mudah dibypass dengan nomor kedua |
| **F-A6** | Komisi dibekukan saat order dibuat | ✅ Built | Memperhitungkan override per produk, menyimpan `rateNote` |
| **F-A7** | Siklus komisi (`selesai` + hold, `batal`/`retur` → `batal`) | ✅ Built (**spec drift**) | Teks F-A7 di spec masih menulis hold **7 hari**, sedangkan kode & §9/OD-A2 memakai **3 hari** |
| **F-A8** | Tandai dibayar (out-of-band) | ✅ Built | Atomic conditional UPDATE (`status='pending' AND eligible_at <= now()`) |
| **F-A9** | Override komisi per produk | ✅ Built | `products.affiliate_rate_bps` (nullable; `0` = non-komisi) |
| **F-A10** | Isolasi tenant | ✅ Built | `store_id` + RLS `withTenant` |
| **F-A11** | Ekspor CSV komisi (Seller) | ✅ Built | WIB, ≤366 hari, BOM + anti-formula injection |
| **F-A12** | Masking kontak & rekening | ✅ Built | Bank & kontak penuh hanya untuk role `affiliates:write` |
| **F-A13** | Atribusi `?ref=` di `/lp` & `/promo` | ✅ Built | Ref-only (tanpa input kode ketik di COD funnel) |
| **F-A14** | **Flag order `retur` setelah komisi `dibayar`** | ❌ **Open** | Baris `dibayar` saat ini dibiarkan tanpa penanda; butuh konfirmasi `OD-A1` |
| **F-A15** | Akun mandiri, undangan, lintas toko | ✅ Built | `apps/affiliate` penuh |
| **F-A16** | **Notifikasi affiliate** (disetujui / siap / dibayar) | ❌ **Open (blocked)** | Menunggu kanal email/WA platform |
| **F-A17** | **Penghapusan / Erasure PII affiliate** (`ditolak`/`nonaktif`) | ❌ **Open** | Belum ada action/UI; data HP/email/rekening tersimpan selamanya |

### 4.3 Kebutuhan Pengembangan Affiliate (v1.2 & v2)

#### v1.2 — Menutup Celah Spec & Operasional (Prioritas Tinggi)
1. **Erasure PII Affiliate (`F-A17`):** Tambah aksi "Hapus data pribadi" pada baris `ditolak`/`nonaktif` (bersihkan HP, email, bank, ubah nama ke `"Affiliate dihapus"`, pertahankan kode & riwayat komisi; tolak keras pada status `aktif`).
2. **Flag `paid-then-returned` (`F-A14` / `OD-A1`):** Tambah kolom flag pada `affiliate_commissions` yang otomatis terpasang di `onOrderStatusForAffiliate` bila order yang komisinya sudah `dibayar` mengalami `retur`, agar seller tahu ada selisih komisi.
3. **Paginasi Seller & Portal Affiliate:** Hapus batas keras `limit(300)` di Seller `/affiliate`, `LEDGER_LIMIT = 200` di `/komisi`, serta unbounded read pada daftar affiliate Seller — pindahkan total agregat `Siap dibayar` ke SQL.
4. **Self-Service Reset Password (`AFFILIATE-PW-RESET`):** Begitu mail provider terpasang, ganti teks email support (`ongkiardiansyah@gmail.com`) dengan alur token reset 1× pakai berbatas waktu.
5. **Sinkronisasi Spec F-A7:** Koreksi teks `AFFILIATE_SPEC.md` F-A7 dari 7 hari → 3 hari agar konsisten dengan kode.

#### v2 — Pertumbuhan, Konversi & Anti-Fraud (Prioritas Menengah–Tinggi)
6. **Analitik Klik & Rasio Konversi (`affiliate_clicks`):** Saat ini tidak ada tabel klik — affiliate dan seller tidak tahu berapa klik yang dihasilkan link `?ref=` maupun conversion rate-nya.
7. **Deep Link Produk & Kit Materi Promo:** Share kit saat ini hanya mengarah ke beranda toko (`<store>/?ref=CODE`). Affiliate Indonesia sangat butuh tombol **"Salin link produk ini"** (`/produk/<handle>?ref=CODE`, `/promo/<handle>?ref=CODE`) serta akses cepat foto/deskripsi/copy produk.
8. **Notifikasi Otomatis (`F-A16`):** Kabari affiliate via WA/Email saat pengajuan disetujui, komisi baru masuk, komisi memasuki status `Siap dibayar`, dan saat seller menandai `Dibayar`.
9. **Bukti Transfer Komisi & Slip Pencairan:** Saat ini seller hanya mengisi `paid_note` (teks bebas). Upload bukti transfer + tombol unduh ringkasan/slip pencairan per periode meningkatkan kepercayaan affiliate dan memudahkan pencatatan pajak (PPh 21, `OD-A4`).
10. **Penguatan Anti-Fraud:** Verifikasi nomor HP via OTP saat daftar, deteksi sinyal self-referral tambahan (kesamaan alamat kirim / IP / perangkat), serta velocity cap untuk klik/order mencurigakan.
11. **Tier Komisi & Bonus Target (Opsional):** Komisi berjenjang berdasarkan omzet bulanan atau jumlah order berhasil untuk mendorong top affiliate.
12. **Keputusan Direktori Toko (`OD-A6`) & Payout Otomatis (`ADR 0022 §4`):** Tetap sengaja ditunda sampai skala pengguna menuntutnya (payout otomatis memerlukan payout rail, KYC, dan pemotongan PPh 21).

---

## Bagian 5 — Enabler Lintas-Platform & Roadmap Eksekusi

### 5.1 Empat Enabler Kunci (Daya Ungkit Tertinggi)

Sebagian besar kekurangan di keempat surface ternyata berakar pada **4 fondasi bersama** berikut:

| Enabler | Fitur & Masalah yang Langsung Terbuka |
|---|---|
| **1. Transactional Messaging Layer** (Email via Resend/Postmark/SES + WhatsApp Business API opt-in) | Reset password mandiri (Affiliate & Seller) · Konfirmasi order & resi pembeli · Notifikasi Affiliate (`F-A16`) · Seller Notifikasi nyata (`O-22`) · Pengingat bayar langganan Super Admin · CRM Follow-up WA (`CRM-FU-4`) · OTP verifikasi HP anti-fraud |
| **2. Penuntasan SOM (bukti go-live SOM-4 + Mengantar Terms + `SOM-6b`)** | QRIS/VA otomatis dengan akun AutoLaris toko sendiri sudah ada di kode; tinggal dibuktikan dengan transaksi nyata · Kepastian pendapatan partner share Mengantar · Penghapusan kode/layar ledger beku |
| **3. Object Storage S3/R2 untuk Media & Dokumen** | Menghapus ketergantungan volume lokal `tokophi-uploads` · Siap multi-container · Membuka fitur upload bukti transfer pembeli & upload bukti bayar komisi affiliate tanpa membebani disk VPS |
| **4. Ops, Alerting & UU PDP Compliance** | Menutup risiko outage senyap (off-box uptime + Vultr billing alert + `BACKUP_HEARTBEAT_URL`) · Membuka izin legal untuk menyalakan `apps/account` dan plugin Kelola CRM secara publik |

### 5.2 Roadmap Prioritas Bertahap

```mermaid
flowchart LR
  W0["Gelombang 0\nKeputusan Owner & Ops Safety"] --> W1["Gelombang 1 (P0)\nPayment BYOK & Pembeli Guest"]
  W1 --> W2["Gelombang 2 (P1)\nMessaging, Akun Pembeli & Cleanup Fake"]
  W2 --> W3["Gelombang 3 (P2)\nGrowth, Affiliate v2 & Scaling"]
```

#### Gelombang 0 — Keputusan Owner & Pengamanan Operasional (1–3 hari)
- [ ] **Ops:** Pasang monitor eksternal (5–7 host + `/api/public/ongkir`), aktifkan Vultr billing alert + auto-pay, dan isi `BACKUP_HEARTBEAT_URL` (`R-20`, `BACKUP-OWNER` step 3).
- [ ] **Bisnis/Legal:** Konfirmasi tertulis dari Mengantar soal partner share (Q1–Q9) + eksekusi 1 booking nyata SPX & SPX-COD di produksi; konfirmasi AutoLaris soal 1 akun/seller & callback per akun (`PAYMENT_PLUGIN_SPEC.md` §5.3).
- [ ] **Keputusan Produk:** Putuskan `D1` (Diskon terjadwal), `D2` (Halaman SEO), `D3` (Kategori otomatis), `D4` (Super Admin mobile & tampilan role), `OD-A1` (Affiliate `paid-then-returned`), dan review draft `PRIVACY-COMPLIANCE.md`.
- [ ] **Quick Fixes Keamanan & Bug:** Perbaiki `O-21` (Super Admin Sync overwrite), sembunyikan toggle palsu Notifikasi (`O-22`) sementara, dan (opsional) ubah `CRON_SECRET:-` → `CRON_SECRET:?` di compose agar deploy tanpa secret gagal keras alih-alih cron diam-diam ditolak.

#### Gelombang 1 — P0 Revenue & Pengalaman Pembeli Inti (1–2 minggu)
- [ ] **SOM-4 go-live:** kode sudah merged (PR #528). Sisa: bukti deploy + 1 pembayaran per channel dengan kunci toko uji + jawaban AutoLaris §5.3.
- [ ] **Halaman Publik "Lacak Pesanan / Cek Resi" (`/lacak` di Storefront):** Input nomor order + verifikasi WA/email, rate-limited, menampilkan status, AWB Mengantar, dan instruksi transfer/bayar ulang.
- [ ] **Upload Bukti Transfer Pembeli:** Di `/checkout/sukses` & `/lacak`, tampil langsung di Seller `/pesanan/[id]` di samping tombol "Tandai lunas".
- [ ] **Paginasi Data Kritis (`O-16`):** Hapus cap 50 pelanggan (Seller), 50 toko (Super Admin), dan 200/300 komisi (Affiliate/Seller).
- [ ] **Affiliate v1.2:** Implementasi `F-A17` (erasure PII), `F-A14` (`paid-then-returned` flag), dan koreksi spec F-A7.

#### Gelombang 2 — P1 Messaging, Aktivasi Akun Pembeli & Penuntasan Fitur Seller (2–4 minggu)
- [ ] **Transactional Email Provider (`packages/lib/src/mail.ts`):** Hidupkan reset password mandiri Affiliate & Seller, konfirmasi order & resi pembeli, pengingat tagihan Super Admin, dan notifikasi Affiliate (`F-A16`).
- [ ] **Aktivasi Akun TokoΦ (`BUYER-ACCOUNT-ENABLE`):** Set Google OAuth + `ACCOUNT_CLAIM_SECRET` + `ACCOUNT_APP_URL` + teks UU PDP disetujui + job purge `buyer_sessions` + fitur ekspor data pribadi pembeli.
- [ ] **Operasional Seller Inti:** Buat Pesanan Manual (`/pesanan/baru`), Media Picker lintas editor + reorder foto produk, serta CRM Follow-up WA nyata berbasis order (`CRM-FU-1..3`).
- [ ] **Tutup Keputusan `D1`–`D4` & Keamanan Sesi:** Implementasi hasil `D1`/`D2`/`D3`, perbaiki `O-13`/`O-14`/`O-15` (mobile 390px) dan `O-18`. `aud` JWT Seller/Super Admin = hardening prioritas rendah (lihat hasil review), tidak perlu jendela logout mendesak.

#### Gelombang 3 — P2 Growth, Affiliate v2 & Infrastruktur Skala (1–2 bulan)
- [ ] **Pembeli v2:** Timeline tracking per-event Mengantar, Alamat Tersimpan + autofill checkout (Akun TokoΦ), Form Submit Ulasan pasca-`selesai`, Wishlist, dan Komplain terstruktur.
- [ ] **Affiliate v2:** Tabel `affiliate_clicks` + analitik klik/konversi, deep-link per produk + kit materi promo, upload bukti transfer komisi & slip pencairan, OTP verifikasi HP anti-fraud.
- [ ] **Infra & Skala:** Migrasi media uploads dari volume Docker lokal ke Cloudflare R2/S3, multi-stage non-root Dockerfiles (`R-23`), structured logging + error tracking, Cloudflare zone perf (`N2`, `T-4`), serta `SOM-6b` (penghapusan layar ledger/pencairan beku & kolom mati DB).

### 5.3 Daftar Drift Dokumen vs Kode yang Perlu Dirapikan

Agar agent/engineer berikutnya tidak salah membaca status sistem:
1. **`specs/decisions/0023-mengantar-shipping-autolaris-payment.md`** & **`2026-12-01-seller-owned-money-plan.md`:** Masih berstatus `Proposed` / `"no code yet"`, padahal SOM-1, 2, 3, 5, 6a, 7a/b/c, 8, 9, 10 dan O2 live sudah masuk `main`.
2. **`specs/docs/PAYMENT_PLUGIN_SPEC.md`:** ✅ Header sudah diperbarui ke "implemented (SOM-1…SOM-5)" oleh PR #528. **Sisa drift:** §5.3 masih berjudul "Must be confirmed with AutoLaris before SOM-4", padahal SOM-4 sudah dibangun dan jawaban AutoLaris tidak tercatat di mana pun.
3. **`specs/docs/TASKS.md`:** Masih menandai `SA-3` (`isUuid` Super Admin) sebagai terbuka padahal sudah tertutup di kode; konflik kewenangan antrean tugas dengan root `TASKS.md` (`R-40`).
4. **`specs/AFFILIATE_SPEC.md`:** Teks F-A7 menulis default hold 7 hari (kode & §9 = 3 hari).
5. **`specs/docs/SECURITY.md` & `SLA-DRP.md`:** Masih menyebut 6 cron sidecar (sebenarnya 7), klaim "no failed login written anywhere" (kontradiksi dengan `failed-login` streak ke `platform_activity`), dan ketidaksinkronan spesifikasi VPS (`vhp-2c-4gb-amd` vs `4-vCPU` di ADR 0017).
6. **`specs/docs/TOKOPHI_MASTER_ENGINEERING_REPORT.md`:** Masih bertanggal 2026-08-15 (722 tes, pre-SOM, pre-Affiliate, pre-Account) — perlu ditandai historis atau diperbarui menunjuk laporan ini.

---

## Lampiran — Batas Verifikasi

- **Diverifikasi langsung di source code (`main` @ `5a3a92e4`):** struktur monorepo, `PAGE_MAP.md`, `schema.ts` & `_journal.json` (`0132`), `docker-compose.coolify.yml`, `apps/admin/lib/{auth,rbac-policy,plugins/registry,actions/transfer-payment,actions/affiliates}.ts`, `apps/super-admin/lib/{platform-auth,route-roles,actions}.ts`, `apps/storefront/src/pages/{checkout,checkout/sukses,produk/[handle],affiliate}.astro`, `apps/admin/app/api/public/{order,ongkir,pay/callback,pay/retry}/route.ts`, `apps/account/src/{middleware,lib/availability,data/account,data/orders}.ts`, `apps/affiliate/src/{middleware,data/auth,data/affiliate}.ts`, serta `BUILD-LOG.md` & `git log`.
- **Tidak dijalankan pada pass read-only ini:** `npm test` / `npm run test:db`, `verify-rls`, `npm audit`, inspeksi SSH langsung ke VPS produksi, dan uji browser live. Angka tes (`292/292` file, `2.637` tes) dan metrik VPS (`28%` disk, `probeOk: true` O2) bersumber dari entri `BUILD-LOG.md` 2026-12-01/02.

---

## Catatan Review Ulang (diisi saat review)

**Status:** ⏳ Belum direview. Saat review, centang tiap butir, catat keputusan di sini, lalu pindahkan task yang disetujui ke root `TASKS.md` / `specs/docs/TASKS.md`.

**A. Klaim yang perlu diverifikasi ulang sebelum dipercaya**
- [ ] Angka tes & metrik VPS diambil dari `BUILD-LOG.md`, bukan dijalankan ulang — jalankan `npm run test:db` dan `ops/tokophi-probe.sh` saat review.
- [x] **SOM-4 (direview 2026-12-02):** klaim "belum dibangun" salah sejak PR #528 dan sudah dikoreksi di Ringkasan, 1.3, 2A, 3A, 5.1, 5.2 dan 5.3. Detail: "Hasil Review — SOM-4" di bawah.
- [x] **JWT `aud` (direview 2026-12-02):** dikonfirmasi tanpa `aud`, tetapi tidak dapat dipertukarkan untuk akses. Turun dari 🟠 ke 🟡 hardening. Detail di "Hasil Review — `aud` JWT".
- [x] **`CRON_SECRET` (direview 2026-12-02):** fail-closed di produksi. Bukan celah. Detail di "Hasil Review — `CRON_SECRET`".
- [x] **SF-REDESIGN-C (direview 2026-12-02):** live sejak 2026-11-05 (PR #451). Sisa fase 6 & 7. Detail di "Hasil Review — SF-REDESIGN-C".
- [x] **Gerbang SOM-8 (direview 2026-12-02):** **belum ada** booking Mengantar nyata, SPX maupun SPX-COD. Detail di "Hasil Review — Gerbang SOM-8".

**B. Keputusan owner yang dibutuhkan**
- [ ] Urutan prioritas Gelombang 0–3 (Bagian 5.2) disetujui / diubah.
- [ ] `D1` diskon terjadwal · `D2` Halaman SEO · `D3` kategori otomatis · `D4` tampilan role & mobile Super Admin · `OD-A1` affiliate paid-then-returned.
- [ ] Pilihan provider email/WA (Bagian 5.1, enabler 1).
- [ ] Halaman publik `/lacak` dibangun dulu atau langsung aktivasi Akun TokoΦ.
- [ ] Drift dokumen di Bagian 5.3 dirapikan sekarang atau bertahap.

**C. Hasil review**
- Tanggal review: 2026-12-02 — **sebagian** (SOM-4, `CRON_SECRET`, JWT `aud`, gerbang SOM-8, SF-REDESIGN-C; tinggal suite penuh + probe produksi di A, dan seluruh B).
- Reviewer: Main Session atas perintah owner ("cek SOM-4 dulu", "lanjut cek CRON_SECRET dan aud JWT", "lanjut cek booking SPX & SPX-COD dan status SF-REDESIGN-C").
- Keputusan & task yang dibuat: belum ada; hasil dicatat di bawah sebagai bahan keputusan. Satu koreksi status dilakukan langsung: baris `SF-REDESIGN-C` di `specs/docs/TASKS.md` (`[~]` "LOCAL ONLY" → fase 1–5 live, fase 6–7 terbuka).

### Hasil Review — SOM-4 (2026-12-02, `main` @ `6f904378`)

**Kesimpulan:** SOM-4 sudah dibangun dengan rapi dan aman di level kode, tetapi **belum terbukti di produksi**. Status: ✅ kode · ⏳ go-live.

**Diverifikasi di kode:**
- **Lokasi:** `apps/admin/lib/plugins/autolaris/{index,wire,sync}.ts`, terdaftar di `registry.ts`. Hook yang dipakai: `paymentMethods`, `startPayment`, `retryPayment`, `handleCallback`, dan `reconcilePendingPayments` (hook baru, dipanggil dari `/api/cron/plugins`). Tanpa tabel atau migrasi baru (tetap 100 tabel / 133 migrasi).
- **Kunci per toko:** API key + `callback_secret` disegel AES-256-GCM di `store_plugins.secret_enc`. `callback_handle` berupa 24-hex acak. Kunci AutoLaris platform tidak pernah dibaca (`sync.ts` §1).
- **Callback** `POST /api/public/pay/callback/[plugin]/[handle]`:
  - rate limit 60/menit per IP;
  - handle → tepat satu baris `store_plugins` (2 hasil = 404);
  - auth hanya lewat HMAC `?cb=` per pembayaran atau header `x-callback-token` dengan secret milik toko itu; tidak ada pintu `?token=`;
  - pencarian pembayaran dibatasi ke `store_id` toko pemilik handle; `reff` harus sama dengan ref yang ditandatangani;
  - nominal harus persis sama, kalau tidak di-*ignore* dan dicatat.
- **Settlement** (`lib/plugin-payment-settlement.ts`): satu transaksi dengan `FOR UPDATE` pada order. `payments` di-CAS ke `berhasil`, `financial_status='dibayar'`, `baru → diproses` lewat `applyOrderStatusChange` (writer tunggal), satu baris audit, **0 `ledger_entries`**. Plugin tidak pernah menulis `orders`/`payments` sendiri (ADR 0021 §2.7 terjaga).
- **Advice:** auto-settle hanya untuk `00/PAID` yang masih dalam `expires_at`. `PAID` lewat batas waktu atau status yang tidak jelas ditahan untuk konfirmasi manual seller (`confirmAutolarisPaymentManual`, `orders:write`).
- **Hak akses:** kelola kunci plugin = `plugins:manage` (owner-only). Cek Advice dan konfirmasi manual = `orders:write`.

**Dijalankan:** `vitest` untuk `apps/admin/lib/plugins`, `app/api/public/pay/callback`, `provider-label.test.ts`, `no-platform-autolaris-in-orders.test.ts` di DB tes sekali pakai (`ai-testdb`, PG16): **15/15 file, 109/109 tes lulus**. Suite penuh dan browser QA tidak dijalankan ulang; angka di commit PR #528 (295 file / 2.663 tes, 16/16 render) belum diverifikasi ulang.

**Masih terbuka (masuk Gelombang 1):**
1. ~~Deploy belum tercatat.~~ ✅ **Terjawab 2026-12-02:** container `admin` dan `storefront` di produksi menjalankan image `5076a47b` (PR #528). SOM-4 sudah live; yang belum hanya transaksi nyata.
2. **Belum ada pembayaran nyata/sandbox per channel** dengan kunci toko uji (acceptance spec §8). Commit hanya mencatat QA headless dan tes unit/DB.
3. **Jawaban AutoLaris §5.3 tidak tercatat:** 1 akun per seller, `callback_url` per transaksi dihormati per akun, dan fee per akun. Kode mengandalkan `callback_url` per transaksi. Kalau AutoLaris ternyata memakai satu callback per akun, desain handle per toko perlu dicek ulang.
4. **Bayar setelah order dibatalkan** `[INFERENCE, perlu dicek]`: kalau callback `paid` datang untuk order `batal`/`retur`, pembayaran tetap jadi `berhasil` tetapi status order tidak berubah. Antrean refund platform sudah dibekukan (SOM-6a), jadi seller harus mengembalikan dana sendiri. Belum terlihat penanda khusus di `/pesanan/[id]` untuk kasus "lunas setelah batal". Cek tampilannya dan putuskan perlu badge atau tidak.
5. **Lingkungan tes:** DB bersama `tokophi_test` di workstation gagal migrasi (`relation "signup_codes" does not exist`), sehingga tes DB di-*skip* diam-diam pada `npx vitest` biasa. Gunakan `ai-testdb` atau buat ulang DB itu (perlu persetujuan, karena bisa dipakai agent lain).

### Hasil Review — `CRON_SECRET` (2026-12-02)

**Kesimpulan:** ✅ bukan celah. Klaim report sebelumnya ("default kosong berbahaya") **dibatalkan**.

- Semua route cron (`billing`, `domains`, `order-expiry`, `payment-advice`, `plugins`, `tracking`, `tracking-events`) dan `/api/health/env` melewati satu gerbang yang sama, `cronAuthorized()` di `apps/admin/lib/cron-auth.ts`.
- Saat `CRON_SECRET` kosong dan `NODE_ENV === "production"`, fungsi itu mengembalikan `false` dan mencatat `CRON_SECRET unset in production — REJECTING`. Bebas tanpa secret hanya di dev/local.
- Container admin memang jalan dengan `NODE_ENV=production` (`apps/admin/Dockerfile:16`).
- Secret hanya dibaca dari header `x-cron-secret`, dibandingkan dengan `timingSafeEqual`. `?secret=` ditolak dan dicatat.
- **Dijalankan:** `apps/admin/lib/cron-auth.test.ts` **16/16 lulus**, termasuk kasus produksi tanpa secret.
- **Sisa kecil (opsional):** `${CRON_SECRET:-}` di compose membuat deploy tanpa secret tetap sukses, lalu semua cron ditolak diam-diam (terlihat sebagai cron merah di Super Admin → Analitik → Sistem). Ganti ke `${CRON_SECRET:?CRON_SECRET must be set}` kalau ingin gagal di saat deploy. Ini soal operasional, bukan keamanan.

### Hasil Review — `aud` JWT (2026-12-02)

**Kesimpulan:** 🟡 hardening prioritas rendah, **bukan kebocoran**. Turun dari 🟠.

**Fakta di kode:**
- Lima jenis token ditandatangani dengan `AUTH_SECRET` (HS256):

| Token | Tempat | `aud` |
|---|---|---|
| Sesi Seller | `apps/admin/lib/auth.ts` `signSession` | ❌ tidak ada |
| Sesi Super Admin | `apps/super-admin/lib/platform-auth.ts` `signPlatformSession` | ❌ tidak ada |
| Recovery keranjang | `packages/lib/src/recovery.ts` | ❌ tidak ada (dibatasi `st` = store) |
| Chat pengunjung | `apps/storefront/src/lib/chat.ts` | ✅ ada |
| Sesi Akun TokoΦ | `apps/account/src/lib/session.ts` | ✅ `ACCOUNT_AUDIENCE` (kunci turunan) |

- Impersonation sekarang memakai grant opaque sekali pakai, bukan JWT, jadi tidak termasuk daftar ini.

**Kenapa tidak bisa dipakai untuk masuk:**
- `getSession()` (Seller) menolak token tanpa `userId`+`storeId`, lalu membaca ulang `store_users` + `users.password_changed_at`. Token chat/recovery/Super Admin tidak punya field itu, jadi ditolak.
- `getPlatformSession()` (Super Admin) menolak token tanpa `adminId`, lalu membaca ulang `platform_admins`. Sesi Seller tidak punya `adminId`.
- Cookie berbeda (`session` vs `platform_session`) dan host berbeda (`app.` vs `rich.`).

**Celah sempit yang tersisa:** middleware edge (`apps/admin/middleware.ts:23`, `apps/super-admin/middleware.ts:35`) hanya mengecek tanda tangan. Diuji dengan `jose`: token recovery dan token chat (ber-`aud`) **lolos** cek `jwtVerify(…, { algorithms: ["HS256"] })` tanpa opsi `audience`. Dampaknya hanya request sampai ke layout/halaman, lalu ditolak di `getSession()`/`platformRouteGate` (redirect ke `/api/auth/signout`). Route yang hanya mengandalkan middleware (mis. `/api/csp-report`) cuma menulis satu baris log.

**Rekomendasi (jika dikerjakan):** tambahkan `aud` (`tokophi:seller`, `tokophi:platform`, `tokophi:recovery`) saat sign dan wajibkan di semua `jwtVerify`, termasuk middleware. Konsekuensi: semua sesi aktif ter-logout sekali (paling lama 7 hari jika dibuat masa transisi yang menerima token lama). Tidak mendesak.

### Hasil Review — Gerbang SOM-8: booking SPX & SPX-COD (2026-12-02)

**Kesimpulan:** ❌ **belum terpenuhi.** Tidak ada satu pun booking Mengantar nyata di produksi, baik non-COD maupun COD. Kode COD Mengantar (SOM-8) sudah merged, tetapi gerbang yang disyaratkan ADR 0023 fase 3 (satu booking SPX dan satu SPX-COD, owner-approved, terkirim, uang COD terlihat di dompet Mengantar seller) belum pernah dijalankan.

**Sumber bukti:**
- **Dokumen:** tidak ada entri `BUILD-LOG.md` yang mencatat booking Mengantar nyata di produksi. Yang tercatat hanya:
  - E2E sandbox (JT drop-off, booking + cancel + simulasi DELIVERED);
  - probe O2 origin produksi 2026-12-01 (hanya `partnerListSellers`, tanpa booking).
- **DB lokal** (salinan produksi, query `begin read only` lalu `rollback`, tanpa data pribadi). Batas: order terbaru di salinan ini 2026-12-01 07:21 UTC, jadi apa pun setelah itu tidak terlihat.
  - `shipment_bookings`: **0 baris**.
  - Order bertanda Mengantar: **1**, yaitu test order `PHI-555925447U5H` (2026-11-13). Status `batal`, QRIS `gagal`, tanpa `mg_order_id`, tanpa resi. Booking-nya tidak pernah dibuat.
  - Order dengan resi: 4, semuanya `shipping_provider` NULL (era KiriminAja lama).
  - `store_mengantar_accounts` (env produksi): 1 `connected` (toko demo) + **9 `pending`**. Sebagian besar toko belum punya akun Mengantar aktif.

**Implikasi:**
1. Setelah KiriminAja dihapus (SOM-9), satu-satunya jalur kirim adalah Mengantar, padahal jalur itu belum pernah dibuktikan dengan satu paket nyata. Booking pertama yang nyata akan datang dari pembeli sungguhan, kecuali uji coba dijalankan lebih dulu.
2. 9 toko masih `pending` di Mengantar. Toko-toko ini belum bisa booking atau menawarkan COD lewat Mengantar sampai akunnya `connected`.
3. Mekanisme partner share (`mg_*` di `shipment_bookings`) juga belum pernah terisi data nyata.

**Langkah yang disarankan (butuh persetujuan owner, karena uang nyata):**
1. ~~Cek dulu di produksi~~ ✅ **Sudah dicek 2026-12-02**, hasilnya sama dengan salinan lokal (lihat "Hasil Review — Produksi: booking Mengantar & 9 akun `pending`").
2. Toko demo: 1 order SPX prepaid (transfer) → booking → resi terbit lewat `cron-tracking` → cancel atau kirim sungguhan.
3. Toko demo: 1 order SPX-COD → booking → terkirim → uang COD terlihat di dompet Mengantar seller (kartu `[data-mengantar-invoices]`).
4. Catat ketiganya di `BUILD-LOG.md`, lalu tandai gerbang SOM-8 selesai.
5. ~~Selidiki kenapa 9 akun Mengantar masih `pending`~~ ✅ **Ketemu:** semuanya `awaiting_consent` (lihat bagian di bawah).

### Hasil Review — SF-REDESIGN-C (2026-12-02)

**Kesimpulan:** 🟢 **sudah live**, klaim report awal ("belum digabungkan ke produksi") **salah**. Hanya fase 6 & 7 yang belum.

**Bukti:**
- `565d6880` (fase 1–5) dan merge PR #451 (`0e4d950a`) ada di `main`.
- `BUILD-LOG.md` 2026-11-05 12:25 UTC: #451 dideploy ke produksi. Semua container sehat, probe exit 0, dan `batiknusantara.tokophi.id` diperiksa di 390 + 1440 px.
- `BUILD-LOG.md` 2026-11-05 12:45 UTC: monochrome reset dijalankan di produksi atas perintah owner ("ya reset keseluruhan"). 3 toko di-reset, dengan dry-run lebih dulu.
- Cek hari ini: `https://batiknusantara.tokophi.id/` → HTTP 200, markup memakai ikon keranjang Lucide (`lucide-shopping-cart`) dari pass presisi redesign.
- Sesudah #451, sudah ada 14 commit lain yang menyentuh `apps/storefront/src`. Redesign kini menjadi dasar storefront.

**Yang belum (dari task aslinya):**
- **Fase 6:** preset 6-section di `tema-platform` + tombol Tema "Pakai susunan baru". Tidak ada kode untuk tombol itu.
- **Fase 7:** `dotuiux compare` + review visual independen sesudah deploy.
- Checkout sengaja tidak di-redesign (ditahan owner 2026-11-05).
- Catatan lama dari review #451 yang belum ditutup: baris COD di announcement bar/PDP membaca switch toko ∧ platform, bukan kurir COD toko. Toko tanpa kurir COD aktif bisa menampilkan "COD" yang tidak ditawarkan checkout. Setelah SOM-8, ini perlu dicek ulang terhadap `store_settings.cod_couriers`.

**Koreksi yang dilakukan:** baris `SF-REDESIGN-C` di `specs/docs/TASKS.md` masih bertuliskan "LOCAL ONLY until owner review" dan "Status 2026-11-04". Sudah diperbarui: fase 1–5 live, fase 6–7 terbuka, status tetap `[~]`.

### Hasil Review — Produksi: booking Mengantar & 9 akun `pending` (2026-12-02)

**Cara cek:** SSH ke `tokophi-new-ops`, `psql` ke container `postgres-*` produksi, semua query di dalam `begin read only` … `rollback`, hanya angka agregat (tanpa email, HP, atau nama toko). Image yang sedang jalan di produksi: `5076a47b` (artinya PR #528 / SOM-4 **sudah terdeploy**, sehingga butir "deploy belum tercatat" di Hasil Review SOM-4 terjawab).

**1. Booking Mengantar di produksi: 0.** Sama dengan salinan lokal.

| Data | Produksi |
|---|---|
| Order terbaru | 2026-12-01 07:21 UTC (sejak itu tidak ada order baru) |
| `shipment_bookings` | **0** |
| Order dengan `mg_order_id` | **0** |
| Order sejak 2026-12-01 | 1, dengan `shipping_provider = kiriminaja` (masuk sebelum SOM-9 dideploy) |
| Cron `tracking` | sehat, terakhir jalan 2026-12-02 11:58 UTC, `ok = true` |

Kesimpulan: gerbang SOM-8 **belum terpenuhi** (terkonfirmasi di produksi, bukan hanya salinan lokal).

**2. Kenapa 9 akun masih `pending`: semuanya menunggu persetujuan pemilik toko.**

| Fakta (produksi) | Nilai |
|---|---|
| Akun `connected` | 1 (toko demo, consent tercatat sejak 2026-11-12) |
| Akun `pending` | 9, **semuanya** `last_error_code = awaiting_consent` |
| `consented_at` pada 9 akun itu | **kosong semua** |
| `consent_source` | `operator`, `consent_by` kosong |
| Dibuat | 2026-12-01 13:55:07 UTC, kesembilannya dalam 0,2 detik |
| `attempts` | 0 (belum pernah satu kali pun memanggil API Mengantar) |
| `retry_after_at` | 2026-12-31 14:05 UTC (diparkir 30 hari) |
| Status toko | 9 toko `active` dan sudah disetujui TokoΦ; dibuat 2026-08-06 s/d 2026-09-02 (toko lama, bukan pendaftar baru) |
| Toko tanpa baris akun Mengantar | 8, semuanya `suspended` |

**Mekanisme (dibaca di kode `packages/db/src/mengantar-account.ts`):**
- `connectStoreMengantar` mewajibkan **consent pemilik toko** sebelum memanggil API Mengantar. Ini syarat dari dokumen partner Mengantar: pemilik harus menyetujui Syarat & Ketentuan serta Kebijakan Privasi Mengantar di pihak kita (baris 400–415).
- Consent hanya tercatat kalau ada `actorUserId`, yaitu pemilik yang mendaftar lewat `/daftar` dengan centang consent, atau pemilik yang menekan **"Hubungkan Mengantar"** di Pengaturan → Pengiriman.
- Baris yang dibuat oleh operator (Super Admin), approval, retry, atau cron **tidak membawa consent**. Akibatnya baris itu diparkir `awaiting_consent` selama 30 hari dan baru diproses lagi kalau pemilik mengklik.
- Kesembilan toko adalah toko lama (sebelum SOM-7a, yang mewajibkan consent saat daftar). Barisnya dibuat sekaligus oleh jalur operator saat masa go-live 2026-12-01 (sumbernya `enqueueMengantarConnect(…, { source: "operator" })` atau sejenisnya; satu catatan `platform_activity` yang menyebut ini tidak ditemukan).
- **Ini perilaku yang disengaja, bukan bug.** TokoΦ tidak boleh mendaftarkan email dan HP pemilik ke Mengantar tanpa persetujuannya.

**Dampak nyata:**
- Sejak SOM-9 (Mengantar satu-satunya jalur kirim), `quoteShipping` → `openStoreMengantar` gagal untuk toko yang akunnya belum `connected`. Akibatnya **checkout 9 toko aktif itu tidak bisa menghitung ongkir, jadi pembeli tidak bisa memesan sama sekali** (COD, transfer, maupun QRIS/VA). Tidak ada order baru di produksi sejak 2026-12-01 07:21 UTC.
- Seller sudah diberi tahu lewat banner: `mengantar-readiness.ts` menampilkan "Akun Mengantar toko menunggu persetujuan pemilik di Pengaturan → Pengiriman. Sementara itu ongkir checkout belum aktif …" dengan tombol perbaikan `akun`. Pesan itu hanya terlihat kalau pemilik membuka Dashboard Seller.
- Kesiapan 9 toko itu sendiri: hanya **1** yang sudah mengisi alamat pickup ber-area Mengantar, 5 punya produk, 0 mengaktifkan COD, dan 1 punya order dalam 30 hari terakhir. Jadi sebagian besar memang toko yang belum aktif berjualan.

**Yang bisa dilakukan (keputusan owner):**
1. **Hubungi 9 pemilik toko** (terutama 1 toko yang alamat pickup-nya sudah lengkap dan masih ada order dalam 30 hari) agar membuka Pengaturan → Pengiriman dan menekan "Hubungkan Mengantar". Tidak perlu perubahan kode.
2. **Jangan** memaksa consent dari sisi operator atau lewat SQL. Itu melanggar syarat partner Mengantar dan UU PDP (data pemilik dikirim ke pihak ketiga tanpa persetujuan).
3. Opsional (kode): tampilkan banner yang sama juga di halaman yang pasti dilihat pemilik (misalnya setelah login), dan/atau buat catatan `platform_activity` saat operator membuat baris akun massal, supaya asal-usulnya tercatat.
4. Setelah minimal 1 toko `connected` dan alamat pickup-nya lengkap, jalankan uji booking SPX dan SPX-COD (langkah 2–3 di atas) di toko demo dulu.
