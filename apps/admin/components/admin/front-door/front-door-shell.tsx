import { BrandWordmark } from "@tokophi/ui/brand-wordmark";
import { BILLING } from "@tokophi/lib/billing";
import { AddressPlate } from "./address-plate";
import { PHI, WelcomePanel } from "./welcome-panel";

/**
 * Ke mana wordmark-nya membawa orang: situs pemasaran, BUKAN `/`.
 *
 * `/` di aplikasi ini adalah Dashboard Seller di balik middleware — dari `/login` ia hanya memantul
 * balik ke `/login`. Wordmark yang dulu menunjuk ke `/login` juga: di halaman `/login` sendiri itu
 * tautan mati, dan orang yang menekan logo hampir selalu sedang mencari jalan KELUAR dari formulir.
 */
export const MARKETING_HOME = process.env.MARKETING_URL || "https://tokophi.com";

/**
 * PINTU DEPAN Seller — kerangka bersama `/login` dan `/daftar`.
 *
 * ── APA YANG DIUKUR SEBELUM MERANCANG (2026-08-06, di browser) ──────────────────────────────────
 *
 * Halaman lama: kartu 384px di tengah, `box-shadow: none`, di atas latar yang warnanya SAMA PERSIS
 * dengan kartunya (`lab(100 0 0)` keduanya) — jadi ia bukan permukaan, cuma persegi bergaris rambut.
 * Pada 1440×900, ±85% layar kosong. `h1` "TokoΦ" 24px/berat 500 — yaitu ukuran dan berat yang sama
 * dengan teks biasa: tak ada suara display sama sekali. Tombol utama halaman ini setinggi **32px**,
 * tinggi tombol baris tabel.
 *
 * ── TIGA KEPUTUSAN, DAN ALASANNYA ───────────────────────────────────────────────────────────────
 *
 * ① **Belah, bukan di tengah.** Layar login yang seluruh isinya satu kartu di tengah adalah bentuk
 *    yang muncul di mana saja; ia tidak mengatakan apa pun tentang produk ini. Kolomnya sengaja
 *    TIDAK 50/50 (46/54) — simetri sempurna terbaca seperti template.
 *
 * ② **Suara display dibuat dari SKALA + TRACKING, bukan dari font baru.** `--font-heading` di repo
 *    ini ternyata alias `--font-sans` (Geist), jadi judul memang tak pernah punya suara sendiri.
 *    Menambah font display berarti satu permintaan jaringan lagi di halaman pertama yang dilihat
 *    orang — repo ini bahkan men-self-host Inter di storefront demi LCP. Jadi: Geist, 600, tracking
 *    -0.03em, ukuran yang berani. Suara baru, nol byte tambahan.
 *
 * ③ **Geist Mono sudah dimuat dan tak dipakai di sini.** Artefak yang dituju halaman ini adalah
 *    sebuah HOSTNAME (`nama-toko.tokophi.id`) — benda yang memang hidup dalam huruf monospace.
 *    Itulah peran ketiga yang dipakai: alamat, bukan hiasan.
 *
 * ── YANG SENGAJA TIDAK DIPAKAI ──────────────────────────────────────────────────────────────────
 *
 * 🚫 Angka sosial ("1.200 toko aktif") — produksi memegang SATU toko. Aturan repo ini keras soal
 *    itu: angka tanpa sumber ditulis "—", tak pernah dikarang. Maka panel kanan memuat KEMAMPUAN
 *    yang bisa dicek di kode, bukan popularitas yang tak bisa.
 * 🚫 Glassmorphism dan glow ungu — dua kelisyean paling khas UI buatan AI, dan halaman login tak
 *    punya kedalaman untuk dikaburkan.
 * 🚫 Ilustrasi/maskot — aksesori yang dibuang supaya plat alamat tetap satu-satunya yang diingat.
 */
