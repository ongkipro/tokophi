// UI-REVIEW-1116 O-04 — the editor's half of "a save must not overwrite live stock". The server
// (`updateProduct`) writes a variant's stock only when the merchant changed it, and then only if the row
// still holds the value the editor LOADED. This module answers "what did the editor load?" — kept out of
// the size-capped `product-editor.tsx` and pure, so `loaded-stock.test.ts` pins it.

type LoadedVariant = { option1: string | null; option2: string | null; option3: string | null; stock: number };

/** The editor's variant key ("M / Merah") — the same join `product-editor.tsx` uses for its matrix. */
export const variantKeyOf = (v: Pick<LoadedVariant, "option1" | "option2" | "option3">) =>
  [v.option1, v.option2, v.option3].filter(Boolean).join(" / ");

/**
 * Loaded stock per variant key, plus the single implicit variant's stock (`base`) for a product with no
 * option matrix. Both `null` on a new product — the server then writes stock as given (nothing to race).
 */
export function loadedStock(product: { stock?: number; variants?: LoadedVariant[] } | null | undefined): {
  base: number | null;
  byKey: Map<string, number>;
} {
  if (!product) return { base: null, byKey: new Map() };
  const variants = product.variants ?? [];
  const hasMatrix = variants.some((v) => v.option1);
  return {
    base: hasMatrix ? null : (product.stock ?? null),
    byKey: new Map(variants.filter((v) => v.option1).map((v) => [variantKeyOf(v), v.stock] as const)),
  };
}
