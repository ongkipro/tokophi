// PURE — no database import, so the gallery rule is testable (product-images.test.ts) and shared by
// the PDP (data/catalog.ts) and the product feed (lib/product-feed.ts), which used to keep a copy.
//
// The primary photo, then the product's own product_media rows (`gallery`, position order). A seeded
// product with no extra rows keeps the seed's 5-image filename convention (base + -2..-5) — those
// siblings exist on disk. A merchant upload with no extra rows has no siblings: nothing is invented.
export const productImages = (p: { image: string; gallery?: string[] }): string[] =>
  // No photo at all → no gallery. Returning [""] would render <img src=""> which the browser
  // resolves against the PAGE url, downloads the HTML, and shows as a broken image.
  !p.image
    ? []
    : p.gallery?.length
      ? [p.image, ...p.gallery]
      : p.image.includes("/products/")
        ? [p.image, ...[2, 3, 4, 5].map((n) => p.image.replace(/\.webp$/, `-${n}.webp`))]
        : [p.image];
