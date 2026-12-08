// Product listing text limits (owner request 2026-12-08: "judul maksimal 70 karakter termasuk spasi,
// deskripsi singkat maksimal 180" — a slimmer catalogue card and a short hook near the price).
//
// Counted as String#length (UTF-16 units), the SAME unit the editor's `maxLength` enforces, so the
// counter, the input stop and this boundary can never disagree about one title. Both sides are
// TRIMMED here, once, because the editor sends trimmed text and a stored row may not be.
//
// GRANDFATHERED (both fields): a value already longer than its limit is accepted when saved
// UNCHANGED. Rows from before the rule exist (measured 2026-12-08: 11 titles up to 100 chars; the old
// editor let a short description reach 200), and refusing them would block a price or stock edit until
// the merchant rewrites text they did not touch. Any CHANGE must fit.
export const PRODUCT_TITLE_MAX = 70;
export const PRODUCT_SHORT_DESC_MAX = 180;

const clean = (s: string | null | undefined): string => (s ?? "").trim();

/** The merchant-facing sentence for the first limit `input` breaks, or `null` when it fits. */
export function productTextProblem(
  input: { name: string; shortDescription?: string | null },
  stored?: { title?: string | null; shortDescription?: string | null },
): string | null {
  const name = clean(input.name);
  if (name.length > PRODUCT_TITLE_MAX && name !== clean(stored?.title)) {
    return `Judul produk maksimal ${PRODUCT_TITLE_MAX} karakter (sekarang ${name.length}).`;
  }
  const short = clean(input.shortDescription);
  if (short.length > PRODUCT_SHORT_DESC_MAX && short !== clean(stored?.shortDescription)) {
    return `Deskripsi singkat maksimal ${PRODUCT_SHORT_DESC_MAX} karakter (sekarang ${short.length}).`;
  }
  return null;
}

/** `text` cut to at most `max` UTF-16 units on a grapheme boundary (an emoji is never split), trimmed. */
export function fitText(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  let out = "";
  for (const { segment } of new Intl.Segmenter("id", { granularity: "grapheme" }).segment(t)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return out.trimEnd();
}

/** "<title> (Salinan)" that still fits the limit: the original is cut, never the suffix. */
export function copyTitle(title: string): string {
  const suffix = " (Salinan)";
  const head = fitText(title, PRODUCT_TITLE_MAX - suffix.length);
  return head ? head + suffix : suffix.trim();
}
