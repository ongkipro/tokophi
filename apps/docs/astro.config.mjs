import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

// Panduan TokoΦ — static help center for Sellers, Affiliates, and Buyers (specs/docs/PANDUAN_SPEC.md).
// Static output on purpose: no DB, no session, nothing that can break when the product is down.
export default defineConfig({
  site: "https://panduan.tokophi.com",
  integrations: [
    starlight({
      title: "Panduan TokoΦ",
      titleDelimiter: "-",
      routeMiddleware: "./src/routeData.ts",
      description: "Panduan lengkap TokoΦ: Dashboard Seller, pengiriman Mengantar dan COD, plugin AutoLaris, Program Afiliasi, dan Akun Pembeli.",
      favicon: "/favicon.svg",
      defaultLocale: "root",
      locales: { root: { label: "Bahasa Indonesia", lang: "id" } },
      customCss: ["./src/styles/custom.css", "./src/styles/search.css"],
      components: {
        Header: "./src/components/SiteHeader.astro",
        Hero: "./src/components/HomeHero.astro",
        Sidebar: "./src/components/SidebarWithSearch.astro",
        Footer: "./src/components/SiteFooter.astro",
        ThemeSelect: "./src/components/ThemeToggle.astro",
        PageTitle: "./src/components/PageTitleWithCrumb.astro",
        MobileMenuFooter: "./src/components/MobileMenuFooter.astro",
      },
      lastUpdated: false,
      pagination: true,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      sidebar: [
        { label: "Mulai di sini", items: ["mulai", "mulai/daftar-toko", "mulai/amankan-akun", "mulai/profil-dan-alamat", "mulai/pengiriman-dan-cod", "mulai/tambah-produk", "mulai/tampilan-toko", "mulai/pesanan-pertama"] },
        { label: "Produk", collapsed: true, items: ["produk", "produk/impor-csv", "produk/varian", "produk/foto", "produk/kategori", "produk/inventori", "produk/pembelian"] },
        { label: "Tampilan & Plugin", collapsed: true, items: ["tampilan", "tampilan/susun-halaman", "tampilan/plugin", "tampilan/menu-navigasi", "tampilan/halaman-statis", "tampilan/artikel-blog", "tampilan/domain-sendiri"] },
        { label: "Promo & Pemasaran", collapsed: true, items: ["promo", "promo/voucher-dan-flash-sale", "promo/pelanggan-dan-keranjang", "promo/pelacakan-dan-feed"] },
        { label: "Pesanan", collapsed: true, items: ["pesanan", "pesanan/tab-dan-status", "pesanan/buat-pesanan", "pesanan/booking-pengiriman", "pesanan/cetak-label", "pesanan/retur", "pesanan/pesanan-cod"] },
        { label: "Uang & Biaya", collapsed: true, items: ["uang", "uang/penghasilan", "uang/biaya-pembeli", "uang/langganan-dan-faktur", "uang/saldo-dan-penarikan"] },
        { label: "Program Afiliasi", collapsed: true, items: ["afiliasi", "afiliasi/kelola-program", "afiliasi/panduan-afiliator"] },
        { label: "Akun Pembeli", collapsed: true, items: ["akun-pembeli", "akun-pembeli/cara-pakai", "akun-pembeli/pengaturan-seller"] },
        { label: "Tim", collapsed: true, items: ["tim", "tim/undang-anggota", "tim/ubah-peran-dan-hapus", "tim/ganti-toko"] },
        { label: "Referensi", collapsed: true, items: ["referensi/kamus", "referensi/biaya", "referensi/status-pesanan", "referensi/peran-tim", "referensi/angka-penting"] },
        { label: "Bantuan", items: ["faq"] },
      ],
      head: [
        { tag: "meta", attrs: { name: "theme-color", content: "#4338ca" } },
        { tag: "meta", attrs: { name: "author", content: "TokoΦ" } },
        { tag: "meta", attrs: { name: "publisher", content: "TokoΦ" } },
        // Share image (public/og.png, 1200×630, same blueprint style as tokophi.com/og.png). Starlight
        // emits og:title/description/url and twitter:card but no image, so every shared link was bare.
        { tag: "meta", attrs: { property: "og:image", content: "https://panduan.tokophi.com/og.png" } },
        { tag: "meta", attrs: { property: "og:image:width", content: "1200" } },
        { tag: "meta", attrs: { property: "og:image:height", content: "630" } },
        { tag: "meta", attrs: { property: "og:image:type", content: "image/png" } },
        { tag: "meta", attrs: { property: "og:image:alt", content: "Panduan TokoΦ: langkah demi langkah untuk Seller, afiliator, dan pembeli" } },
        { tag: "meta", attrs: { name: "twitter:image", content: "https://panduan.tokophi.com/og.png" } },
      ],
    }),
  ],
});
