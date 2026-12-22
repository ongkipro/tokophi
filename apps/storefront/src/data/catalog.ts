// Storefront catalog — PER-REQUEST, PER-STORE (ADR 0009 / PROD_PLAN §5).
//
// Was: module-level top-level `await db.select(...)` for a hardcoded "batik-nusantara" slug, i.e.
// one store, loaded once at server boot. Now: `getCatalog(store)` for the store the middleware
// resolved from the request's Host header (src/data/store.ts), memoized in-process with a short
// TTL (src/data/cache.ts) so a page view is normally 0 queries.
//
// INVARIANT: nothing here runs at module scope / build time — `astro build` must stay DB-FREE
// (the Docker image is built without DATABASE_URL). All DB access happens inside these functions.
import { db, schema } from "@tokophi/db";
import { and, asc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { StoredTemplateData } from "@tokophi/sections";
import { cached } from "./cache";
import { STATIC_IMAGE_WIDTHS } from "./static-image-widths";
import type { StoreInfo } from "./store";
import { brandShadesFor, getStoreTemplates, resolveTemplate, type StoreTemplates } from "./theme";
import { resolveTheme, type ResolvedTheme } from "@tokophi/lib/theme";

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Accent-folded, lower-cased text for SUBSTRING matching (search). Same NFKD normalize `slugify` uses,
// but it keeps spaces and letters instead of collapsing everything to hyphens — so "M. Rizky" and
// "batik tulis" still match on their words. Strips only the combining diacritics NFKD splits out, so a
// shopper typing "gamis" finds "Gamis" and "kaftan" finds "Kaftán".
const foldText = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

export type Collection = {
  handle: string;
  name: string;
  emoji: string;
  blurb: string;
  /** Merchant-uploaded cover, already absolute via `mediaUrl` ("" = none, fall back to the emoji). */
  imageUrl: string;
  /** ADR 0009 — the named `category` template this collection renders with (null = store default). */
  templateId: string | null;
  /** N13 — when the merchant last edited this collection. NULL = never since the column arrived
   *  (collections have no created_at to fall back on), and the sitemap then emits no <lastmod>. */
  lastModified: Date | null;
};

export type VariantRow = {
  option1: string | null;
  option2: string | null;
  option3: string | null;
  price: number;
  /** This variant's crossed-out price, when the merchant set one. The feed's `price` vs `sale_price`. */
  compareAt: number | null;
  stock: number;
  /** Permanent catalog number for this variant (ADR 0013) — NOT its display position. */
  seq: number;
  /** Merchant's own codes, for the feed's `mpn` / `gtin`. */
  sku: string | null;
  barcode: string | null;
};
export type Product = {
  handle: string;
  /** N13 — the sitemap's <lastmod>: updated_at when the merchant has edited the row, else
   *  created_at (a never-edited product's creation IS its last modification). Coalesced HERE, the
   *  one producer, so no reader re-derives it. */
  lastModified: Date;
  /** Permanent, per-store catalog number (ADR 0013). The feed and the pixel key items on it. */
  number: number;
  /** Merchant's brand for the feed's `brand` attribute; falls back to the store name. */
  vendor?: string;
  name: string;
  price: number;
  compareAt?: number;
  category: string;
  categoryHandle: string;
  image: string;
  /** Every product_media url after the primary, in `position` order (mediaUrl'd). Empty for a
   *  product with one photo. Seeded `/products/*` paths keep their `-2..-5` naming convention. */
  gallery: string[];
  description: string; // the full story — PDP "Deskripsi Produk" section, below the buy box
  shortDescription?: string; // one-line hook shown next to the price, above the fold
  googleCategoryPath?: string; // standard Google category (ADR 0011) — for the product feed
  gender?: string; // feed attribute: "female" | "male" | "unisex"
  ageGroup?: string; // feed attribute: "adult" | "kids" | …
  material?: string; // feed attribute
  productType?: string; // merchant's "Tipe produk" — PDP Spesifikasi "Jenis"
  weightGrams?: number; // default variant's weight (g) — PDP Spesifikasi "Berat"
  seoTitle?: string; // merchant SEO override; storefront <title> prefers it over `name`
  seoDesc?: string; // merchant meta-description override; prefers it over `description`
  sizes: string[];
  badge?: string;
  /** ⚠️ A merchant FLAG, and it disagrees with the data: the demo flags hijab-voal (321 sold) and
      not celana-kulot (869). `bestsellers()` no longer reads it — see there. */
  bestseller?: boolean;
  /** All-time units sold. THE number "Paling Dicari" is a claim about. */
  unitsSold: number;
  options?: { name: string; values: string[] }[]; // real variant option types (e.g. Warna, Ukuran)
  variants?: VariantRow[]; // one row per option combo (price + stock)
  createdAt: number; // epoch ms — for the "terbaru" Grid Produk mode (ADR 0009)
  /** ADR 0009 — the named `product` template this product renders with (null = store default). */
  templateId: string | null;
  /** PROMO P3 — ISO end of the flash sale this product is in RIGHT NOW (undefined = not on sale). When
      set, `price` is the sale price and `compareAt` is the original; drives the countdown + sale badge. */
  flashEndsAt?: string;
  /**
   * The flash-sale price ITSELF, present whenever a sale is live — even when it does not beat the
   * default variant's price and so never becomes `price`.
   *
   * It exists because `/api/public/order` applies a flash sale as `min(variant.price, flashPrice)` —
   * an absolute CAP, per variant. Anything derived from `price`/`compareAt` is a ratio anchored on the
   * position-0 variant, which charges a different number for every other variant. The product feed
   * must advertise what the order endpoint will charge or Google disapproves the item, so it needs the
   * cap, not the ratio.
   */
  flashPrice?: number;
};
/**
 * CAN A SHOPPER BUY THIS RIGHT NOW? The ONE answer — used by the card, the PDP's buy box, its
 * schema.org `availability`, and the ranking of "produk serupa".
 *
 * It lived as two identical copies inside `produk/[handle].astro`, and the card was about to become a
 * third. Three copies of an availability test is how a grid ends up advertising something the order
 * endpoint will refuse — the failure this repo keeps paying for.
 *
 * **No variant rows at all = AVAILABLE, not sold out.** A product a merchant just created has no
 * variants yet, and treating that as "habis" would hide brand-new stock from the shop the day it goes
 * up. Sold out means "we have variants and every one of them is empty".
 *
 * ⚠️ It must keep agreeing with `/api/public/order`, which is the actual authority: that endpoint
 * rejects `available < qty` and counts a MISSING `inventory_levels` row as 0. `catalog.ts` maps the
 * same missing row to `stock: 0` (leftJoin, `?? 0`), so the two agree by construction. A card that
 * says "habis" where the order would succeed — or worse, invites a sale the API will refuse — is
 * more expensive than no badge at all.
 */
export const inStock = (p: Pick<Product, "variants">): boolean =>
  !p.variants?.length || p.variants.some((v) => v.stock > 0);

export type Rating = { value: number; count: number };
export type Review = { rating: number; author: string; body: string; reply: string | null; daysAgo: number };

/** Everything one store's pages need. Built once per store per TTL, then reused across requests. */
export type Catalog = {
  store: StoreInfo;
  collections: Collection[];
  products: Product[];
  /** Merchant's Store Builder homepage, or null → the hand-built default homepage. */
  homepageTemplate: StoredTemplateData | null;
  /** All of the store's templates, loaded once with the catalog (see src/data/theme.ts). */
  templates: StoreTemplates;
  /**
   * Template for /kategori/<handle>: the collection's own `template_id` → the store's default
   * `category` template → null (= the hand-built category page). `semua` has no row (it is the one
   * virtual handle left), so it gets the store default.
   */
  categoryTemplate: (handle: string) => StoredTemplateData | null;
  /** Template for /produk/<handle>: the product's `template_id` → store default `product` → null. */
  productTemplate: (p: Product) => StoredTemplateData | null;
  /** 11-shade scale derived from the store's brand hex — injected as CSS vars by Layout.astro. */
  brandShades: Record<string, string>;
  /**
   * The store's resolved design tokens beyond the brand scale (`stores.theme`, migration 0092):
   * display font pairing + neutral palette. Injected by ThemeTokens.astro — but ONLY the dials the
   * merchant actually chose (`fontChosen`/`toneChosen`); a store with no choice renders
   * byte-identical to before this feature existed.
   */
  theme: ResolvedTheme;
  /** `null` = this product has no published reviews. Render NO stars — do not invent a default. */
  productRating: (p: Product | string) => Rating | null;
  /** Real 5★→1★ counts from the review rows. */
  ratingHistogram: (p: Product | string) => number[];
  /** Published reviews that have text (the testimonials shown on the PDP), newest first, capped. */
  productReviews: (p: Product | string) => Review[];
  bestsellers: (list?: Product[]) => Product[];
  byCollection: (handle: string) => Product[];
  /**
   * The published collection a product "lives in" — the PDP breadcrumb, its related row and the
   * product-scoped Grid Produk. The merchant's category label wins when it names a published
   * collection the product belongs to; otherwise the first (by title) published collection that
   * contains it; otherwise undefined. Never a link built from slugified label text, which 404'd for
   * every label that is not also a collection handle ("Fashion" on a fertiliser shop).
   */
  homeCollection: (p: Product) => Collection | undefined;
  /**
   * Free-text product search over the in-memory catalog — NO extra DB round-trip (the products are
   * already loaded per request). Accent-insensitive, case-insensitive. Ranked: name-starts-with >
   * name-contains > category-contains, so "dress" returns dresses before a top merely tagged "dress".
   * Empty/blank query → []. Same `Product[]` shape the grids consume, so /cari reuses ProductListing.
   */
  search: (query: string) => Product[];
  findProduct: (handle: string) => Product | undefined;
  findCollection: (handle: string) => Collection | undefined;
};

/**
 * Handles `pages/kategori/[handle].astro` serves from its own VIRTUAL map — a computed view over the
 * store's products rather than a `collections` row. Excluded from `catalog.collections` (that list is
 * the store's REAL categories) and typed against [handle].astro's map so the two cannot drift.
 *
 * ⚠️ `promo-gajian` and `produk-terlaris` were on this list and are NOT any more. They were real rows
 * with real `collection_products` membership — the only reason they looked virtual is that
 * `byCollection` could not see membership at all, so they came back empty and the page invented a
 * substitute. Now that membership is read, a real collection resolves like any other. (`promo-gajian`
 * has since been dropped from the seed entirely — `/promo` is the promo surface. See seed.ts.)
 * the merchant's curation, not our filter.
 *
 * `semua` is the only one left, and it earns it: no store has such a row, and "everything you sell"
 * is not a curation a merchant should have to maintain by hand.
 */
export const VIRTUAL_COLLECTION_HANDLES = ["semua"] as const;
export type VirtualCollectionHandle = (typeof VIRTUAL_COLLECTION_HANDLES)[number];
const isVirtualHandle = (h: string): boolean => (VIRTUAL_COLLECTION_HANDLES as readonly string[]).includes(h);

// Merchant-uploaded media is stored as a relative /api/uploads/<name> path served by the ADMIN app.
// The storefront runs on a different origin, so rewrite those to absolute (admin base derived from
// PUBLIC_ONGKIR_API — no extra env). Seeded /products/*.webp stay relative (served from public/).
export const ADMIN_BASE = (() => {
  try {
    // RUNTIME env, not import.meta.env: built without env, the build-time read bakes in as undefined
    // and every merchant-uploaded product image would resolve against localhost. See store.ts.
    return new URL(process.env.PUBLIC_ONGKIR_API || "http://localhost:3000").origin;
  } catch {
    return "";
  }
})();
const UPLOAD_PATH = "/api/uploads/";
/** Absolute-ize an admin-served upload path (product media + the store logo). */
export const mediaUrl = (u: string) => (u.startsWith(UPLOAD_PATH) ? ADMIN_BASE + u : u);

// ── RESPONSIVE IMAGES ─────────────────────────────────────────────────────────────────────────────
//
// ⚠️ ONLY merchant uploads can be resized. `/api/uploads/*` is served by the ADMIN app, whose route
// understands `?w=`; seeded `/products/*.webp` are static files served by the STOREFRONT container,
// where `?w=` is a meaningless query string on the same full-size bytes — a srcset there would tell
// the browser four renditions exist, get four identical downloads' worth of nothing, and let it pick
// a "200w" candidate that is really 1000px. Worse than no srcset. The distinction is exactly the one
// `mediaUrl` already makes, so it is made ONCE, here — not re-derived per component.
const isUploadUrl = (u: string) =>
  u.startsWith(UPLOAD_PATH) || (!!ADMIN_BASE && u.startsWith(ADMIN_BASE + UPLOAD_PATH));

/** Must match WIDTHS in `apps/admin/app/api/uploads/[name]/route.ts` — that route REJECTS (400) any
 *  width not on its allow-list, so a value added here and not there is a broken candidate. The two
 *  constants must therefore change in the SAME commit, in both directions.
 *
 *  ⚠️ **The top of this ladder must reach the SOURCE width, and 1200 did not.** `saveImage` caps an
 *  upload's long edge at MAX_DIM = 2000, so 1600 + 2000 are the last two real renditions — and above
 *  1200 there was nothing at all: `?w=` 400s outside the allow-list, so 1200 was a hard ceiling with
 *  the merchant's 2000px original sitting on disk unreachable. `staticSrcSet` below has always
 *  appended the source as its top candidate and says why ("without this a 1920px screen would be
 *  served the 1440w file"); the upload branch simply had no equivalent.
 *  Harmless on a product card (156–296 CSS px) — this is about a `sizes="100vw"` hero, where a 1920px
 *  desktop (or a 412px phone at DPR 3) asks for more than 1200 and gets a 1200px file stretched.
 *  Safe because the route NEVER upscales: `?w=2000` on a 1000px source returns the original bytes
 *  (guard re-verified 2026-08-01 — sharp's `resize({fit:"inside"})` genuinely does enlarge, so that
 *  guard is what stops it, and it sits before the resize). The cost is bounded and known: the
 *  allow-list still caps one image at 7 cache keys (the original + 6 widths). */
/** Exported for the three cart-sourced thumbnails (`/keranjang`, `/checkout`, `/checkout/sukses`),
 *  whose `<img>` is built in the BROWSER from `localStorage.cart[].image` and so cannot call
 *  `imageSrcSet`: the pages inject this list and build the same `?w=` ladder client-side for a
 *  merchant upload. ONE list, so a rung added here reaches them in the same commit (Task 6.12). */
export const UPLOAD_WIDTHS = [200, 400, 800, 1200, 1600, 2000];

/**
 * A `srcset` for a merchant upload, or `undefined` for anything else (seeded static images, and the
 * empty string a product with no photo carries). `undefined` is deliberate: Astro omits the
 * attribute entirely, so the no-image and seed paths render byte-identically to before.
 *
 * Takes a URL that has ALREADY been through `mediaUrl` — that is what the catalog hands out.
 */
/**
 * Seeded images live under `public/` and CANNOT take `?w=`. They get real, pre-generated width files
 * instead (`apps/storefront/scripts/gen-image-widths.mjs` → `hero-1-640w.webp`), because Lighthouse
 * scored `uses-responsive-images` **0 / 461 KiB wasted** on the homepage: a 1920×1080 hero delivered
 * whole to a 412 px phone.
 *
 * ⚠️ **Every width in here is read off the FILE, never asserted by hand** — `STATIC_IMAGE_WIDTHS` is
 * generated by that script and holds each source's real intrinsic width plus the renditions that
 * actually exist beside it. The two hand-kept constants this replaces were both wrong:
 *   - the ladder had to be kept identical to the script's `PLAN` by convention alone — a rung with no
 *     file on disk is a 404 the browser may pick as its best candidate;
 *   - the ORIGINAL's descriptor was a per-directory constant, `800w` for `/products/` and `1920w` for
 *     the rest. 14 of the 70 product sources are 600 × 600 (over-claim 33%, and it is the FIRST image
 *     of every product — the one on every card and every menu thumbnail), `sections/denim-standard`
 *     is 1200 (over-claim 60%) and `sections/lookbook` is 2000 (under-claim). A descriptor is the one
 *     field in a candidate the browser cannot verify, so it believes all three.
 * An image missing from the manifest gets NO srcset. That is the safe failure: no claim beats a wrong
 * one, and re-running the generator is what adds it.
 */
const staticSrcSet = (u: string): string | undefined => {
  const src = STATIC_IMAGE_WIDTHS[u];
  if (!src) return undefined;
  const cands = src.v.map((w) => `${u.replace(/\.webp$/, `-${w}w.webp`)} ${w}w`);
  // The ORIGINAL is the top candidate — the generated ladder stops below the source width on purpose
  // (the script never upscales), so without this a 1920px screen would be served the 1440w file.
  return [...cands, `${u} ${src.w}w`].join(", ");
};

export const imageSrcSet = (u: string): string | undefined =>
  u ? (isUploadUrl(u) ? UPLOAD_WIDTHS.map((w) => `${u}?w=${w} ${w}w`).join(", ") : staticSrcSet(u)) : undefined;

async function loadCatalog(store: StoreInfo): Promise<Catalog> {
  const storeId = store.id;

  const colRows = await db.select().from(schema.collections).where(eq(schema.collections.storeId, storeId));

  // ── WHAT IS IN A COLLECTION — read from `collection_products`, never guessed ───────────────────
  //
  // `byCollection` used to be `products.filter(p => slugify(p.category) === handle)`: membership
  // inferred by SLUGIFYING A PRODUCT'S CATEGORY TEXT and hoping it equalled the collection's handle.
  // `collection_products` — the table the admin's Kategori editor writes, the merchant's actual
  // curation — was not read at all.
  //
  // It only ever worked for the demo, whose category strings happen to slugify onto its handles, and
  // it was wrong in the way that matters most: a MANUAL collection is the merchant's own curation.
  // They hand-pick products in the Kategori editor; the storefront rendered
  // `PRODUCTS.filter(p => p.compareAt || p.bestseller)` — a guess, from a hardcoded VIRTUAL map. A
  // merchant built a promo and the shop showed different goods.
  //
  // Keyed by product HANDLE (not id) because that is what `Product` carries. Intersecting with the
  // loaded `products` — already filtered to active/non-archived — is what keeps a DRAFT product out
  // of a collection that lists one.
  const memberRows = await db
    .select({ collectionHandle: schema.collections.handle, productHandle: schema.products.handle })
    .from(schema.collectionProducts)
    .innerJoin(schema.collections, eq(schema.collections.id, schema.collectionProducts.collectionId))
    .innerJoin(schema.products, eq(schema.products.id, schema.collectionProducts.productId))
    .where(eq(schema.collections.storeId, storeId));
  const membersByHandle = new Map<string, Set<string>>();
  for (const m of memberRows) {
    const set = membersByHandle.get(m.collectionHandle) ?? new Set<string>();
    set.add(m.productHandle);
    membersByHandle.set(m.collectionHandle, set);
  }

  // The store's OWN categories — derived from its rows, never from a constant.
  //
  // Was: `CATEGORY_ORDER`, a hardcoded allowlist of the DEMO store's six handles ("dress", "atasan",
  // …). Any other merchant's real collections were INVISIBLE to their own storefront — no category
  // grid, no "Kategori" dropdown, and `/kategori/<their-handle>` 404'd, because `findCollection` is
  // built from this list. Last of the family: the demo's content living in a platform default.
  //
  // Two filters the allowlist silently bypassed, both of which are the shopper's business:
  //   · `published = false` — a DRAFT category. The seed ships `outerwear` as one, and the allowlist
  //     named it anyway, so the demo has been publishing a category its merchant had switched OFF.
  //   · `archived_at` — deleted. Nothing archives a collection today, but the column decides, not us.
  //
  // ORDER: `collections` has NO ordering column (no `position`, not even `created_at` — checked), so
  // there is nothing to honour and insertion order is a random uuid away from meaningless. Sorted by
  // TITLE, id-ID collation: stable across requests, identical for every tenant, and the one order a
  // shopper can predict when scanning a category list. It is deliberately NOT the demo's old order
  // (Dress first) — reproducing that requires exactly the constant this change removes. When the
  // merchant wants their own order, the fix is a `position` column + the Kategori editor, not a list
  // in the storefront's source.
  const collections: Collection[] = colRows
    .filter((c) => c.published && !c.archivedAt && !isVirtualHandle(c.handle))
    .map((c) => ({
      handle: c.handle,
      name: c.title,
      lastModified: c.updatedAt,
      emoji: c.emoji ?? "",
      blurb: c.description ?? "",
      // The Kategori editor writes `collections.image_url`. Until now nothing read it, so a merchant
      // could upload a cover, see it saved in the admin, and never see it on their own shop — the
      // column was half-wired. `mediaUrl` makes the admin-served /api/uploads/ path absolute.
      imageUrl: c.imageUrl ? mediaUrl(c.imageUrl) : "",
      templateId: c.templateId,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "id-ID"));

  // handle → assigned category template, for EVERY collection row (not just the 6 in the nav).
  const collectionTemplateId = new Map(colRows.map((c) => [c.handle, c.templateId]));

  // products ⋈ default variant (price/compareAt) ⋈ primary media (image); non-archived, oldest→newest.
  const rows = await db
    .select({
      id: schema.products.id,
      handle: schema.products.handle,
      number: schema.products.number,
      vendor: schema.products.vendor,
      name: schema.products.title,
      description: schema.products.description,
      shortDescription: schema.products.shortDescription,
      googleCategoryPath: schema.products.googleCategoryPath,
      gender: schema.products.gender,
      ageGroup: schema.products.ageGroup,
      material: schema.products.material,
      productType: schema.products.productType,
      weightGrams: schema.productVariants.weightGrams,
      seoTitle: schema.products.seoTitle,
      seoDesc: schema.products.seoDesc,
      category: schema.products.category,
      sizes: schema.products.sizes,
      badge: schema.products.badge,
      bestseller: schema.products.bestseller,
      unitsSold: schema.products.unitsSold,
      ratingValue: schema.products.ratingValue,
      ratingCount: schema.products.ratingCount,
      createdAt: schema.products.createdAt,
      templateId: schema.products.templateId,
      updatedAt: schema.products.updatedAt,
      price: schema.productVariants.priceIdr,
      compareAt: schema.productVariants.compareAtIdr,
      image: schema.productMedia.url,
    })
    .from(schema.products)
    .innerJoin(
      schema.productVariants,
      and(eq(schema.productVariants.productId, schema.products.id), eq(schema.productVariants.position, 0)),
    )
    .leftJoin(
      schema.productMedia,
      and(eq(schema.productMedia.productId, schema.products.id), eq(schema.productMedia.position, 0)),
    )
    // `= 'active'`, not `!= 'archived'`. The enum is active | draft | archived, and excluding only the
    // archived left DRAFTS on the shop: the demo publishes `gamis-syari` and `dress-batik` — 2 of its
    // 14 products — in the grid, on the PDP, and into the cart.
    //
    // The teeth were already in place and pointed the other way: `/api/public/order` looks products up
    // with `eq(status, "active")`, so a draft is NOT buyable. So the shopper could browse it, open it,
    // add it, fill in their name, address, kecamatan and payment — and only then be told the product
    // does not exist. The boundary was right; the shopfront was lying to it.
    //
    // Same rule the collections above now follow (`published`): the merchant's publication state
    // decides what a shopper is allowed to see, not us.
    .where(and(eq(schema.products.storeId, storeId), eq(schema.products.status, "active")))
    .orderBy(asc(schema.products.createdAt));

  // real variants: option types + a row per combo (price/stock), keyed by product id
  const optRows = await db
    .select({ productId: schema.productOptions.productId, name: schema.productOptions.name })
    .from(schema.productOptions)
    .innerJoin(schema.products, eq(schema.products.id, schema.productOptions.productId))
    .where(eq(schema.products.storeId, storeId))
    .orderBy(asc(schema.productOptions.position));
  const varRows = await db
    .select({
      productId: schema.productVariants.productId,
      option1: schema.productVariants.option1,
      option2: schema.productVariants.option2,
      option3: schema.productVariants.option3,
      seq: schema.productVariants.seq,
      sku: schema.productVariants.sku,
      barcode: schema.productVariants.barcode,
      price: schema.productVariants.priceIdr,
      compareAt: schema.productVariants.compareAtIdr,
      // SUM across locations, GROUPED BY the variant. The left join is one row per
      // (variant, location) and `inventory_levels` is unique(variant, location) — so a variant stocked
      // at two warehouses used to appear TWICE in this array. On the storefront that was a duplicate
      // option; in the product feed it is two <item>s with an identical <g:id>, which Google rejects.
      // Single-location today, which is exactly why it was invisible.
      // ⚠️ `.mapWith(Number)` is load-bearing, not decoration. postgres.js returns a bigint `sum()`
      // as a STRING, so `sql<number>` was a lie the compiler could not catch: the served HTML carried
      // `"stock":"20"`. It is benign only by luck — every consumer today compares or concatenates,
      // and `"20" <= 5` coerces correctly — but the first one that ADDS gets `"20" + 1 === "201"`,
      // silently, on a stock number. This became an aggregate in `54c98e5` (ADR 0013); it was a plain
      // column select before, which is why the type was right until it wasn't.
      stock: sql<number>`coalesce(sum(${schema.inventoryLevels.available}), 0)`.mapWith(Number),
    })
    .from(schema.productVariants)
    .innerJoin(schema.products, eq(schema.products.id, schema.productVariants.productId))
    .leftJoin(schema.inventoryLevels, eq(schema.inventoryLevels.variantId, schema.productVariants.id))
    .where(eq(schema.products.storeId, storeId))
    // Grouping by the PRIMARY KEY lets Postgres treat every other product_variants column as
    // functionally dependent, so none of them has to be repeated here.
    .groupBy(schema.productVariants.id)
    // DISPLAY order. It used to be load-bearing for identity — this array's index WAS the catalog id's
    // ordinal — which is why the `id` tiebreaker is here at all. Since ADR 0013 the id comes from
    // `seq`, so a tie in `position` can no longer make the feed and the conversion disagree about which
    // variant is which. The tiebreaker stays so rendering is at least deterministic.
    .orderBy(asc(schema.productVariants.position), asc(schema.productVariants.id));

  // The rest of the gallery: every product_media row after position 0, in order. The PDP read only the
  // seed's `-2..-5` filename convention, so a merchant who uploaded 3 photos saw ONE on the shop, and
  // the product feed published one image (owner 2026-12-09, demo catalogue refresh).
  const mediaRows = await db
    .select({ productId: schema.productMedia.productId, url: schema.productMedia.url })
    .from(schema.productMedia)
    .innerJoin(schema.products, eq(schema.products.id, schema.productMedia.productId))
    .where(and(eq(schema.products.storeId, storeId), sql`${schema.productMedia.position} > 0`))
    .orderBy(asc(schema.productMedia.position), asc(schema.productMedia.id));
  const galleryById = new Map<string, string[]>();
  for (const m of mediaRows) {
    const l = galleryById.get(m.productId) ?? [];
    l.push(mediaUrl(m.url));
    galleryById.set(m.productId, l);
  }

  const optNamesById = new Map<string, string[]>();
  for (const o of optRows) {
    const l = optNamesById.get(o.productId) ?? [];
    l.push(o.name);
    optNamesById.set(o.productId, l);
  }
  const variantsById = new Map<string, VariantRow[]>();
  for (const v of varRows) {
    const l = variantsById.get(v.productId) ?? [];
    l.push({ option1: v.option1, option2: v.option2, option3: v.option3, seq: v.seq, sku: v.sku, barcode: v.barcode, price: v.price, compareAt: v.compareAt, stock: v.stock ?? 0 });
    variantsById.set(v.productId, l);
  }

  const optionsFor = (id: string): { name: string; values: string[] }[] => {
    const names = optNamesById.get(id) ?? [];
    const vlist = variantsById.get(id) ?? [];
    return names.map((name, i) => {
      const key = (i === 0 ? "option1" : "option2") as "option1" | "option2";
      const seen = new Set<string>();
      const values: string[] = [];
      for (const v of vlist) {
        const val = v[key];
        if (val && !seen.has(val)) {
          seen.add(val);
          values.push(val);
        }
      }
      return { name, values };
    });
  };

  // Flash sale (PROMO P3): productId → { price, endsAt } for sales live RIGHT NOW. Same window rule the
  // order API applies (status <> 'nonaktif' AND now ∈ [starts_at, ends_at)), so the price the card advertises
  // is the price the order will charge. Lower price wins if a product is in two overlapping sales.
  const flashRows = await db
    .select({ productId: schema.flashSaleItems.productId, price: schema.flashSaleItems.salePriceIdr, endsAt: schema.flashSales.endsAt })
    .from(schema.flashSaleItems)
    .innerJoin(schema.flashSales, eq(schema.flashSales.id, schema.flashSaleItems.flashSaleId))
    .where(
      and(
        eq(schema.flashSales.storeId, storeId),
        // `nonaktif` is OFF; the window below IS the schedule. Requiring `aktif` meant a sale the
        // editor saved as `terjadwal` never went live — nothing ever promoted the row.
        ne(schema.flashSales.status, "nonaktif"),
        sql`now() >= ${schema.flashSales.startsAt}`,
        sql`now() < ${schema.flashSales.endsAt}`,
      ),
    );
  const flashById = new Map<string, { price: number; endsAt: Date }>();
  for (const f of flashRows) {
    const prev = flashById.get(f.productId);
    if (!prev || f.price < prev.price) flashById.set(f.productId, { price: f.price, endsAt: f.endsAt });
  }

  const products: Product[] = rows.map((r) => {
    const options = optionsFor(r.id);
    // A live flash sale overrides the display price ONLY downward: `price` becomes the sale, `compareAt`
    // keeps (or becomes) the original so the card strikes through it. Matches the order's Math.min.
    const flash = flashById.get(r.id);
    const onSale = flash != null && flash.price < r.price;
    const price = onSale ? flash!.price : r.price;
    const compareAt = onSale ? r.price : (r.compareAt ?? undefined);
    // ⚠️ The sale has to reach the VARIANT rows too, not just the headline price. The PDP's picker
    // rewrites the price from `variants[]` on load, so a flash product WITH options rendered the
    // pre-sale price next to its own "-43%" badge while `/api/public/order` charged the sale price
    // (it does the same `Math.min` server-side). The page contradicted itself and under-sold the cut.
    // `Math.min` per row, so a variant already cheaper than the sale price is never marked UP.
    const rawVariants = variantsById.get(r.id) ?? [];
    const variants = onSale
      ? rawVariants.map((v) => {
          const eff = Math.min(v.price, flash!.price);
          return {
            ...v,
            price: eff,
            // ⚠️ The variant's OWN pre-sale price becomes its struck price — otherwise capping
            // `price` here destroys the only record of what this variant normally costs, and the PDP
            // is left striking the PRODUCT-level base against every variant. On a product whose
            // variants differ in price that understates the cut on the dearer ones.
            // Same rule the product level already uses (`compareAt = onSale ? r.price : …`): strike
            // the price the shopper would otherwise pay, not the merchant's own marketing compareAt.
            // `eff < v.price` guards the variant that is ALREADY cheaper than the flash price — `min`
            // keeps its own price, so there is no cut, so nothing may be struck.
            compareAt: eff < v.price ? v.price : v.compareAt,
          };
        })
      : rawVariants;
    return {
      handle: r.handle,
      lastModified: r.updatedAt ?? r.createdAt,
      number: r.number,
      vendor: r.vendor ?? undefined,
      name: r.name,
      price,
      compareAt,
      flashEndsAt: onSale ? flash!.endsAt.toISOString() : undefined,
      // NOT gated on `onSale`: a sale that does not beat the DEFAULT variant can still cap a dearer one.
      flashPrice: flash?.price,
      // A product with no merchant label shows the published collection it lives in (first by title),
      // so cards, the palette, filters and the feed's product_type never read blank — or "Fashion",
      // the editor's old unchosen default that every non-fashion shop inherited.
      ...((cat) => ({ category: cat, categoryHandle: slugify(cat) }))(
        r.category?.trim() || collections.find((c) => membersByHandle.get(c.handle)?.has(r.handle))?.name || "",
      ),
      // "" = this product has no photo. It used to GUESS a filename from the handle
      // (`/products/${r.handle}.webp`), which is a convention only the SEED follows: `r.image` comes
      // from the product_media join, so a merchant who creates a product and does not upload a photo
      // has no row, the guess points at a file that was never written, and every card in every grid
      // renders the browser's broken-image glyph. Latent on the demo store (all 14 products have
      // media and the guessed files happen to exist) and guaranteed on the first real merchant.
      // Callers render a placeholder instead — never fabricate a URL you have not been given.
      image: r.image ? mediaUrl(r.image) : "",
      gallery: r.image ? (galleryById.get(r.id) ?? []) : [],
      description: r.description ?? "",
      shortDescription: r.shortDescription?.trim() || undefined,
      googleCategoryPath: r.googleCategoryPath ?? undefined,
      gender: r.gender ?? undefined,
      ageGroup: r.ageGroup ?? undefined,
      material: r.material ?? undefined,
      productType: r.productType ?? undefined,
      weightGrams: r.weightGrams ?? undefined,
      seoTitle: r.seoTitle ?? undefined,
      seoDesc: r.seoDesc ?? undefined,
      sizes: (r.sizes as string[] | null) ?? [],
      badge: r.badge ?? undefined,
      bestseller: r.bestseller,
      unitsSold: Number(r.unitsSold ?? 0),
      options: options.length ? options : undefined,
      variants: variants.length ? variants : undefined,
      createdAt: r.createdAt.getTime(),
      templateId: r.templateId,
    };
  });

  // lazy: every published review up to this cap is rendered into the PDP (five on the page, the rest
// in the "Semua ulasan" dialog). A product past ~50 text reviews should page them through an API instead.
const REVIEWS_PER_PRODUCT = 50;

// RATINGS — aggregated from the REAL `reviews` table, published rows only.
  //
  // `products.rating_value` / `rating_count` are written by exactly one thing: the seed. Nothing ever
  // recomputes them from `reviews`, so the PDP was advertising "4.8 · 187 ulasan" on a catalog that
  // holds 8 reviews in total (5 published). Worse, the old fallbacks (`?? 4.5` and `{value:4.5,
  // count:40}`) handed a brand-new store 4.5 stars on a product with zero reviews, forever.
  //
  // A star rating is the strongest purchase signal on the page and an advertising claim under
  // Indonesian consumer law — and the merchant's real, moderated reviews were never reaching a
  // shopper at all. So: count what exists, and when nothing exists, say nothing.
  //
  // `null` (not a default) is the answer for "no reviews yet" — the UI must render no stars at all,
  // because "0 ulasan · ★☆☆☆☆" reads as a bad product rather than a new one.
  const reviewRows = await db
    .select({
      productId: schema.reviews.productId,
      rating: schema.reviews.rating,
      body: schema.reviews.body,
      reply: schema.reviews.reply,
      createdAt: schema.reviews.createdAt,
      author: schema.customers.name,
    })
    .from(schema.reviews)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.reviews.customerId))
    .where(and(eq(schema.reviews.storeId, storeId), eq(schema.reviews.status, "terbit")));

  // First name + last initial ("Siti Nurhaliza" → "Siti N.") — the way a review site shows a buyer,
  // enough to feel real without publishing a full name.
  const authorName = (n: string | null): string => {
    if (!n?.trim()) return "Pelanggan";
    const parts = n.trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
  };
  const nowMs = Date.now();

  const byProduct = new Map<string, number[]>();
  const reviewsByProduct = new Map<string, Review[]>();
  for (const r of reviewRows) {
    if (!r.productId) continue;
    const list = byProduct.get(r.productId) ?? [];
    list.push(r.rating);
    byProduct.set(r.productId, list);
    // Only rows WITH text become testimonials — a bare star still counts toward the average/histogram.
    if (r.body?.trim()) {
      const rl = reviewsByProduct.get(r.productId) ?? [];
      rl.push({
        rating: r.rating,
        author: authorName(r.author),
        body: r.body.trim(),
        reply: r.reply?.trim() || null,
        daysAgo: Math.max(0, Math.floor((nowMs - new Date(r.createdAt).getTime()) / 86_400_000)),
      });
      reviewsByProduct.set(r.productId, rl);
    }
  }
  const ratings: Record<string, Rating> = {};
  const starsByHandle: Record<string, number[]> = {};
  const reviewsByHandle: Record<string, Review[]> = {};
  for (const r of rows) {
    const stars = byProduct.get(r.id) ?? [];
    if (!stars.length) continue; // no reviews → no entry → productRating() returns null
    const sum = stars.reduce((a, b) => a + b, 0);
    ratings[r.handle] = { value: Math.round((sum / stars.length) * 10) / 10, count: stars.length };
    starsByHandle[r.handle] = stars;
    const rl = reviewsByProduct.get(r.id);
    if (rl) reviewsByHandle[r.handle] = rl.sort((a, b) => a.daysAgo - b.daysAgo).slice(0, REVIEWS_PER_PRODUCT);
  }

  // ADR 0009 — all page templates in one query, cached with the catalog: rendering a template
  // (any number of sections) costs ZERO extra DB round-trips at request time.
  const templates = await getStoreTemplates(storeId);

  return {
    store,
    collections,
    products,
    homepageTemplate: templates.homepage,
    templates,
    categoryTemplate: (handle) =>
      resolveTemplate(templates, collectionTemplateId.get(handle) ?? null, templates.categoryDefault),
    productTemplate: (p) => resolveTemplate(templates, p.templateId, templates.productDefault),
    brandShades: brandShadesFor(store.brandColor),
    theme: resolveTheme(store),
    productRating: (p) => ratings[typeof p === "string" ? p : p.handle] ?? null,
    // The real 5→1 histogram, counted from the actual review rows — not a curve fitted to a fake mean.
    ratingHistogram: (p) => {
      const stars = starsByHandle[typeof p === "string" ? p : p.handle] ?? [];
      const buckets = [0, 0, 0, 0, 0]; // index 0 = 5★ … index 4 = 1★
      for (const n of stars) {
        const i = 5 - Math.min(5, Math.max(1, n));
        buckets[i] += 1;
      }
      return buckets;
    },
    productReviews: (p) => reviewsByHandle[typeof p === "string" ? p : p.handle] ?? [],
    // SORTED BY units_sold, not filtered by a flag — so "Paling Dicari" is true by construction and
    // `limit` means "the top N" instead of "however many happen to be ticked".
    //
    // It was `list.filter(p => p.bestseller)`. Two things were wrong at once. The flag CONTRADICTS the
    // data sitting in the next column: the demo flags `hijab-voal` (321 sold) and `blouse-katun`, and
    // does NOT flag `celana-kulot` (869) or `kemeja-oversized` (818) — so the shop's "most wanted"
    // shelf was the merchant's guess, not their sales. And it returned however many were ticked (3),
    // so a 4-up grid had a hole in it; `keranjang.astro` had already grown a workaround to top the row
    // up from the rest of the catalogue, which is the symptom of exactly this.
    //
    // The registry's own comment on `mode: "terlaris"` claimed it "sorts the whole catalog by all-time
    // units_sold". It did not. Now it does, and the comment is true.
    bestsellers: (list = products) => list.slice().sort((a, b) => b.unitsSold - a.unitsSold),
    // The merchant's own membership. A handle with no rows returns [] — NOT "everything whose
    // category text happens to slugify to this", which is how a manual collection used to render
    // somebody else's guess.
    byCollection: (handle) => {
      const members = membersByHandle.get(handle);
      if (!members) return [];
      return products.filter((p) => members.has(p.handle));
    },
    // A filter over the products ALREADY in memory — never a new query. Rank each hit (0 = name
    // starts with the query, 1 = name contains it, 2 = only the category contains it) and drop the
    // misses. Array.sort is stable in every engine we ship to, so within a rank the products keep the
    // catalog's oldest-first order. `q` is trimmed+folded here; the page trims+caps it before calling.
    search: (query) => {
      const q = foldText(query.trim());
      if (!q) return [];
      const scored: { p: Product; rank: number }[] = [];
      for (const p of products) {
        const name = foldText(p.name);
        let rank = -1;
        if (name.startsWith(q)) rank = 0;
        else if (name.includes(q)) rank = 1;
        else if (foldText(p.category).includes(q)) rank = 2;
        if (rank >= 0) scored.push({ p, rank });
      }
      return scored.sort((a, b) => a.rank - b.rank).map((s) => s.p);
    },
    homeCollection: (p) => {
      const isIn = (c: Collection) => membersByHandle.get(c.handle)?.has(p.handle) ?? false;
      const own = collections.find((c) => c.handle === p.categoryHandle);
      return own && isIn(own) ? own : collections.find(isIn);
    },
    findProduct: (handle) => products.find((p) => p.handle === handle),
    findCollection: (handle) => collections.find((c) => c.handle === handle),
  };
}

