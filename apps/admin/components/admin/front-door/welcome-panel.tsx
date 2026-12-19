/**
 * Panel sisi untuk `/login` — orang yang SUDAH punya toko dan kembali bekerja.
 *
 * `/daftar` memakai panel gelap berisi plat alamat (apa yang sedang DIKLAIM). Orang yang masuk tidak
 * sedang mengklaim apa pun, jadi panelnya memakai bahasa yang sama dengan tokophi.com: lembar
 * blueprint terang dengan Φ. Dua pintu, dua rupa, satu merk — dan sisi formulirnya juga dibalik
 * (login di kanan, daftar di kiri), supaya orang tidak mengira kedua halaman itu halaman yang sama.
 *
 * Isinya urutan kerja harian Seller — fakta yang bisa dicek di alur Pesanan (Proses → Atur
 * pengiriman → resi terbit otomatis → Cetak label), bukan angka atau klaim popularitas.
 *
 * Φ di sini adalah path yang SAMA dengan `apps/landing/src/components/LogoMark.astro` (Astro tak bisa
 * meng-import komponen React, jadi ini salinan yang disengaja). Ia dekoratif: `aria-hidden`.
 */
export const PHI =
  "M2421 -335A305 262 0 1 1 3031 -335A305 262 0 1 1 2421 -335ZM2534 -335A192 230 0 1 0 2918 -335A192 230 0 1 0 2534 -335Z M2678.0 -772h96v968h-96Z M2616.0 -772h220v34h-220Z M2616.0 162h220v34h-220Z";

const FLOW = [
  { k: "Proses", t: "Pesanan masuk, kamu cek dan proses." },
  { k: "Kirim", t: "Atur pengiriman dengan layanan yang dipilih pembeli." },
  { k: "Resi", t: "Nomor resi terisi otomatis dari kurir." },
  { k: "Label", t: "Cetak label, serahkan paket." },
] as const;

export function WelcomePanel() {
  return (
    <aside
      className="relative hidden overflow-hidden px-14 py-16 lg:flex lg:flex-col lg:justify-center"
      style={{
        backgroundColor: "#fbfbff",
        backgroundImage:
          "linear-gradient(rgb(79 70 229 / 0.09) 1px, transparent 1px), linear-gradient(90deg, rgb(79 70 229 / 0.09) 1px, transparent 1px), linear-gradient(rgb(79 70 229 / 0.045) 1px, transparent 1px), linear-gradient(90deg, rgb(79 70 229 / 0.045) 1px, transparent 1px)",
        backgroundSize: "120px 120px, 120px 120px, 24px 24px, 24px 24px",
        backgroundPosition: "center top",
      }}
    >
      {/* Φ besar di pojok: tanda merk, bukan ilustrasi. Dipotong tepi panel supaya terbaca sebagai
          bagian dari lembar, bukan stiker; di pojok kanan bawah supaya tak pernah menimpa daftar langkah
          (panel ini memusatkan daftarnya secara vertikal dan membatasinya `max-w-md`). */}
      <svg
        aria-hidden
        viewBox="2400 -790 660 1006"
        className="pointer-events-none absolute -bottom-16 -right-12 h-[28rem] w-auto text-primary opacity-[0.08]"
      >
        <path fill="currentColor" d={PHI} />
      </svg>

      <div className="relative max-w-md">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">Alur kerja harian</p>
        <ol className="mt-5 space-y-5">
          {FLOW.map((f) => (
            <li key={f.k} className="grid grid-cols-[4.5rem_1fr] gap-4 text-[0.9375rem] leading-relaxed">
              <span className="pt-0.5 font-mono text-xs uppercase tracking-[0.16em] text-primary">{f.k}</span>
              <span className="text-foreground/80">{f.t}</span>
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}
