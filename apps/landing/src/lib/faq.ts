// The pre-purchase questions a seller (or an AI answer engine, on their behalf) asks about TokoΦ,
// answered in one self-contained paragraph each. ONE source for the visible <details> list on /harga/
// AND its FAQPage JSON-LD, so the structured data can never say something the page does not
// (Google: "markup must match visible content").
//
// Every figure is read from the module that enforces it (lib/offer.ts → @tokophi/lib), never retyped.
import { COD, COURIER_COUNT, COURIER_NAMES, FEES, PRICE, VA_BANKS } from "./offer";

export type Faq = { q: string; a: string };

export const FAQ: readonly Faq[] = [
  {
    q: "Apa itu TokoΦ?",
    a: `TokoΦ adalah platform toko online untuk penjual di Indonesia. Anda mendapat toko di alamat sendiri, checkout dengan Transfer Bank langsung ke rekening Anda dan COD, ongkir otomatis dari ${COURIER_COUNT} kurir, serta Dashboard Seller untuk pesanan, produk, dan pelanggan.`,
  },
  {
    q: "Berapa biaya TokoΦ per bulan?",
    a: `Satu paket dengan semua fitur: ${PRICE.monthly} per bulan atau ${PRICE.annual} per tahun (setara ${PRICE.annualPerMonth} per bulan, hemat ${PRICE.annualDiscountPct}). Ada uji coba gratis ${PRICE.trialDays} hari tanpa kartu kredit, dan TokoΦ tidak memotong komisi dari penjualan.`,
  },
  {
    q: "Apakah toko online di TokoΦ bisa COD?",
    a: `Bisa. COD tersedia untuk ${COD.provinces.length} provinsi (${COD.provinces.join(", ")}) dengan nilai pesanan sampai ${COD.cap}. ${COD.courier} menyala sebagai bawaan, dan kurir COD lain bisa Anda nyalakan sendiri. Pilihan COD hanya muncul di checkout bila rute tujuan didukung kurir.`,
  },
  {
    q: "Apakah perlu mendaftar payment gateway sendiri?",
    a: "Tidak wajib. Pembeli bisa membayar dengan Transfer Bank langsung ke rekening Anda, lalu Anda menandai pesanan lunas dengan satu klik. Kalau ingin QRIS dan Virtual Account otomatis, aktifkan plugin payment gateway dengan akun Anda sendiri.",
  },
  {
    q: "Kurir apa saja yang tersedia?",
    a: `Ada ${COURIER_COUNT} kurir: ${COURIER_NAMES.join(", ")}. Ongkir dihitung otomatis dari alamat penjemputan Anda ke kecamatan pembeli, dan resi terisi sendiri setelah kurir menerima paket.`,
  },
  {
    q: "Apakah uang penjualan ditahan oleh TokoΦ?",
    a: "Tidak. Pembayaran Transfer Bank masuk langsung ke rekening bank toko Anda, dan uang COD dikelola lewat akun kurir agregator milik toko Anda. TokoΦ hanya menagih biaya langganan.",
  },
  {
    q: "Apakah pembeli harus membuat akun untuk belanja?",
    a: "Tidak. Pembeli cukup mengisi nama, nomor WhatsApp, dan alamat lengkap sampai kecamatan dan kode pos; ongkir langsung tampil dan pesanan masuk ke Dashboard Seller.",
  },
  {
    q: "Apakah bisa memakai domain sendiri?",
    a: "Bisa. Setiap toko langsung mendapat alamat namatoko.tokophi.id, dan Anda dapat menyambungkan domain milik Anda sendiri dari Dashboard Seller.",
  },
] as const;

/**
 * /pembayaran-pengiriman/ — how sellers phrase payment, COD and shipping questions to a search box or an
 * AI assistant. Same rules: one self-contained paragraph, figures from enforced constants.
 */
export const PAYMENT_FAQ: readonly Faq[] = [
  {
    q: "Bagaimana cara membuat toko online yang bisa COD?",
    a: `Di TokoΦ, nyalakan COD di Pengaturan → Pengiriman setelah alamat penjemputan disimpan. ${COD.courier} aktif sebagai kurir COD bawaan dan kurir COD lain bisa ditambahkan. COD berlaku untuk ${COD.provinces.length} provinsi (${COD.provinces.join(", ")}) dengan nilai pesanan sampai ${COD.cap}.`,
  },
  {
    q: "Berapa biaya COD di TokoΦ dan siapa yang membayar?",
    a: `Biaya COD dibayar pembeli: ${FEES.cod}. Biaya ini tampil terpisah di checkout sebelum pembeli memesan, jadi penjual tidak menanggungnya.`,
  },
  {
    q: "Ke mana uang hasil penjualan masuk?",
    a: "Pembayaran Transfer Bank masuk langsung ke rekening bank toko Anda tanpa ditampung TokoΦ. Uang COD ditagih kurir lalu masuk ke saldo akun pengiriman milik toko Anda. TokoΦ tidak memotong komisi dari penjualan.",
  },
  {
    q: "Bisakah pembeli membayar dengan QRIS atau Virtual Account?",
    a: `Bisa, lewat plugin payment gateway dengan akun Anda sendiri. Virtual Account tersedia untuk ${VA_BANKS.join(", ")}; tarif standarnya QRIS ${FEES.qris} dan Virtual Account ${FEES.va}. Tanpa plugin, pembeli tetap bisa membayar dengan Transfer Bank langsung ke rekening Anda.`,
  },
  {
    q: "Bagaimana ongkos kirim dihitung?",
    a: `Ongkir dihitung otomatis dari alamat penjemputan toko ke kecamatan pembeli, untuk setiap layanan kurir yang Anda nyalakan dari ${COURIER_COUNT} kurir yang tersedia. Pembeli memilih layanan dan melihat ongkirnya di checkout sebelum memesan.`,
  },
  {
    q: "Apakah penjual perlu punya akun di setiap kurir?",
    a: "Tidak. Booking penjemputan, nomor resi, pelacakan, dan label pengiriman diurus dari Dashboard Seller lewat satu akun pengiriman toko, jadi Anda tidak perlu mendaftar ke tiap kurir.",
  },
] as const;

/** FAQPage JSON-LD built from the SAME array the page renders. */
export const faqJsonLd = (items: readonly Faq[] = FAQ) => ({
  "@type": "FAQPage",
  mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
});