/** The resolved store's catalog. Memoized per store id (short TTL) — see src/data/cache.ts. */
export async function getCatalog(store: StoreInfo): Promise<Catalog> {
  return cached(`catalog:${store.id}`, () => loadCatalog(store));
}

// ---- pure helpers (no store scope needed) ----

// REMOVED: `ratingBreakdown()` fitted a plausible-looking star distribution to an aggregate score.
// It never counted anything — it manufactured a histogram. Use `catalog.ratingHistogram(product)`,
// which counts the real review rows.

// Moved to the pure module so it can be tested without a database; re-exported for every caller.
export { productImages } from "./product-images";

// Newest first — for the Grid Produk "terbaru" mode.
export const recentProducts = (list: Product[]) => [...list].sort((a, b) => b.createdAt - a.createdAt);

// Shuffled — for the Grid Produk "acak" mode. Server-rendered only, no client hydration to
// mismatch (the admin's mock-data determinism rule is about a different, React SSR+CSR concern).
export const randomProducts = (list: Product[]) => {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

// Payment channels offered at checkout (+ COD). Platform-wide (not store-scoped) → own cache key.
//
// BOTH flags must hold, and the difference is the shopper's money:
//   `enabled` — WE (super-admin) chose to offer it.
//   `active`  — AUTOLARIS actually accepts it, from a live probe (`create_payment` → rc == "00").
//
// This used to filter on `enabled` alone. It only ever worked because the two sets happened to
// coincide (6 channels: QRIS + 5 VA). The moment anyone enables a channel the gateway has NOT
// activated — the obvious thing to do when you want to "turn everything on and test" — the shopper
// is shown a payment method that CANNOT be charged: they pick OVO, we call create_payment, AutoLaris
// answers rc=07, and the sale dies at the last step with the buyer's money already in hand mentally.
// Probed live 2026-07-14: 6 active (rc=00), 9 refused (rc=07 — BSI, CIMB, Danamon, DANA, ShopeePay,
// LinkAja, GoPay, Alfamart, Indomaret). An `enabled` flag is an intention; `active` is a fact. Offer
// only what the gateway will actually take.
//
// Note the asymmetry this fixes: the merchant's own SUBSCRIPTION payment (admin
// `lib/actions/payment-settings.ts`) already filtered on `enabled && active` — so we were protecting
// our own invoice while exposing the shopper's checkout. Backwards.
// SOM-5 (ADR 0023): TokoΦ's platform AutoLaris key is strictly for merchant subscription invoices
// and is no longer offered on shopper checkouts. Shoppers pay by direct bank transfer to the
// SOM-4 (ADR 0023): online payment channels come strictly from THIS store's active, connected,
// unbroken payment plugin (`store_plugins.settings`, non-secret JSONB) — never from
// `platform_payment_channels` (subscription-only). Uncached so turning off the plugin, toggling a
// channel, or a rejected key (`broken_at`) takes effect on the very next checkout request.
export type StorePaymentChannel = {
  code: string;
  label: string;
  kind: string;
  feeType: "flat" | "pct";
  feeValue: number;
  feeBase: "payable" | "omset";
};

const VALID_PLUGIN_KINDS = new Set(["qris", "va", "ewallet", "retail"]);

export async function enabledPaymentChannels(storeId?: string): Promise<StorePaymentChannel[]> {
  if (!storeId) return [];
  const rows = await db
    .select({ settings: schema.storePlugins.settings })
    .from(schema.storePlugins)
    .where(
      and(
        eq(schema.storePlugins.storeId, storeId),
        eq(schema.storePlugins.enabled, true),
        isNotNull(schema.storePlugins.connectedAt),
        isNotNull(schema.storePlugins.secretEnc),
        isNull(schema.storePlugins.brokenAt),
      ),
    );
  const seen = new Set<string>();
  const out: StorePaymentChannel[] = [];
  for (const row of rows) {
    if (!row.settings || typeof row.settings !== "object") continue;
    const settings = row.settings as Record<string, unknown>;
    const handle = typeof settings.callback_handle === "string" ? settings.callback_handle.trim() : "";
    if (!/^[a-f0-9]{16,64}$/.test(handle)) continue;
    const avail = Array.isArray(settings.available_channels) ? settings.available_channels : [];
    const enabledRaw = Array.isArray(settings.enabled_channels) ? settings.enabled_channels : [];
    const enabledSet = new Set(
      enabledRaw.filter((v): v is string => typeof v === "string").map((v) => v.trim().toUpperCase()),
    );
    if (enabledSet.size === 0) continue;
    for (const item of avail) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const code = typeof r.code === "string" ? r.code.trim().toUpperCase() : "";
      const kind = typeof r.kind === "string" ? r.kind.trim().toLowerCase() : "";
      const label = typeof r.label === "string" && r.label.trim() ? r.label.trim() : code;
      if (!code || code === "COD" || seen.has(code) || !enabledSet.has(code) || !VALID_PLUGIN_KINDS.has(kind)) {
        continue;
      }
      seen.add(code);
      // Seller-owned payment plugin: Rp0 TokoΦ admin fee (matches /api/public/order buyerPayable).
      out.push({ code, label, kind, feeType: "flat", feeValue: 0, feeBase: "payable" });
    }
  }
  return out;
}

