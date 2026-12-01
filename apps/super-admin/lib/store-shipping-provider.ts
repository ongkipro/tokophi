import type { PlatformRole } from "./platform-rank";
import { SHIPPING_PROVIDERS, type ShippingProvider } from "@tokophi/lib/provider-config";
import { normalizeSignupCode } from "@tokophi/lib/signup-code";
import { BILLING } from "@tokophi/lib/billing";

// Signup codes (ADR 0020 / SOM-9). Since SOM-9 every store ships via Mengantar; signup codes
// still carry first-invoice subscription discounts and track partner/campaign cohorts.
//
// PURE (no `@tokophi/db` import): tested with fakes (`store-shipping-provider.test.ts`), and
// `route-roles.ts` imports `SHIPPING_PROVIDER_MIN_RANK` without dragging a database connection.

export const SHIPPING_PROVIDER_MIN_RANK: PlatformRole = "owner";

export const PROVIDER_LABEL: Record<ShippingProvider, string> = { mengantar: "Mengantar" };
export const isShippingProvider = (v: unknown): v is ShippingProvider => (SHIPPING_PROVIDERS as readonly unknown[]).includes(v);

export type Result = { ok: boolean; message: string };

export const SIGNUP_CODE_NOTE_MAX = 200;

/**
 * ADR 0020 — a code may carry a discount on the store's FIRST subscription invoice. Bounds: a whole
 * rupiah amount, 0 up to strictly BELOW the monthly price, so the cheapest first invoice a code
 * can produce is still a real bill.
 */
export const SIGNUP_CODE_DISCOUNT_MAX_IDR = BILLING.MONTHLY_IDR - 1;
export function parseSignupCodeDiscount(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/[.\s]/g, "").trim();
  if (s === "") return 0;
  if (!/^\d{1,9}$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n <= SIGNUP_CODE_DISCOUNT_MAX_IDR ? n : null;
}

export type SignupCodeDeps = {
  /** INSERT … RETURNING the stored discount; "duplicate" when the code already exists (PK). */
  insert: (row: { code: string; provider: ShippingProvider; discountIdr: number; note: string | null; createdBy: string | null }) => Promise<{ discountIdr: number } | "duplicate">;
  /** UPDATE … SET active RETURNING active (null = no such code). */
  setActive: (code: string, active: boolean) => Promise<boolean | null>;
  log: (text: string) => Promise<void>;
};

export async function createSignupCodeWith(
  deps: SignupCodeDeps,
  operator: { id: string | null; email: string },
  rawCode: string,
  provider: string,
  rawNote: string,
  rawDiscount: unknown = 0,
): Promise<Result> {
  const code = normalizeSignupCode(rawCode);
  if (!code) return { ok: false, message: "Kode 3–32 karakter: huruf, angka, dan tanda minus (tidak boleh diawali minus)." };
  if (!isShippingProvider(provider)) return { ok: false, message: "Penyedia pengiriman kode tidak valid." };
  const note = String(rawNote ?? "").trim();
  if (note.length > SIGNUP_CODE_NOTE_MAX) return { ok: false, message: `Catatan maksimal ${SIGNUP_CODE_NOTE_MAX} karakter.` };
  const discountIdr = parseSignupCodeDiscount(rawDiscount);
  if (discountIdr === null) {
    return { ok: false, message: `Potongan tagihan pertama harus angka rupiah 0–${idr(SIGNUP_CODE_DISCOUNT_MAX_IDR)} (di bawah harga bulanan). Isi 0 bila kode ini tanpa potongan.` };
  }
  const r = await deps.insert({ code, provider, discountIdr, note: note || null, createdBy: operator.id });
  if (r === "duplicate") return { ok: false, message: `Kode ${code} sudah ada. Kode tidak pernah dihapus — aktifkan lagi yang lama, atau pakai kode lain.` };
  const stored = r.discountIdr > 0 ? `potongan tagihan pertama ${idr(r.discountIdr)}` : "tanpa potongan";
  await deps.log(`Kode daftar ${code} (pengiriman: ${PROVIDER_LABEL[provider]}, ${stored}) dibuat oleh ${operator.email}${note ? ` — catatan: ${note}` : ""}.`);
  return { ok: true, message: `Kode ${code} aktif (${stored}). Bagikan tautan /daftar?kode=${code}.` };
}

const idr = (n: number) => `Rp${n.toLocaleString("id-ID")}`;

export async function setSignupCodeActiveWith(deps: SignupCodeDeps, operatorEmail: string, rawCode: string, active: boolean): Promise<Result> {
  const code = normalizeSignupCode(rawCode);
  if (!code) return { ok: false, message: "Kode tidak dikenal." };
  const now = await deps.setActive(code, active);
  if (now === null) return { ok: false, message: "Kode tidak dikenal." };
  await deps.log(`Kode daftar ${code} ${now ? "DIAKTIFKAN" : "DINONAKTIFKAN"} oleh ${operatorEmail}.`);
  return now === active
    ? { ok: true, message: active ? `Kode ${code} aktif lagi.` : `Kode ${code} dinonaktifkan — pendaftaran dengan kode ini ditolak mulai sekarang.` }
    : { ok: false, message: `Penulisan tidak berlaku — kode ${code} masih ${now ? "aktif" : "nonaktif"}.` };
}
