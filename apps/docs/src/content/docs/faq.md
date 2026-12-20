---
title: Pertanyaan yang sering muncul
seoTitle: "FAQ TokoΦ: Pertanyaan Seller, Afiliasi, dan Pembeli"
description: Jawaban singkat untuk pertanyaan yang sering muncul soal Dashboard Seller, pengiriman Mengantar, pembayaran AutoLaris, Program Afiliasi, dan Akun Pembeli.
verified: 2026-12-19
---

## Akun dan toko

### Kenapa tombol simpan ditolak?

Toko baru ditinjau dulu oleh tim TokoΦ, biasanya dalam 1×24 jam. Selama menunggu, Anda bisa melihat semua menu namun belum bisa menyimpan. Hal yang sama terjadi jika masa tenggang langganan sudah lewat. Periksa spanduk status di bagian atas Dashboard Seller.

### Status di Langganan tertulis Menunggu review

Itu normal untuk toko yang baru mendaftar dan belum selesai ditinjau. Anda tidak perlu membayar apa pun untuk membuka tinjauan — status berubah sendiri menjadi uji coba begitu toko disetujui.

### Apakah ada email saat toko disetujui?

Belum. Masuk lagi ke Dashboard Seller; begitu pesan kuning "Menunggu persetujuan" hilang, toko Anda sudah aktif.

### Saya lupa kata sandi akun Seller

Untuk akun Seller, belum ada tombol lupa kata sandi mandiri. Anda bisa menekan tautan **Butuh bantuan masuk?** di layar masuk Seller (`app.tokophi.com/login`), lalu menghubungi tim TokoΦ lewat halaman [Kontak](https://tokophi.com/kontak/), atau meminta Pemilik toko membuka tiket di [**Bantuan**](https://app.tokophi.com/bantuan) bila Anda anggota tim. *(Khusus akun afiliator di `affiliate.tokophi.com`, tersedia tautan **Lupa kata sandi** via email.)*

### Bisakah mengganti alamat `.tokophi.id`?

Alamat bawaan `nama-toko.tokophi.id` tidak bisa diganti. Anda dapat memasang domain sendiri melalui **Pengaturan → Domain**. Lihat [Pasang domain sendiri](/tampilan/domain-sendiri/).

## Produk dan tampilan

### Produk saya tidak muncul di toko

Pastikan status produk **Aktif**, bukan **Draft** (produk hasil impor CSV selalu mulai sebagai **Draft**). Jika yang dimaksud adalah halaman kategori, pastikan kategori berstatus terbit dan produk sudah termasuk di dalamnya lewat **Produk → Kategori** (dipilih pada kategori **Manual** atau cocok dengan kondisi kategori **Otomatis**). Lihat [Buat kategori dan isi produknya](/produk/kategori/).

### Bisakah mengimpor banyak produk sekaligus dari CSV?

Ya. Buka **Produk**, klik **Impor**, unduh file template (`template-impor-produk.csv`), lalu unggah CSV maksimal **200 produk** (512 KB). Semua produk hasil impor masuk sebagai **Draft** agar bisa Anda lengkapi foto dan variannya sebelum ditayangkan. Lihat [Impor produk dari CSV](/produk/impor-csv/).

### Foto tidak bisa diunggah di produk baru

Foto produk baru bisa diunggah setelah produk disimpan satu kali. Klik **Simpan** terlebih dahulu, lalu unggah foto pada halaman editor yang terbuka.

### Perubahan tampilan toko belum tampil

Di Store Builder (**Toko Online → Tema**), perubahan baru tayang ke pembeli setelah Anda menekan **Publish** pada template yang bertanda **Default**.

## Pengiriman dan COD

### Ongkir di checkout terlalu mahal atau murah

Periksa berat dan dimensi paket di editor produk. Berat kosong dihitung 500 g, dan paket berukuran besar dihitung dengan berat volumetrik (`P × L × T ÷ 6.000`). Periksa juga alamat gudang di langkah **1 Alamat gudang** pada **Pengaturan → Pengiriman**.

### Kenapa COD tidak muncul di checkout?

COD hanya tampil jika seluruh syarat terpenuhi: akun Mengantar toko terhubung, saklar **Terima COD** menyala di **Pengaturan → Pengiriman**, kurir COD aktif (**SPX** aktif bawaan), tujuan berada di enam provinsi Jawa yang didukung rute COD kurir, dan total pesanan maksimal **Rp2.000.000**. Halaman checkout memberi tahu pembeli syarat mana yang belum terpenuhi.

### Resi belum terbit

Itu normal. Nomor resi terbit setelah kurir menerima permintaan penjemputan, biasanya beberapa menit kemudian. TokoΦ memeriksa otomatis setiap 15 menit, atau Anda bisa klik **Ambil resi**.

### Kapan kurir menjemput paket?

Kurir dijadwalkan menjemput **besok pukul 10.00 WIB** di alamat gudang toko Anda.

## Pembayaran, uang, dan plugin

### Cara menerima Transfer Bank langsung

Isi nama bank, nomor rekening, dan nama pemilik di **Pengaturan → Rekening**, nyalakan **Terima Transfer Bank di checkout**, lalu klik **Simpan rekening**. Setelah pembeli mentransfer dan mengirim bukti lewat WhatsApp, cocokkan mutasi rekening Anda lalu klik **Tandai lunas** di detail pesanan.

### Cara mengaktifkan QRIS dan Virtual Account

Aktifkan plugin **AutoLaris Payment Gateway** di [Toko Online → Plugin](/tampilan/plugin/) memakai API Key H2H dari akun AutoLaris milik toko Anda sendiri. TokoΦ tidak memungut biaya admin tambahan (`Rp0`), dan dana masuk langsung ke akun AutoLaris Anda.

### Di mana menu Saldo?

Sejak 1 Desember 2026, TokoΦ tidak lagi menahan dana hasil penjualan maupun membuka penarikan saldo baru. Transfer Bank masuk langsung ke rekening Anda, QRIS/VA masuk ke akun AutoLaris Anda, dan COD cair ke saldo Mengantar toko Anda. Karena tidak ada saldo yang dipegang TokoΦ, menu Saldo sudah dihapus; lihat [Ke mana uang penjualan masuk](/uang/saldo-dan-penarikan/).

### Di mana saya menarik dana COD?

Dana COD masuk langsung ke saldo akun **Mengantar** milik toko Anda. Ringkasan tagihan dan pencairan COD tampil baca-saja di **Pengaturan → Pengiriman**; penarikan dilakukan langsung dari aplikasi atau dashboard Mengantar Anda.

## Program Afiliasi dan Akun Pembeli

### Bagaimana cara mengaktifkan Program Afiliasi?

Buka **Pelanggan → Affiliate → Pengaturan**, nyalakan **Aktifkan program affiliate**, atur persentase komisi dan masa tahan retur, lalu klik **Simpan**. Pembayaran komisi dilakukan langsung oleh Seller di luar TokoΦ setelah statusnya **Siap dibayar**. Lihat [Kelola program afiliasi](/afiliasi/kelola-program/).

### Apakah pembeli wajib punya Akun TokoΦ untuk belanja?

Tidak pernah. Pembeli selalu bisa berbelanja sebagai **Tamu** tanpa login. **Akun TokoΦ** (`account.tokophi.com`) bersifat opsional pasca-checkout untuk memantau pesanan lintas toko, dan saat ini masih menunggu jadwal pembukaan resmi untuk umum. Lihat [Akun Pembeli](/akun-pembeli/).