/**
 * The payment kinds a shopper can actually use, as words — the ONE vocabulary for both callers.
 *
 * ⚠️ THE TWO CALLERS NEED DIFFERENT CASING AND THAT IS WHY THIS TAKES A PARAMETER, not why it should
 * be two maps. `index.astro` renders a badge TITLE ("Transfer Bank & QRIS"); `keranjang.astro` puts
 * the same words mid-sentence ("Pembayaran lewat kanal resmi — transfer bank & QRIS."). They were
 * two hand-kept copies that differed only in capitalisation — the shape where the next edit changes
 * one and silently leaves the other making a different claim about which channels are live.
 *
 * An unknown kind is DROPPED rather than printed raw: a new `platform_payment_channels.kind` must be
 * given a word here deliberately, never leaked to a shopper as a database token.
 */
const PAYMENT_KIND_WORDS: Record<string, { title: string; sentence: string }> = {
  qris: { title: "QRIS", sentence: "QRIS" },
  va: { title: "Transfer Bank", sentence: "transfer bank" },
  ewallet: { title: "E-Wallet", sentence: "e-wallet" },
  retail: { title: "Gerai Retail", sentence: "gerai retail" },
};

export async function paymentKindWords(style: "title" | "sentence", storeId?: string): Promise<string[]> {
  const kinds = [...new Set((await enabledPaymentChannels(storeId)).map((c) => c.kind))];
  return kinds.map((k) => PAYMENT_KIND_WORDS[k]?.[style] ?? null).filter((w): w is string => !!w);
}

