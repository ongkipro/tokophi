// The pre-purchase questions a seller (or an AI answer engine, on their behalf) asks about TokoΦ,
// answered in one self-contained paragraph each. ONE source for the visible <details> list on /harga/
// AND its FAQPage JSON-LD, so the structured data can never say something the page does not
// (Google: "markup must match visible content").
//
// Every figure is read from the module that enforces it (lib/offer.ts → @tokophi/lib), never retyped.
import { COD, COURIER_COUNT, COURIER_NAMES, PRICE } from "./offer";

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

/** FAQPage JSON-LD built from the SAME array the page renders. */
export const faqJsonLd = () => ({
  "@type": "FAQPage",
  mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
});
