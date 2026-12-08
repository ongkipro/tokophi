// Product listing text limits (owner request 2026-12-08: "judul maksimal 70 karakter termasuk spasi,
// deskripsi singkat maksimal 180" — a slimmer catalogue card and a short hook near the price).
//
// Counted as String#length (UTF-16 units), the SAME unit the editor's `maxLength` enforces, so the
// counter, the input stop and this boundary can never disagree about one title.
//
// GRANDFATHERED: a title that is already longer than 70 and is saved UNCHANGED is accepted. Rows from
// before the limit exist (measured 2026-12-08: 11 products up to 100 chars, one of them a real
// merchant's), and refusing them would block a price or stock edit on a listing until the merchant
// rewrites its name. Any CHANGE to the title must fit.
export const PRODUCT_TITLE_MAX = 70;
export const PRODUCT_SHORT_DESC_MAX = 180;

/** The merchant-facing sentence for the first limit `input` breaks, or `null` when it fits. */
export function productTextProblem(
  input: { name: string; shortDescription?: string | null },
  storedTitle?: string | null,
): string | null {
  const name = input.name ?? "";
  if (name.length > PRODUCT_TITLE_MAX && name !== storedTitle) {
    return `Judul produk maksimal ${PRODUCT_TITLE_MAX} karakter (sekarang ${name.length}).`;
  }
  const short = input.shortDescription ?? "";
  if (short.length > PRODUCT_SHORT_DESC_MAX) {
    return `Deskripsi singkat maksimal ${PRODUCT_SHORT_DESC_MAX} karakter (sekarang ${short.length}).`;
  }
  return null;
}

/** "<title> (Salinan)" that still fits the limit: the original is cut, never the suffix. */
export function copyTitle(title: string): string {
  const suffix = " (Salinan)";
  const room = PRODUCT_TITLE_MAX - suffix.length;
  return (title.length > room ? title.slice(0, room).trimEnd() : title) + suffix;
}