// COD (bayar di tempat) — what checkout needs to decide whether to OFFER the option.
//
// `enabled` = the MERCHANT switched it on (store_settings.cod_enabled, migration 0038, default
// false) AND the platform allows COD at all (platform_cod.enabled). The remaining limits are
// per-ORDER, so they are handed to the page and evaluated live as the shopper fills the form:
//   · maxAmountIdr    — platform_cod.max_amount_idr (0 = no cap), checked against subtotal + ongkir
//   · allowedProvinces — platform_cod.allowed_provinces ([] = anywhere), checked against the province
//   · per-service      — /api/public/ongkir stamps each rate with the EFFECTIVE `cod` flag
// Every one of these is re-checked by /api/public/order (apps/admin/lib/cod.ts) — THAT is the
// boundary; this only decides what to render, so a shopper is never offered a COD we would reject.
// Merchant PPN, read for the checkout display so the shopper sees the same total the order API charges
// (both use @tokophi/lib computeTax). OFF unless the merchant opted in. /api/public/order re-reads
// these columns and is the authoritative money — this only decides what the summary shows.
export type StoreTax = { enabled: boolean; ratePct: number; inclusive: boolean };

export async function storeTaxSettings(storeId: string): Promise<StoreTax> {
  // NOT cached: the order API reads these columns live, so a cached value here would let the checkout
  // render one PPN while the order charges another for the length of the TTL right after a merchant
  // changes the setting. A single PK lookup per checkout SSR is cheap; charging ≠ shown is not.
  const [ss] = await db
    .select({ enabled: schema.storeSettings.taxEnabled, ratePct: schema.storeSettings.taxRatePct, inclusive: schema.storeSettings.taxInclusive })
    .from(schema.storeSettings)
    .where(eq(schema.storeSettings.storeId, storeId))
    .limit(1);
  return { enabled: !!ss?.enabled, ratePct: Number(ss?.ratePct ?? 0), inclusive: !!ss?.inclusive };
}

