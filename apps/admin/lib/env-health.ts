/**
 * WHAT THE RUNNING PROCESS ACTUALLY HAS — N60.
 *
 * 🔴 NEVER report a value. Half this list is credentials. Presence and absence are facts an operator
 * needs; the value is one screenshot away from being leaked.
 */
export type EnvCheck = { name: string; present: boolean; required: boolean; why: string };

/**
 * Every variable this app reads, classified. Derived from the SINK — `apps/admin/lib/env-census.test.ts`
 * scans the source for `process.env.X` and fails until a new one is classified here, so this cannot
 * quietly fall behind the code (the same shape as `rbac-census.test.ts`).
 */
export const ENV_CHECKS: Record<string, { required: boolean; why: string }> = {
  DATABASE_URL: { required: true, why: "Setiap baca/tulis. Kosong = aplikasi tidak jalan sama sekali." },
  AUTH_SECRET: { required: true, why: "Menandatangani cookie sesi. Kosong di produksi = login mati." },
  CRON_SECRET: { required: true, why: "Gerbang semua route cron — kosong berarti route-nya menolak semua (fail closed), jadi resi berhenti terbit sendiri." },
  INTEGRATION_TOKEN_KEY: { required: true, why: "Kunci enkripsi token CAPI di store_tracking_channels & kredensial Mengantar. Kosong = token tersimpan tak bisa dibaca." },

  MENGANTAR_ENV: { required: false, why: "Lingkungan Mengantar Partner Business API: sandbox | production. Memilih origin Partner + Public API dan slot kredensial Partner. WAJIB diset eksplisit agar checkout dan booking Mengantar aktif. Production butuh origin Partner dari Mengantar (Super Admin → Pengiriman → Kurir & COD)." },
  MENGANTAR_AREAS_FILE: { required: false, why: "Hanya untuk skrip `load:mengantar-areas` (@tokophi/db): path berkas katalog area Mengantar. Tidak dibaca saat runtime aplikasi." },
  MENGANTAR_PARTNER_ID: { required: false, why: "Cadangan Partner ID Mengantar bila Super Admin belum menyimpannya. Tanpa kredensial Partner: toko tidak bisa didaftarkan ke Mengantar." },
  MENGANTAR_PARTNER_SECRET: { required: false, why: "Cadangan Partner secret Mengantar (pasangan MENGANTAR_PARTNER_ID). Dipakai hanya bila keduanya diset." },
  MENGANTAR_PICKUP_MODE: { required: false, why: "scheduledPickup (default) | dropOff. Sandbox Mengantar tidak menawarkan slot penjemputan — di sana hanya dropOff yang bisa dibooking." },

  AUTOLARIS_BASE: { required: true, why: "Basis URL PSP untuk tagihan langganan TokoΦ (bukan pesanan pembeli)." },
  AUTOLARIS_API_KEY: { required: false, why: "Cadangan kunci PSP untuk tagihan langganan TokoΦ bila Super Admin belum menyimpannya." },
  AUTOLARIS_CALLBACK_SECRET: { required: true, why: "Memverifikasi callback pembayaran tagihan langganan TokoΦ. Kosong = callback tak terverifikasi diterima atau ditolak." },

  ADMIN_URL: { required: false, why: "Origin dashboard Seller untuk link reset sandi lewat email. Kosong = email reset sandi tidak dikirim." },
  CF_EMAIL_ACCOUNT_ID: { required: false, why: "Akun Cloudflare Email Sending. Kosong = tidak ada email keluar (reset sandi, kabar pesanan, kabar affiliate)." },
  CF_EMAIL_TOKEN: { required: false, why: "Token Cloudflare Email Sending, sepasang dengan CF_EMAIL_ACCOUNT_ID." },

  PUBLIC_APP_URL: { required: false, why: "Dipakai untuk menyusun tautan absolut; ada fallback." },
  STOREFRONT_BASE_DOMAIN: { required: true, why: "Domain induk storefront merchant (<slug>.tokophi.id). Kosong = tautan storefront salah di seluruh panel." },
  CUSTOM_DOMAIN_CNAME_TARGET: { required: false, why: "Target CNAME yang ditampilkan ke merchant saat pasang domain sendiri; ada default." },
  CF_SAAS_ZONE_ID: { required: true, why: "Zone Cloudflare for SaaS (tokophi.cc). Kosong = domain terverifikasi tidak bisa didaftarkan untuk SSL." },
  CF_SAAS_API_TOKEN: { required: true, why: "Mendaftarkan dan memeriksa Custom Hostnames. Kosong = domain berhenti di aktivasi SSL." },
  MARKETING_URL: { required: false, why: "Ke mana wordmark di /login dan /daftar membawa orang keluar; default https://tokophi.com. Salah isi = jalan keluar dari pintu depan menunjuk ke tempat lain." },

  PLATFORM_DEFAULT_THEME_STORE_ID: { required: false, why: "stores.id pemegang tema default platform (seed-platform-theme). Kosong = kanvas /tema kosong & storefront hanya render tema toko sendiri — keadaan sah, bukan cacat." },

  SIGNUP_ENABLED: { required: false, why: "KOSONG BERARTI PENDAFTARAN TERTUTUP — itu keadaan yang sah, bukan cacat." },
  ANTHROPIC_API_KEY: { required: false, why: "Kosong = tombol 'Generate dengan AI' di editor Promo mati dan alasannya ditulis di kartunya — keadaan sah, bukan cacat. Terisi = fitur hidup dan tiap generate memakai kuota API." },
  GOOGLE_CLIENT_ID: { required: false, why: "Kosong = tombol 'Daftar dengan Google' disembunyikan, dan itu default yang jujur." },
  GOOGLE_CLIENT_SECRET: { required: false, why: "Sepasang dengan CLIENT_ID; kosong = jalur Google mati, bukan rusak." },
  GOOGLE_REDIRECT_URI: { required: false, why: "Sepasang dengan CLIENT_ID." },
  META_GRAPH_API_VERSION: { required: false, why: "Versi Graph API untuk CAPI; ada default di kode." },
  GOOGLE_ADS_DM_CREDENTIALS: { required: false, why: "Service account TokoΦ (JSON/base64) untuk Google Ads dari server lewat Data Manager API; kosong = fitur itu tidur, tidak ada yang diantrekan." },
  GOOGLE_SGTM_ENDPOINT: { required: false, why: "Endpoint Server-side GTM untuk Google Ads/GA4; kosong = sinyal browser sahaja." },
  APP_DATABASE_URL: { required: false, why: "Connection string untuk tokophi_app (unprivileged role RLS); kosong = fallback ke DATABASE_URL." },
  DATABASE_RUNTIME_ROLE: { required: false, why: "Peran PostgreSQL runtime (tokophi_app vs owner); kosong = ikuti kredensial koneksi." },
  ACCOUNT_CLAIM_SECRET: { required: false, why: "Menandatangani token klaim pesanan untuk Akun TokoΦ (ADR 0016). Kosong atau < 32 karakter = token tidak dibuat; fitur simpan-ke-akun mati, checkout tamu tidak berubah. Harus sama dengan nilai di apps/account." },
  MCP_ISSUER: { required: false, why: "Origin publik app ini sebagai issuer OAuth Seller MCP (Asisten AI), mis. https://app.tokophi.com. Kosong/tidak valid = MCP dorman: /mcp, /oauth/* dan /.well-known/oauth-* menjawab 404." },
  MCP_STORES: { required: false, why: "Toko yang boleh memakai Asisten AI selama MCP_ISSUER terisi: id toko dipisah koma, atau * untuk semua. Kosong = tidak ada toko." },
  AFFILIATE_APP_URL: { required: false, why: "Origin area affiliate (apps/affiliate), mis. https://affiliate.tokophi.com — tujuan link \"Undang ke akun affiliate\". Kosong = tombol disembunyikan." },
  CHECKOUT_RECOVERY_SECRET: { required: false, why: "Menandatangani tautan pemulihan keranjang; ada fallback ke AUTH_SECRET." },
  NODE_ENV: { required: false, why: "Disetel runtime, bukan oleh operator — didaftar agar sensusnya lengkap." },
};

export function checkEnv(): { ok: boolean; missing: string[]; checks: EnvCheck[] } {
  const checks: EnvCheck[] = Object.entries(ENV_CHECKS).map(([name, meta]) => ({
    name,
    present: Boolean(process.env[name]?.trim()),
    required: meta.required,
    why: meta.why,
  }));
  const missing = checks.filter((c) => c.required && !c.present).map((c) => c.name);
  return { ok: missing.length === 0, missing, checks };
}
