// Indonesian-market formatting helpers.
import { normalizePhone } from "./validate";

// A FIGURE WITH NO SOURCE IS "—", NEVER A NUMBER.
//
// These are money formatters on merchant-facing screens, and every one of them used to render its
// own arithmetic accident as if it were a measurement: `IDR(NaN)` → "RpNaN", `IDR(Infinity,
// {compact})` → "RpInfinity M", `num(NaN)` → "NaN", `share(NaN)` → "NaN%", and `pct(NaN)` → "NaN%"
// with **the sign silently dropped** (the one thing `pct` exists to guarantee). A `0/0` upstream —
// an empty period, a store with no shipped parcels — is the ordinary way to get one.
//
// ⚠️ ZERO IS A MEASUREMENT. `Number.isFinite(0)` is true, so `IDR(0)` is still "Rp 0" and `pct(0)` is
// still "0,0%": the em dash means "we have no figure", and turning a real zero into one would be the
// same lie in the other direction. Only NaN, Infinity and −Infinity get it.
export const NO_FIGURE = "—";

export const IDR = (n: number, opts: { compact?: boolean } = {}) => {
  if (!Number.isFinite(n)) return NO_FIGURE;
  if (opts.compact) {
    // id-ID decimal COMMA, like `pct`: "Rp209.4 jt" reads as a thousands separator in Indonesian.
    const one = (x: number) => x.toFixed(1).replace(/\.0$/, "").replace(".", ",");
    // Each step starts where the unit below would round up to "1000".
    if (n >= 999_950_000) return `Rp${one(n / 1_000_000_000)} M`;
    if (n >= 999_500) return `Rp${one(n / 1_000_000)} jt`;
    if (n >= 1_000) return `Rp${(n / 1_000).toFixed(0)} rb`;
  }
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(n);
};

export const num = (n: number) => (Number.isFinite(n) ? new Intl.NumberFormat("id-ID").format(n) : NO_FIGURE);

// DELTA formatter: always carries its own sign, so a fall reads as a fall even without the arrow.
// "+16,9%" / "−6,4%" / "0,0%" — id-ID decimal comma, typographic minus (U+2212, matches the
// money tiles). It is NOT a rate formatter: for a plain share/rate (e.g. tingkat retur) format
// locally instead of borrowing the "+".
// Negative input used to come out as "-6.4%" (ASCII hyphen, dot) and callers that passed
// Math.abs(delta) got a bare "+6,4%" for a DECLINE — hence the explicit sign here.
// ⚠️ `null` IS ACCEPTED, and it is the "there was nothing to compare to" case — not a slip.
// A delta needs a previous period to divide by; an empty one has no percentage, so the producer
// (`lib/data/dashboard.ts`) returns `null` rather than the `0` it used to, which read as "unchanged"
// on a store that had never sold anything. It lands on the SAME floor as NaN/Infinity instead of a
// second em dash invented at each call site — a rule re-obeyed by hand at every call site is exactly
// how `share()` came to exist. (`Number.isFinite(null)` is already `false`; the explicit test is
// there so the narrowing is visible to a reader as well as to tsc.)
export const pct = (n: number | null, digits = 1) => {
  if (n === null || !Number.isFinite(n)) return NO_FIGURE;
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}${Math.abs(n).toFixed(digits).replace(".", ",")}%`;
};

// SHARE formatter — a part of a whole ("83,3% dari total"), NOT a change. No sign, ever.
//
// It exists because `pct()` was used for one: the super-admin "Status Toko" card fed it
// `count / total * 100`, so the control plane read "Ditangguhkan 5 **+83,3%**" — five stores, and a
// plus sign implying suspensions were CLIMBING 83% when nothing had moved at all. Two comments in
// this file already told callers to "format locally instead", and two of them (`return-summary.tsx`,
// `keranjang-client.tsx`) duly wrote the same one-liner by hand; the third borrowed the delta
// formatter. A rule that has to be re-obeyed by hand at every call site is how the third one
// happened, so here is the thing to reach for.
// ⚠️ A NEGATIVE SHARE PRINTS A TYPOGRAPHIC MINUS (U+2212), never an ASCII hyphen. Almost every share
// is non-negative and this branch never fires for them — but the product editor's gross MARGIN is a
// share of the price that goes negative the moment cost exceeds it, and `toFixed(-12.5)` alone emits
// "-12,5%" two lines under a `pct()` reading "−6,4%". The sign is still not ADDED (a positive share
// gets no "+"; that is what makes it a share and not a delta) — only the one the number already has
// is drawn the way every other figure in this file draws it.
export const share = (n: number, digits = 1) =>
  Number.isFinite(n) ? `${n < 0 ? "−" : ""}${Math.abs(n).toFixed(digits).replace(".", ",")}%` : NO_FIGURE;

export const timeAgo = (minutes: number) => {
  if (minutes < 1) return "baru saja";
  if (minutes < 60) return `${Math.floor(minutes)} mnt lalu`;
  const h = Math.floor(minutes / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
};

// ⚠️ `timeZone` is LOAD-BEARING on both of these — do not drop it to "simplify".
// Without it `Intl` uses the RUNTIME's zone, which is not the same runtime twice: the containers
// set no TZ so Node renders UTC, while the merchant's browser renders Asia/Jakarta (UTC+7). These
// run inside "use client" components, so the string is produced ONCE on the server and AGAIN in the
// browser — and the two disagreed by 7 hours, which is React error #418 ("text content does not
// match server-rendered HTML") on /produk in production. It is not merely a hydration warning:
// the shifted rows also crossed midnight, so a product added 21 Jun 17.49 WIB was filed under
// 22 Jun for anyone reading the SSR HTML. The seller's day ends at Jakarta midnight (the same
// boundary lib/data/ledger.ts + lib/data/finance.ts already anchor to), so that is the zone
// these must format in — on the server and in the browser alike.
const TZ = "Asia/Jakarta";

// Date + time, id-ID WIB, e.g. "1 Jul 2026, 14.30".
export function dateTimeShort(ts: number): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    timeZone: TZ,
  }).format(new Date(ts));
}

// Date only, id-ID WIB, e.g. "1 Jul 2026".
export function dateShort(ts: number): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric", month: "short", year: "numeric", timeZone: TZ,
  }).format(new Date(ts));
}

// Build a wa.me deep link from an Indonesian phone + optional prefilled message.
//
// wa.me needs the COUNTRY CODE: `wa.me/08124612804` does not open a chat — it is not a phone number
// as far as WhatsApp is concerned, it is a local dialling string. Everything is stored canonical now
// (`62…`, migration 0048 + normalizePhone on write), but a legacy/imported `08…` row must still
// produce a link that works, so normalise here as well and only fall back to raw digits when the
// number cannot be understood at all.
export function waLink(phone: string, message = ""): string {
  const p = normalizePhone(phone) ?? String(phone).replace(/\D/g, "");
  return `https://wa.me/${p}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

// Fill {{placeholder}} tokens in a WhatsApp template with values (unknown tokens left as-is).
export function fillTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? `{{${k}}}`);
}

// Initials from a person or store name: "Batik Nusantara" → "BN", "Ongki" → "O", "" → "".
// Shared by Seller and Super Admin shells so AvatarFallback derives from the real name everywhere.
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}