// Automatic free shipping (PROMO P1) — the checkout shows ongkir GRATIS when subtotal ≥ minIdr. NOT
// cached, same reason as tax: /api/public/order re-reads these columns and is the authoritative money.
export type StoreFreeShip = { enabled: boolean; minIdr: number };
// Cached like `storeCodPolicy`: the header reads it on EVERY page since the redesign (announcement bar).
export async function storeFreeShip(storeId: string): Promise<StoreFreeShip> {
  return cached(`store:freeship:${storeId}`, async () => {
    const [ss] = await db
      .select({ enabled: schema.storeSettings.freeShipEnabled, minIdr: schema.storeSettings.freeShipMinIdr })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.storeId, storeId))
      .limit(1);
    return { enabled: !!ss?.enabled, minIdr: Number(ss?.minIdr ?? 0) };
  });
}

// Active voucher codes to SHOWCASE on the /promo hub (PROMO P4). A code shows only while it is usable:
// not `nonaktif`, inside its window, and not exhausted. The order API (lib/promo `applyDiscount`) is
// still the authority — this only advertises; a code that races to its usage limit fails there cleanly.
export type VoucherPromo = { code: string; kind: string; value: number; minPurchaseIdr: number; endsAt: string | null };
export async function activeVouchers(storeId: string): Promise<VoucherPromo[]> {
  const rows = await db
    .select({
      code: schema.discounts.code, kind: schema.discounts.kind, value: schema.discounts.value,
      minPurchaseIdr: schema.discounts.minPurchaseIdr, endsAt: schema.discounts.endsAt,
    })
    .from(schema.discounts)
    .where(
      and(
        eq(schema.discounts.storeId, storeId),
        // `nonaktif` is OFF; the DATES are the schedule. Requiring `aktif` meant a `terjadwal`
        // voucher whose window had opened was redeemable at checkout (applyDiscount only rejects
        // `nonaktif`) yet invisible here — three different definitions of "usable" for one row.
        ne(schema.discounts.status, "nonaktif"),
        sql`(${schema.discounts.startsAt} is null or now() >= ${schema.discounts.startsAt})`,
        sql`(${schema.discounts.endsAt} is null or now() < ${schema.discounts.endsAt})`,
        sql`(${schema.discounts.usageLimit} is null or ${schema.discounts.usedCount} < ${schema.discounts.usageLimit})`,
      ),
    )
    .orderBy(asc(schema.discounts.code));
  return rows.map((r) => ({
    code: r.code, kind: r.kind, value: r.value, minPurchaseIdr: Number(r.minPurchaseIdr ?? 0),
    endsAt: r.endsAt ? r.endsAt.toISOString() : null,
  }));
}

