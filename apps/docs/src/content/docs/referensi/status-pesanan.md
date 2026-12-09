---
title: Status pesanan
seoTitle: "Arti Status Pesanan: Baru, Diproses, Dikirim, Selesai"
description: Arti enam status pesanan di Dashboard Seller, tab yang menampilkannya, perpindahan status yang diizinkan, serta dampaknya pada stok dan komisi.
routes: ["/pesanan"]
verified: 2026-12-09
---

## Arti setiap status

| Status | Artinya | Yang terjadi |
|---|---|---|
| **Baru** | Pesanan baru masuk. | Untuk Transfer Bank, QRIS, atau Virtual Account, tunggu pembayaran lunas atau Anda **Tandai lunas**. Jika tidak dibayar dalam 24 jam, pesanan otomatis **Batal**. |
| **Diproses** | Paket sedang disiapkan atau kurir sudah dipesan. | Memesan kurir otomatis memindahkan pesanan **Baru** ke **Diproses**. |
| **Dikirim** | Paket sudah di tangan kurir. | Diperbarui otomatis dari pelacakan kurir atau lewat **Tandai dikirim**. |
| **Selesai** | Paket diterima pembeli. | Diperbarui otomatis saat kurir melaporkan terkirim, atau lewat **Tandai selesai** (dengan dialog konfirmasi). Pada COD, dana cair di akun Mengantar toko. |
| **Batal** | Pesanan dibatalkan. | Stok kembali ke inventori default, tagihan menunggu dibatalkan, dan komisi afiliasi yang belum dibayar berubah menjadi **Batal**. Status akhir. |
| **Retur** | Paket sudah dikirim lalu kembali ke Anda. | Stok kembali ke inventori default dan komisi afiliasi yang belum dibayar berubah menjadi **Batal**. Status akhir. |

## Tab di halaman Pesanan

| Tab | Isinya |
|---|---|
| **Semua** | Seluruh pesanan toko. |
| **Belum Bayar** | Pesanan Transfer Bank, QRIS, atau Virtual Account yang belum lunas. Jangan dikirim sebelum lunas. |
| **Perlu Dikirim** | Pesanan prabayar yang sudah lunas dan pesanan COD. Ini daftar kerja pengiriman harian Anda. |
| **Dikirim** | Paket sedang dalam perjalanan bersama kurir. |
| **Selesai** | Paket sudah diterima pembeli. |
| **Pengembalian/Pembatalan** | Pesanan berstatus **Batal** dan **Retur**, lengkap dengan ringkasan retur per kurir. |

## Perpindahan yang diperbolehkan

- **Baru** → Diproses, Dikirim, atau Batal
- **Diproses** → Dikirim, Selesai, Batal, atau Retur
- **Dikirim** → Selesai, Batal, atau Retur (hanya bisa kembali ke **Diproses** jika pengiriman kurirnya dibatalkan lewat tombol **Batalkan** di kartu Pengiriman)
- **Selesai** → Retur (hanya otomatis dari pembaruan kurir; bila pembeli mengembalikan barang setelah status Selesai, tangani langsung dengan pembeli)
- **Batal** dan **Retur** adalah status akhir dan tidak bisa diubah lagi.

:::caution[Penting sebelum membatalkan]
Menu **⋯ → Batalkan** di daftar pesanan meminta konfirmasi terlebih dahulu, tetapi **tidak otomatis membatalkan booking kurir**. Jika kurir sudah dipesan, batalkan pengirimannya dulu di halaman detail pesanan. Untuk pesanan yang sudah terlanjur dibayar pembeli, pengembalian dana (refund) dilakukan langsung oleh Seller dari rekening bank atau dashboard AutoLaris toko Anda. Lihat [Tab dan status pesanan](/pesanan/tab-dan-status/).
:::