export function FrontDoorShell({
  eyebrow,
  title,
  lead,
  slug,
  claimable = false,
  formSide = "left",
  wide = false,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  lead: string;
  /** Slug awal untuk plat alamat; `/daftar` menimpanya per ketikan lewat `AddressPlate`. */
  slug?: string;
  /**
   * `true` HANYA di `/daftar`. Di `/login` platnya adalah ILUSTRASI, bukan kolom yang sedang diisi —
   * kursor berkedip di sana berbohong tentang apa yang sedang terjadi: orang yang datang ke /login
   * sudah punya alamatnya, ia tidak sedang memilih satu.
   */
  claimable?: boolean;
  /**
   * Sisi formulir di layar lebar. `/daftar` di kiri (panel gelap plat alamat di kanan); `/login` di
   * kanan (panel blueprint terang di kiri) — dibalik dengan sengaja supaya dua pintu itu tak terbaca
   * sebagai satu halaman. Di bawah `lg` panelnya tersembunyi dan pilihan ini tak berpengaruh.
   */
  formSide?: "left" | "right";
  /**
   * Kolom formulir lebih lebar di `lg` dan jarak vertikal lebih rapat. HANYA `/daftar`: ia punya lima
   * kolom isian + tombol Google + penunjuk langkah, dan di kolom 26rem semuanya bertumpuk — langkah ①
   * setinggi 1115px, jadi halaman menggulir di SEMUA ukuran desktop (diukur 2026-12-18, 1440×900,
   * 1366×768, 1280×720). Lebih lebar memungkinkan kolom berpasangan; `/login` tidak butuh itu.
   */
  wide?: boolean;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    /* `min-h-svh`, TIDAK `min-h-screen`. `min-h-screen` adalah `100vh`, dan di browser ponsel `vh`
       diukur terhadap viewport BESAR — tinggi layar seolah bilah alamat sedang tersembunyi. Selama
       bilah itu tampak (yaitu saat halaman baru dibuka), `100vh` lebih tinggi daripada yang terlihat,
       jadi halaman yang isinya PAS pun tetap bisa digulir beberapa puluh piksel dan memantul. Itulah
       "goyang" yang dilaporkan. `svh` adalah viewport KECIL — bilah alamat diperhitungkan — sehingga
       tingginya tidak berubah saat bilah itu muncul/hilang. `dvh` sengaja TIDAK dipakai: ia ikut
       berubah mengikuti bilah alamat, yang justru menggeser tata letak persis saat orang menggulir. */
    <div className={`grid min-h-svh lg:grid-cols-2`}>
      {/* ── kiri: formulir ───────────────────────────────────────────────────────────────────
          Ponsel (<lg), 2026-12-20, owner memilih arah A dari 3 ("Pita merek + sheet"; referensi chamjo:
          Alfagift Login). Kepala halaman (wordmark, eyebrow, judul, lead) menjadi PITA gelap yang membawa kisi
          dan Φ panel desktop, dan formulir duduk di LEMBAR putih (sudut atas 10px: batas radius `design/admin-contract.json`) yang menumpuk di atasnya;
          baris "Belum punya toko? Daftar gratis" tepat di bawah formulir. SATU kepala, SATU h1: di `lg`
          elemen yang sama melepas gaya pitanya dan halamannya kembali ke belah 50/50 yang lama. Ponsel pendek
          (≤700px tinggi) melepas lead supaya formulirnya tetap muat satu layar. /daftar (wide) melepas lead di SEMUA
          ponsel dan judulnya lebih kecil: langkah 1-nya lima kolom dan tetap perlu digulir, jadi pitanya sependek mungkin. Kerangka yang sama dengan
          `apps/affiliate` FrontDoor.astro dan `apps/account` AuthFrame.astro. `svh`, bukan `vh`/`dvh`:
          tingginya tidak berubah saat bilah alamat muncul/hilang. */}
      <main className={`flex min-h-svh flex-col lg:px-14 ${wide ? `lg:justify-start lg:pb-6 lg:pt-[max(1.5rem,6vh)] [@media(min-width:1024px)_and_(max-height:820px)]:pb-3 [@media(min-width:1024px)_and_(max-height:820px)]:pt-3` : "lg:justify-center lg:py-10"} ${formSide === "right" ? "lg:order-2" : ""}`}>
        <div className={`flex w-full flex-1 flex-col lg:mx-auto lg:flex-none ${wide ? "lg:max-w-[34rem]" : "lg:max-w-[26rem]"} motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500`}>
          <header className="relative overflow-hidden max-lg:bg-[oklch(0.21_0.035_265)] max-lg:dark:bg-[oklch(0.27_0.06_272)] max-lg:px-6 max-lg:pt-3 max-lg:pb-11 max-lg:text-white sm:max-lg:px-10 [@media(max-height:700px)]:max-lg:pb-10">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 lg:hidden"
              style={{
                backgroundImage:
                  "linear-gradient(rgb(255 255 255 / 0.06) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.06) 1px, transparent 1px)",
                backgroundSize: "32px 32px",
              }}
            />
            <svg aria-hidden viewBox="2400 -790 660 1006" className="pointer-events-none absolute -right-8 -bottom-14 h-60 w-auto text-primary opacity-30 lg:hidden">
              <path fill="currentColor" d={PHI} />
            </svg>
            <div className="relative mx-auto max-w-[26rem] lg:max-w-none">
          {/* Tautan KELUAR ke situs pemasaran — lihat `MARKETING_HOME`. `py-2` bukan hiasan: tanpa itu
              targetnya 28px, di bawah lantai sentuh 44px, padahal ini satu-satunya jalan keluar. */}
          <a
            href={MARKETING_HOME}
            aria-label="TokoΦ — ke beranda"
            className="relative inline-flex shrink-0 self-start rounded-md py-2 max-lg:[&_.fill-primary]:fill-[oklch(0.74_0.15_277)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
          >
            {/* Wordmark-nya bersama sekarang — pintu depan ini sempat menulis salinannya sendiri. */}
            <BrandWordmark className="text-xl" />
          </a>
            <p className={`mt-3 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground max-lg:text-white/60 lg:mt-6 ${wide ? "max-lg:hidden [@media(min-width:1024px)_and_(max-height:820px)]:hidden" : ""}`}>{eyebrow}</p>
            {/* Satu-satunya `h1` halaman ini — lantai a11y yang dijaga `admin-h1-floor.test.ts`. */}
            <h1 className={`mt-2 ${wide ? "max-lg:mt-3" : ""} ${wide ? "text-[1.6rem] lg:text-[clamp(1.75rem,3vw,2.1rem)]" : "text-[clamp(1.75rem,3.4vw,2.35rem)]"} font-semibold leading-[1.1] tracking-[-0.035em]`}>{title}</h1>
            <p className={`mt-2.5 text-base leading-snug text-muted-foreground ${wide ? "max-lg:hidden" : ""} max-lg:max-w-[20rem] max-lg:text-white/70 [@media(max-height:700px)]:max-lg:hidden lg:text-[0.9375rem] lg:leading-relaxed ${wide ? "[@media(min-width:1024px)_and_(max-height:820px)]:hidden" : ""}`}>{lead}</p>
            </div>
          </header>
          <div className="relative flex-1 bg-background max-lg:-mt-6 max-lg:rounded-t-[10px] max-lg:px-6 max-lg:pt-6 max-lg:pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:max-lg:px-10 lg:flex-none">
            <div className="mx-auto max-w-[26rem] lg:max-w-none">
              <div className={`pb-1 ${wide ? "lg:mt-5" : "lg:mt-7"}`}>{children}</div>
              {/* Tepat di bawah formulir, rata tengah di ponsel; desktop tetap bergaris. */}
              <div className={`mt-4 text-base text-muted-foreground max-lg:text-center lg:border-t lg:text-sm ${wide ? "lg:mt-5 lg:pt-4" : "lg:mt-7 lg:pt-5"}`}>{footer}</div>
            </div>
          </div>
        </div>
      </main>

      {/* ── kanan: yang sedang diklaim ──────────────────────────────────────────────────────────
          Disembunyikan di bawah `lg` dan itu keputusan, bukan kemalasan: pasar ini mayoritas
          Android, dan pintu depan tidak boleh menyuruh orang menggulir melewati panel pemasaran
          untuk sampai ke kolom kata sandi. Di ponsel, formulir adalah halamannya. */}
      {formSide === "right" ? <WelcomePanel /> : (
      <aside className="relative hidden overflow-hidden bg-[oklch(0.21_0.035_265)] px-14 py-16 text-white lg:flex lg:flex-col lg:justify-center">
        {/* Kisi tipis — tekstur, bukan gambar: nol byte, dan ia menyiratkan bidang yang bisa diisi,
            yang persis pekerjaan sebuah toko. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
        />
        <div className="relative">
          <AddressPlate initialSlug={slug} claimable={claimable} />

          <ul className="mt-11 space-y-5 text-[0.9375rem] leading-relaxed text-white/70">
            {/* Setiap baris di bawah ini BISA DICEK di kode. Tak ada satu pun angka yang dikarang. */}
            <ProofLine k="Ongkir">
              Dihitung dari <span className="text-white">alamat penjemputanmu</span>, bukan tebakan nama kota.
            </ProofLine>
            <ProofLine k="COD">
              Bayar di tempat lewat berbagai kurir COD Mengantar, dengan batas nilai dan wilayah yang diatur platform.
            </ProofLine>
            <ProofLine k="Pembeli">
              Pesanan dan pemulihan keranjang jalan lewat <span className="text-white">WhatsApp</span>.
            </ProofLine>
            <ProofLine k="Biaya">
              Gratis {BILLING.TRIAL_DAYS} hari. Bayar setelah masa coba habis.
            </ProofLine>
          </ul>
        </div>
      </aside>
      )}
    </div>
  );
}

/** Label kiri dalam mono, isi di kanan: struktur yang mengaku bahwa ini daftar fakta, bukan slogan. */
function ProofLine({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[5.5rem_1fr] gap-4">
      <span className="pt-0.5 font-mono text-xs uppercase tracking-[0.16em] text-white/40">{k}</span>
      <span>{children}</span>
    </li>
  );
}