// Promo hub (/promo) banner config (PROMO P4b). Null columns fall back to defaults in the page, so the
// hub always renders. Cheap single-row read at SSR, like storeFreeShip.
export type PromoHub = { title: string | null; subtitle: string | null; bannerUrl: string | null };
// Store affiliate programme (0125, ADR 0022) — gates `/affiliate` and the checkout code field. NOT
// cached: the seller switching the programme off must take both down on the next request.
export async function storeAffiliateEnabled(storeId: string): Promise<boolean> {
  const [ss] = await db
    .select({ enabled: schema.storeSettings.affiliateEnabled })
    .from(schema.storeSettings)
    .where(eq(schema.storeSettings.storeId, storeId))
    .limit(1);
  return !!ss?.enabled;
}

/** Order emails to buyers (0149): lets the checkout say what the email field is for. Uncached, like the switch above. */
export async function storeBuyerEmailEnabled(storeId: string): Promise<boolean> {
  const [ss] = await db
    .select({ enabled: schema.storeSettings.buyerEmailEnabled })
    .from(schema.storeSettings)
    .where(eq(schema.storeSettings.storeId, storeId))
    .limit(1);
  return !!ss?.enabled;
}

/** `/affiliate`'s terms: the switch plus the store DEFAULT rate and hold days (per-product overrides are not
 *  shown — the page says "standar"). Same uncached single-row read; null when the programme is off. */
