// The pre-purchase questions a seller (or an AI answer engine, on their behalf) asks about TokoΦ,
// answered in one self-contained paragraph each. ONE source for the visible <details> list on /harga/
// AND its FAQPage JSON-LD, so the structured data can never say something the page does not
// (Google: "markup must match visible content").
//
// Every figure is read from the module that enforces it (lib/offer.ts -> @tokophi/lib), never retyped.
import { COD, COURIER_COUNT, COURIER_NAMES, FEES, PRICE, VA_BANKS } from "./offer";

export type Faq = { q: string; a: string };

export const FAQ: readonly Faq[] = [
  {
    q: "Apa itu TokoΦ?",
    a: `TokoΦ adalah platform toko online untuk penjual di Indonesia. Anda mendapat toko di alamat sendiri, checkout dengan Transfer Bank langsung ke rekening Anda dan COD, ongkir otomatis dari ${COURIER_COUNT} kurir ekspedisi, program afiliasi bawaan, serta Dashboard Seller untuk mengelola pesanan, produk, dan tim.`,
  },
  {
    q: "Berapa biaya TokoΦ per bulan?",
    a: `Satu paket dengan semua fitur terbuka: ${PRICE.monthly} per bulan atau ${PRICE.annual} per tahun (setara ${PRICE.annualPerMonth} per bulan, hemat ${PRICE.annualDiscountPct}). Tersedia uji coba gratis ${PRICE.trialDays} hari tanpa kartu kredit, dan TokoΦ tidak memotong komisi dari hasil penjualan Anda.`,
  },
  {
    q: "Apakah toko online di TokoΦ bisa COD?",
    a: `Bisa. COD tersedia untuk ${COD.provinces.length} provinsi (${COD.provinces.join(", ")}) dengan nilai pesanan sampai ${COD.cap}. ${COD.courier} menyala sebagai bawaan, dan kurir COD lain bisa Anda nyalakan sendiri di Pengaturan → Pengiriman. Pilihan COD hanya tampil di checkout bila rute tujuan didukung kurir.`,
  },
  {
    q: "Apakah perlu mendaftar payment gateway sendiri?",
    a: "Tidak wajib. Pembeli bisa langsung membayar lewat Transfer Bank ke rekening toko Anda tanpa biaya admin, lalu Anda menandai pesanan lunas satu klik. Jika ingin menerima QRIS dan Virtual Account otomatis, Anda tinggal menyalakan plugin payment gateway memakai akun Anda sendiri dengan biaya Rp0 dari TokoΦ.",
  },
  {
    q: "Kurir apa saja yang tersedia?",
    a: `Ada ${COURIER_COUNT} kurir ekspedisi yang siap dijemput: ${COURIER_NAMES.join(", ")}. Ongkir dihitung otomatis dari alamat penjemputan toko Anda ke kecamatan pembeli, dan nomor resi terisi sendiri setelah kurir menerima permintaan jemput.`,
  },
  {
    q: "Apakah uang penjualan ditahan oleh TokoΦ?",
    a: "Tidak. Pembayaran Transfer Bank masuk langsung ke rekening bank toko Anda, pembayaran plugin QRIS/VA cair langsung ke akun payment gateway milik Anda, dan dana COD cair ke saldo akun pengiriman milik toko Anda. TokoΦ hanya menagih biaya langganan.",
  },
  {
    q: "Apakah pembeli harus membuat akun untuk belanja?",
    a: "Tidak. Pembeli cukup mengisi nama, nomor WhatsApp, dan alamat pengiriman lengkap sampai kecamatan dan kode pos; ongkir langsung muncul di halaman yang sama dan pesanan langsung tercatat di Dashboard Seller.",
  },
  {
    q: "Apakah bisa memakai domain sendiri dan membuka program afiliasi?",
    a: "Bisa keduanya. Setiap toko langsung mendapat alamat namatoko.tokophi.id sekaligus bisa menyambungkan domain milik Anda sendiri. Anda juga bisa mengaktifkan program afiliasi toko sehingga reseller atau kreator mendapat link rujukan dan komisi otomatis.",
  },
] as const;

/**
 * /pembayaran-pengiriman/ — how sellers phrase payment, COD and shipping questions to a search box or an
 * AI assistant. Same rules: one self-contained paragraph, figures from enforced constants.
 */
export const PAYMENT_FAQ: readonly Faq[] = [
  {
    q: "Bagaimana cara membuat toko online yang bisa COD?",
    a: `Di TokoΦ, simpan alamat penjemputan toko lalu nyalakan COD di Pengaturan → Pengiriman. ${COD.courier} aktif sebagai kurir COD bawaan dan kurir COD lain bisa ditambahkan. COD berlaku untuk ${COD.provinces.length} provinsi (${COD.provinces.join(", ")}) dengan nilai pesanan sampai ${COD.cap}.`,
  },
  {
    q: "Berapa biaya COD di TokoΦ dan siapa yang membayar?",
    a: `Biaya COD dibayar pembeli: ${FEES.cod}. Biaya ini tampil terpisah di checkout sebelum pembeli menekan tombol pesan, sehingga penjual tidak menanggung biaya tersebut.`,
  },
  {
    q: "Ke mana uang hasil penjualan masuk?",
    a: "Pembayaran Transfer Bank masuk langsung ke rekening bank toko Anda tanpa mampir ke TokoΦ. Transaksi plugin QRIS dan Virtual Account cair langsung ke akun payment gateway milik Anda, sementara dana COD cair ke saldo akun pengiriman milik toko Anda.",
  },
  {
    q: "Bisakah pembeli membayar dengan QRIS atau Virtual Account?",
    a: `Bisa, lewat plugin payment gateway memakai akun Anda sendiri di menu Toko Online → Plugin. Channel seperti QRIS dan Virtual Account (${VA_BANKS.join(", ")}) dapat dinyalakan sesuai akun gateway Anda, dengan biaya Rp0 dari TokoΦ; tarif transaksi mengikuti penyedia gateway Anda.`,
  },
  {
    q: "Bagaimana ongkos kirim dihitung?",
    a: `Ongkir dihitung otomatis dari alamat penjemputan toko ke kecamatan pembeli untuk setiap kurir yang Anda nyalakan dari ${COURIER_COUNT} kurir ekspedisi yang tersedia. Pembeli memilih layanan dan melihat ongkir pastinya di checkout sebelum memesan.`,
  },
  {
    q: "Apakah penjual perlu punya akun di setiap kurir?",
    a: "Tidak. Booking penjemputan, nomor resi otomatis, pelacakan status paket, dan cetak label pengiriman semuanya diurus dari Dashboard Seller lewat satu akun pengiriman milik toko, sehingga Anda tidak perlu mendaftar terpisah ke tiap kurir.",
  },
] as const;

/** FAQPage JSON-LD built from the SAME array the page renders. */
export const faqJsonLd = (items: readonly Faq[] = FAQ) => ({
  "@type": "FAQPage",
  mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
});