export async function storeAffiliateTerms(storeId: string): Promise<{ rateBps: number; holdDays: number } | null> {
  const [ss] = await db
    .select({
      enabled: schema.storeSettings.affiliateEnabled,
      rateBps: schema.storeSettings.affiliateRateBps,
      holdDays: schema.storeSettings.affiliateHoldDays,
    })
    .from(schema.storeSettings)
    .where(eq(schema.storeSettings.storeId, storeId))
    .limit(1);
  return ss?.enabled ? { rateBps: ss.rateBps, holdDays: ss.holdDays } : null;
}

export async function promoHub(storeId: string): Promise<PromoHub> {
  const [ss] = await db
    .select({ title: schema.storeSettings.promoHubTitle, subtitle: schema.storeSettings.promoHubSubtitle, bannerUrl: schema.storeSettings.promoHubBannerUrl })
    .from(schema.storeSettings)
    .where(eq(schema.storeSettings.storeId, storeId))
    .limit(1);
  return { title: ss?.title ?? null, subtitle: ss?.subtitle ?? null, bannerUrl: ss?.bannerUrl ?? null };
}

export type StoreCodPolicy = { enabled: boolean; maxAmountIdr: number; allowedProvinces: string[] };

export async function storeCodPolicy(storeId: string): Promise<StoreCodPolicy> {
  return cached(`store:cod:${storeId}`, async () => {
    const [[ss], [pc]] = await Promise.all([
      db
        .select({ cod: schema.storeSettings.codEnabled })
        .from(schema.storeSettings)
        .where(eq(schema.storeSettings.storeId, storeId))
        .limit(1),
      db
        .select({
          enabled: schema.platformCod.enabled,
          maxAmountIdr: schema.platformCod.maxAmountIdr,
          allowedProvinces: schema.platformCod.allowedProvinces,
        })
        .from(schema.platformCod)
        .limit(1),
    ]);
    const list = Array.isArray(pc?.allowedProvinces) ? (pc.allowedProvinces as unknown[]) : [];
    return {
      enabled: !!ss?.cod && !!pc?.enabled,
      maxAmountIdr: Number(pc?.maxAmountIdr ?? 0),
      allowedProvinces: list.filter((p): p is string => typeof p === "string" && !!p.trim()),
    };
  });
}

/** Just the on/off bit (homepage values band — no order in scope there). */
export async function storeCodEnabled(storeId: string): Promise<boolean> {
  return (await storeCodPolicy(storeId)).enabled;
}

export type StoreManualTransferOffer = { enabled: boolean; bankName: string | null };

/**
 * SOM-1c (ADR 0023): manual bank transfer is offered at checkout ONLY when this store enabled
 * `store_payment_methods(method='transfer')` AND holds a complete bank account in `store_settings`.
 * Never exposes `bankAccount` or `bankHolder` before an order is placed.
 */
export async function storeManualTransferOffer(storeId: string): Promise<StoreManualTransferOffer> {
  return cached(`store:transfer:${storeId}`, async () => {
    const [[pm], [ss]] = await Promise.all([
      db
        .select({ enabled: schema.storePaymentMethods.enabled })
        .from(schema.storePaymentMethods)
        .where(
          and(
            eq(schema.storePaymentMethods.storeId, storeId),
            eq(schema.storePaymentMethods.method, "transfer"),
          ),
        )
        .limit(1),
      db
        .select({
          bankName: schema.storeSettings.bankName,
          bankAccount: schema.storeSettings.bankAccount,
          bankHolder: schema.storeSettings.bankHolder,
        })
        .from(schema.storeSettings)
        .where(eq(schema.storeSettings.storeId, storeId))
        .limit(1),
    ]);
    const bankName = ss?.bankName?.trim() ?? "";
    const bankAccount = ss?.bankAccount?.trim() ?? "";
    const bankHolder = ss?.bankHolder?.trim() ?? "";
    if (!pm?.enabled || !bankName || !bankAccount || !bankHolder) {
      return { enabled: false, bankName: null };
    }
    return { enabled: true, bankName };
  });
}
