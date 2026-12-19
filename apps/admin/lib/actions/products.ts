"use server";
import { schema } from "@tokophi/db";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireCapability } from "@/lib/rbac";
import { productFields } from "@/lib/product-fields";
import { productNumberProblem } from "@/lib/product-numbers";
import { copyTitle, fitText, PRODUCT_SHORT_DESC_MAX, productTextProblem } from "@/lib/product-text";
import { withTenant } from "@/lib/tenant";
import { allocateProductNumber, allocateVariantSeq } from "@/lib/catalog-numbering";
import { defaultInventoryLevelId, defaultLocationId } from "@/lib/inventory-location";
import { gateDigest } from "@/lib/gate-error";
import { syncAutoCollections } from "@/lib/auto-collections";
import { IMPORT_MAX_ROWS, importItemProblems, slugify, uniqueHandle, type ImportItem } from "@/lib/product-import";

export type VariantInput = {
  option1?: string | null;
  option2?: string | null;
  option3?: string | null;
  price: number;
  stock: number;
  /** The stock this variant had when the editor LOADED it (O-04). Present on an edit; absent on a
   *  create or a brand-new option combo. The save only writes stock the merchant changed, and only if
   *  the row still holds this value — see `setInventory` in `updateProduct`. */
  loadedStock?: number | null;
  sku?: string | null;
  // `product_variants.barcode` has existed since the table did, and the storefront's product feed
  // READS it — `validGtin()` in apps/storefront/src/lib/product-feed.ts turns it into `<g:gtin>`.
  // Nothing in the Seller panel ever wrote it: the editor rendered a "Barcode" input whose value
  // `buildInput()` dropped on the floor. It travels with `sku`, on the same row, for the same reason.
  // ⚠️ The variant MATRIX has no barcode column yet, so today only the implicit-default row carries
  // one (the editor disables the field once a product has variants). When the matrix grows one, it
  // fills this field per row and nothing else here has to change.
  barcode?: string | null;
};

export type ProductInput = {
  name: string;
  description: string;
  shortDescription?: string;
  status: "active" | "draft";
  category: string;
  productType?: string;
  vendor?: string;
  seoTitle?: string;
  seoDesc?: string;
  googleCategoryId?: number | null;
  googleCategoryPath?: string | null;
  gender?: string | null;
  ageGroup?: string | null;
  /** The editor filled `googleCategoryId` itself (owner 2026-11-05 auto-fill) — treat it like the
   *  server's own suggestion: FK-checked, dropped (not failed) when the taxonomy row is missing. */
  googleCategoryAuto?: boolean;
  material?: string | null;
  handle: string;
  price: number;
  compareAt?: number | null;
  cost?: number | null;
  sku?: string;
  barcode?: string;
  weightGrams?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  stock: number;
  /** Same as `VariantInput.loadedStock`, for a product with no variant matrix. */
  loadedStock?: number | null;
  // real variants: option definitions (names + values) + one row per option-combo.
  // When empty/absent, the product has a single implicit "Default" variant (base price/stock).
  options?: { name: string; values: string[] }[];
  variants?: VariantInput[];
};

const comboKey = (o1: string | null, o2: string | null, o3: string | null) => [o1, o2, o3].filter(Boolean).join("");
const comboTitle = (o1: string | null, o2: string | null, o3: string | null) => [o1, o2, o3].filter(Boolean).join(" / ") || "Default";
const usesVariants = (i: ProductInput) => !!(i.variants && i.variants.length && i.options && i.options.length);

// productFields moved to @/lib/product-fields — a "use server" module may only export async
// functions, and the mapper must stay import-testable (same split as platform-rank.ts).
// The rows to persist: either the real variant matrix, or a single implicit "Default".
const variantRowsOf = (input: ProductInput): VariantInput[] =>
  usesVariants(input)
    ? input.variants!
    : [{ option1: null, option2: null, option3: null, price: input.price, stock: input.stock, loadedStock: input.loadedStock ?? null, sku: input.sku ?? null, barcode: input.barcode ?? null }];

/** Thrown when an order (or another tab) changed stock while the editor was open — the transaction
 *  rolls back and the merchant is told to reload, instead of their stale number silently winning. */
const STOCK_CHANGED = "Stok berubah sejak halaman ini dibuka (ada pesanan atau perubahan lain). Muat ulang halaman, lalu simpan lagi.";


// The auto-suggested google_category_id is an FK into product_taxonomy — GLOBAL reference data that
// the deploy chain seeds. On an environment where that seed has not run (measured on the shared dev
// DB: table empty, every product NULL), writing the suggestion turns "Simpan" into a 23503 for the
// MERCHANT — a save that used to succeed. An auto-fill must degrade, never block: if the id is not
// in the reference table, both fields fall back to the input's own values (usually null). An
// EXPLICIT merchant pick comes from searchTaxonomy over real rows, so it is left untouched — if
// that ever dangles, failing loudly is correct.
async function taxonomySafe<T extends { googleCategoryId: number | null; googleCategoryPath: string | null }>(
  db: Parameters<Parameters<typeof withTenant>[1]>[0],
  fields: T,
  input: ProductInput,
): Promise<T> {
  const auto = fields.googleCategoryId != null && (input.googleCategoryId == null || input.googleCategoryAuto === true);
  if (!auto) return fields;
  const [row] = await db
    .select({ id: schema.productTaxonomy.id })
    .from(schema.productTaxonomy)
    .where(eq(schema.productTaxonomy.id, fields.googleCategoryId!))
    .limit(1);
  if (row) return fields;
  return input.googleCategoryAuto
    ? { ...fields, googleCategoryId: null, googleCategoryPath: null }
    : { ...fields, googleCategoryId: input.googleCategoryId ?? null, googleCategoryPath: input.googleCategoryPath || null };
}

// Whole, non-negative numbers only — see `lib/product-numbers.ts`. Thrown, not returned: the editor
// can no longer produce these, so reaching this line means a caller that bypassed it.
function assertProductNumbers(input: ProductInput): void {
  const bad = productNumberProblem(input);
  if (bad) throw new Error(`invalid product number: ${bad}`);
}

// The 70/180 listing limits (lib/product-text.ts). Thrown with a digest like STOCK_CHANGED, so the
// editor's `refusalOr` shows the sentence in production instead of "Gagal menyimpan produk".
function assertProductText(input: ProductInput, stored?: { title: string | null; shortDescription: string | null }): void {
  const bad = productTextProblem(input, stored);
  if (bad) throw Object.assign(new Error(bad), { digest: gateDigest(bad) });
}

export async function createProduct(input: ProductInput): Promise<{ id: string; number: number }> {
  const { storeId: sid } = await requireCapability("products:write");
  assertProductNumbers(input);
  assertProductText(input);
  const created = await withTenant(sid, async (db) => {
    const row = await insertProduct(db, sid, input);
    await syncAutoCollections(db, sid);
    return row;
  });
  revalidatePath("/produk");
  return created;
}

// Postgres 23505, whether the driver error arrives bare or wrapped as a Drizzle `cause`.
const isUniqueViolation = (e: unknown): boolean => {
  const code = (x: unknown) => (x && typeof x === "object" && "code" in x ? (x as { code?: unknown }).code : undefined);
  return code(e) === "23505" || code((e as { cause?: unknown } | null)?.cause) === "23505";
};

// The ONE place a product row, its variants and their inventory are written for a NEW product. Not
// exported: every export of a "use server" module is a callable action, and this one takes a transaction.
// `createProduct` and `importProducts` both validate first and call it inside `withTenant`.
async function insertProduct(db: Parameters<Parameters<typeof withTenant>[1]>[0], sid: string, input: ProductInput): Promise<{ id: string; number: number }> {
  {
    // The product's permanent catalog number (ADR 0013) — allocated here, never derived from anything
    // the merchant can later edit.
    const number = await allocateProductNumber(db, sid);
    const rows = variantRowsOf(input);
    const [p] = await db
      .insert(schema.products)
      .values({ storeId: sid, hasVariants: usesVariants(input), number, variantSeqNext: rows.length + 1, ...(await taxonomySafe(db, productFields(input), input)) })
      .returning();
    // Default location, not just any: new inventory rows must land where the merchant actually stocks.
    const locId = await defaultLocationId(db, sid);

    if (usesVariants(input)) {
      await db.insert(schema.productOptions).values(input.options!.map((o, i) => ({ productId: p.id, name: o.name, position: i })));
    }
    let pos = 0;
    for (const v of rows) {
      const [nv] = await db
        .insert(schema.productVariants)
        .values({
          // `seq` is 1-based and set from the same counter the product was created with, so a brand-new
          // product's variants are 1..N with no extra round-trip. `position` is display order only.
          seq: pos + 1,
          productId: p.id, storeId: sid, title: comboTitle(v.option1 ?? null, v.option2 ?? null, v.option3 ?? null), position: pos++,
          option1: v.option1 ?? null, option2: v.option2 ?? null, option3: v.option3 ?? null,
          priceIdr: v.price, sku: v.sku || null, barcode: v.barcode || null, compareAtIdr: input.compareAt ?? null, costIdr: input.cost ?? null, weightGrams: input.weightGrams ?? null,
        })
        .returning();
      if (locId) await db.insert(schema.inventoryLevels).values({ variantId: nv.id, locationId: locId, available: v.stock });
    }
    // NO fabricated media row. This used to insert `/products/<handle>.webp` — a filename the merchant
    // never uploaded and which only exists for the 12 seeded demo products. Every Seller-created product
    // therefore carried a 404 as its primary image, the storefront showed a broken frame, and the
    // product feed published it as `<g:image_link>` (plus four invented `-2..-5` gallery URLs), which is
    // an automatic disapproval at all three providers. `catalog.ts` already says it: never fabricate a
    // URL you have not been given. A product with no photo yet simply has none, and the feed skips it.
    return { id: p.id, number };
  }
}

/**
 * CSV import (first version): each item becomes one DRAFT product with a single default variant.
 * The browser previews with the same pure rules, but this is the boundary: every item is validated
 * again here and ONE invalid item refuses the whole batch, so a file is imported completely or not at
 * all (one `withTenant` transaction). Nothing existing is updated; a handle that is already taken in
 * this store gets a numeric suffix instead of failing on `UNIQUE (store_id, handle)`.
 */
export async function importProducts(items: ImportItem[]): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const { storeId: sid } = await requireCapability("products:write");
  if (!Array.isArray(items) || items.length === 0) return { ok: false, error: "Tidak ada produk untuk diimpor." };
  if (items.length > IMPORT_MAX_ROWS) return { ok: false, error: `Maksimal ${IMPORT_MAX_ROWS} produk per impor.` };
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const problems = item && typeof item === "object" ? importItemProblems(item) : ["Data tidak valid."];
    if (problems.length) return { ok: false, error: `Produk ke-${i + 1}: ${problems[0]}` };
  }
  let count: number;
  try {
    count = await withTenant(sid, async (db) => {
    // `products` has a store_id, so RLS already scopes this; the WHERE is still the rule.
    const existing = await db.select({ handle: schema.products.handle }).from(schema.products).where(eq(schema.products.storeId, sid));
    const taken = new Set(existing.map((r) => r.handle));
    for (const item of items) {
      await insertProduct(db, sid, {
        name: item.name.trim(),
        description: item.description,
        status: "draft",
        category: item.category.trim(),
        handle: uniqueHandle(slugify(item.name), taken),
        price: item.price,
        compareAt: item.compareAt,
        sku: item.sku.trim(),
        weightGrams: item.weightGrams,
        stock: item.stock,
      });
    }
    await syncAutoCollections(db, sid);
    return items.length;
    });
  } catch (e) {
    // `taken` is read once, so a product saved in another tab between that read and our insert can still
    // collide on UNIQUE (store_id, handle). The batch has rolled back; say so instead of crashing the page.
    if (isUniqueViolation(e)) return { ok: false, error: "Ada produk lain yang baru saja disimpan dengan alamat yang sama. Tidak ada yang diimpor, coba impor lagi." };
    throw e;
  }
  revalidatePath("/produk");
  return { ok: true, count };
}

export async function updateProduct(id: string, input: ProductInput): Promise<void> {
  const { storeId: sid } = await requireCapability("products:write");
  assertProductNumbers(input);
  const number = await withTenant(sid, async (db) => {
    // Verify the product belongs to THIS store BEFORE touching its children. product_options /
    // product_variants / inventory_levels have no store_id and no RLS, so a foreign id would let this
    // action delete+rewrite another store's rows — the `products` UPDATE below silently no-ops under
    // RLS but the child writes are keyed on the raw id. Read the parent under RLS first and bail if it
    // isn't ours (the pattern duplicateProduct already uses).
    const [owned] = await db.select({ id: schema.products.id, number: schema.products.number, title: schema.products.title, shortDescription: schema.products.shortDescription }).from(schema.products).where(eq(schema.products.id, id)).limit(1);
    if (!owned) return null;
    assertProductText(input, owned);
    await db.update(schema.products).set({ ...(await taxonomySafe(db, productFields(input), input)), hasVariants: usesVariants(input), updatedAt: new Date() }).where(eq(schema.products.id, id));
    // Default location, not just any: new inventory rows must land where the merchant actually stocks.
    const locId = await defaultLocationId(db, sid);

    // rebuild option definitions (no FK dependents)
    await db.delete(schema.productOptions).where(eq(schema.productOptions.productId, id));
    if (usesVariants(input)) {
      await db.insert(schema.productOptions).values(input.options!.map((o, i) => ({ productId: id, name: o.name, position: i })));
    }

    // reconcile variants by option-combo key (so historical order_line_items keep their variant)
    const existing = await db
      .select({ id: schema.productVariants.id, o1: schema.productVariants.option1, o2: schema.productVariants.option2, o3: schema.productVariants.option3 })
      .from(schema.productVariants)
      .where(eq(schema.productVariants.productId, id));
    const existingByKey = new Map(existing.map((v) => [comboKey(v.o1, v.o2, v.o3), v]));

    const isReferenced = async (vid: string) => {
      const [r] = await db.select({ id: schema.orderLineItems.id }).from(schema.orderLineItems).where(eq(schema.orderLineItems.variantId, vid)).limit(1);
      return !!r;
    };
    // ⚠️ STOCK IS NOT A FORM FIELD LIKE THE OTHERS (UI-REVIEW-1116 O-04). Orders decrement it while
    // the editor is open, so writing the editor's number absolutely UN-COUNTED every sale in between
    // and opened the door to overselling. Now:
    //   · unchanged by the merchant (`stock === loadedStock`) → not written at all, so live orders stand;
    //   · changed → compare-and-set: the UPDATE matches only if the row still holds `loadedStock`; if an
    //     order got there first, nothing matches and the whole save rolls back with a clear sentence.
    //   · no `loadedStock` (older client, or a row the editor never loaded) → the old absolute write,
    //     so nothing that worked before breaks.
    const setInventory = async (variantId: string, available: number, loaded: number | null | undefined) => {
      const invId = await defaultInventoryLevelId(db, variantId, sid);
      if (!invId) {
        if (locId) await db.insert(schema.inventoryLevels).values({ variantId, locationId: locId, available });
        return;
      }
      if (loaded == null) {
        await db.update(schema.inventoryLevels).set({ available }).where(eq(schema.inventoryLevels.id, invId));
        return;
      }
      if (available === loaded) return;
      const hit = await db
        .update(schema.inventoryLevels)
        .set({ available })
        .where(and(eq(schema.inventoryLevels.id, invId), eq(schema.inventoryLevels.available, loaded)))
        .returning({ id: schema.inventoryLevels.id });
      // A thrown Server Action error loses its message in production; the digest carries it
      // (lib/gate-error.ts, O-01), so the editor's `refusalOr` shows this sentence, not "Gagal …".
      if (!hit.length) throw Object.assign(new Error(STOCK_CHANGED), { digest: gateDigest(STOCK_CHANGED) });
    };

    const keptKeys = new Set<string>();
    let pos = 0;
    for (const v of variantRowsOf(input)) {
      const o1 = v.option1 ?? null, o2 = v.option2 ?? null, o3 = v.option3 ?? null;
      const key = comboKey(o1, o2, o3);
      keptKeys.add(key);
      const fields = { title: comboTitle(o1, o2, o3), position: pos++, option1: o1, option2: o2, option3: o3, priceIdr: v.price, sku: v.sku || null, barcode: v.barcode || null, compareAtIdr: input.compareAt ?? null, costIdr: input.cost ?? null, weightGrams: input.weightGrams ?? null };
      const match = existingByKey.get(key);
      if (match) {
        await db.update(schema.productVariants).set(fields).where(eq(schema.productVariants.id, match.id));
        await setInventory(match.id, v.stock, v.loadedStock);
      } else {
        // A NEW option combo: take the next never-used seq from the product's high-water mark. The
        // matched branch above deliberately leaves `seq` alone — that is what keeps a live catalog item
        // pointing at the same SKU across an edit.
        // THROW, not return: by this point options have been deleted and rewritten and some variants
        // updated, so returning from the withTenant callback would COMMIT a half-rewritten product and
        // show a success toast. Unreachable today (ownership was proven above, same txn) — but the
        // failure mode of a guard must be "roll back", never "carry on".
        const seq = await allocateVariantSeq(db, id);
        if (seq === null) throw new Error(`allocateVariantSeq: product ${id} not in this store`);
        const [nv] = await db.insert(schema.productVariants).values({ productId: id, storeId: sid, seq, ...fields }).returning();
        await setInventory(nv.id, v.stock, null);
      }
    }
    // drop variants no longer present — but keep any referenced by order history
    for (const ev of existing) {
      if (keptKeys.has(comboKey(ev.o1, ev.o2, ev.o3))) continue;
      if (await isReferenced(ev.id)) {
        // ⚠️ It is kept, so it MUST be moved out of the kept variants' numbering. The loop above just
        // reassigned `position` 0..n-1 to the surviving rows; a retained orphan still sitting at its old
        // position collides — and two rows at position 0 make `catalog.ts`'s INNER JOIN
        // (`position = 0`) fan the product out into TWO rows, so every `<item>` and every `<g:id>` in
        // both feeds is emitted twice. Google rejects duplicate ids outright.
        // Not an exotic path: reconciliation is by option-value key, so RENAMING an option ("L" →
        // "Large") is a remove-plus-add, and 93 variants in the demo store are already order-referenced.
        await db.update(schema.productVariants).set({ position: pos++ }).where(eq(schema.productVariants.id, ev.id));
        continue;
      }
      await db.delete(schema.inventoryLevels).where(eq(schema.inventoryLevels.variantId, ev.id));
      await db.delete(schema.productVariants).where(eq(schema.productVariants.id, ev.id));
    }
    await syncAutoCollections(db, sid);
    return owned.number;
  });
  revalidatePath("/produk");
  // The product URL is the NUMBER now (ADR 0013) — revalidating the UUID path would silently match no
  // rendered route: a no-op that looks like it works.
  if (number) revalidatePath(`/produk/${number}`);
}

// Products may be referenced by historical order line-items, so "delete" = archive
// (soft delete). Archived products drop out of both the admin list and the storefront.
export async function deleteProduct(id: string): Promise<void> {
  const { storeId: sid } = await requireCapability("products:delete");
  await withTenant(sid, async (db) => {
    await db.update(schema.products).set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() }).where(eq(schema.products.id, id));
    await syncAutoCollections(db, sid);
  });
  revalidatePath("/produk");
}

// Shallow copy of a row minus the given keys (id/fks) — so a clone carries new columns automatically
// without naming every discarded field (which the lint would flag as unused).
function omit<T extends object>(row: T, keys: string[]): Record<string, unknown> {
  const out = { ...row } as Record<string, unknown>;
  for (const k of keys) delete out[k];
  return out;
}

// Full clone: product + options + variants + inventory + media. The copy is a DRAFT with a unique
// handle so it never collides with the original or shadows it on the storefront. Spread-copy each row
// (minus its id/createdAt) so new columns are carried automatically. Returns the new product id.
export async function duplicateProduct(id: string): Promise<{ ok: boolean; id?: string; number?: number; error?: string }> {
  const { storeId: sid } = await requireCapability("products:write");
  const created = await withTenant(sid, async (db) => {
    const [orig] = await db.select().from(schema.products).where(eq(schema.products.id, id)).limit(1);
    if (!orig) return null;

    // Unique handle: "<handle>-salinan", then -2/-3… if taken (handle is UNIQUE per store).
    let handle = `${orig.handle}-salinan`;
    for (let n = 2; ; n++) {
      const [clash] = await db.select({ id: schema.products.id }).from(schema.products)
        .where(and(eq(schema.products.storeId, sid), eq(schema.products.handle, handle))).limit(1);
      if (!clash) break;
      handle = `${orig.handle}-salinan-${n}`;
    }

    // ⚠️ `number` MUST be omitted. This spread deliberately carries every new column automatically —
    // which is exactly why it would carry the original's catalog number and hit
    // `products_storeId_number_unique` on every single "Salin produk". A copy is a different product;
    // it gets its own number. (The variants' `seq` values below are correctly copied: the copy's
    // variant set is identical, and `variantSeqNext` rides along as the right high-water mark.)
    const number = await allocateProductNumber(db, sid);
    const [copy] = await db.insert(schema.products)
      .values({ ...omit(orig, ["id", "createdAt", "number"]), number, storeId: sid, title: copyTitle(orig.title), shortDescription: orig.shortDescription == null ? null : fitText(orig.shortDescription, PRODUCT_SHORT_DESC_MAX) || null, handle, status: "draft", archivedAt: null } as typeof schema.products.$inferInsert)
      .returning({ id: schema.products.id });

    const options = await db.select().from(schema.productOptions).where(eq(schema.productOptions.productId, id));
    if (options.length) {
      await db.insert(schema.productOptions).values(options.map((o) => ({ ...omit(o, ["id"]), productId: copy.id } as typeof schema.productOptions.$inferInsert)));
    }

    const variants = await db.select().from(schema.productVariants).where(eq(schema.productVariants.productId, id));
    for (const v of variants) {
      const [nv] = await db.insert(schema.productVariants)
        .values({ ...omit(v, ["id"]), productId: copy.id, storeId: sid } as typeof schema.productVariants.$inferInsert).returning({ id: schema.productVariants.id });
      const levels = await db.select().from(schema.inventoryLevels).where(eq(schema.inventoryLevels.variantId, v.id));
      if (levels.length) {
        await db.insert(schema.inventoryLevels).values(levels.map((l) => ({ ...omit(l, ["id", "variantId"]), variantId: nv.id } as typeof schema.inventoryLevels.$inferInsert)));
      }
    }

    const media = await db.select().from(schema.productMedia).where(eq(schema.productMedia.productId, id));
    if (media.length) {
      await db.insert(schema.productMedia).values(media.map((m) => ({ ...omit(m, ["id", "productId"]), productId: copy.id } as typeof schema.productMedia.$inferInsert)));
    }
    await syncAutoCollections(db, sid);
    return { id: copy.id, number };
  });
  if (!created) return { ok: false, error: "Produk tidak ditemukan." };
  revalidatePath("/produk");
  return { ok: true, id: created.id, number: created.number };
}

// ── Bulk actions (the Produk selection bar) ──────────────────────────────────
// Same store-scoped writes as the single-product ones, just over a set. `inArray` on the store's own
// tenant connection so RLS still clamps to it — a forged id from another store can't be swept in.
export async function bulkSetProductStatus(ids: string[], status: "active" | "draft"): Promise<{ ok: boolean; count: number }> {
  const { storeId: sid } = await requireCapability("products:write");
  if (!ids.length) return { ok: true, count: 0 };
  // COUNT WHAT THE UPDATE MATCHED, not what the client asked for. The comment above says RLS clamps
  // a forged id from another store — it does, silently, to zero rows, and `ids.length` reported it as
  // swept anyway. A product another session already archived counts twice for the same reason.
  // `.returning()` is the only honest source; same rule as `markLabelsPrinted`.
  const rows = await withTenant(sid, async (db) => {
    const updated = await db
      .update(schema.products)
      .set({ status, updatedAt: new Date() })
      .where(inArray(schema.products.id, ids))
      .returning({ id: schema.products.id });
    // Active and draft are both members, so this matters only when an id was archived: it is a
    // product again and has to be put back into the categories it matches.
    await syncAutoCollections(db, sid);
    return updated;
  });
  revalidatePath("/produk");
  return { ok: true, count: rows.length };
}

export async function bulkDeleteProducts(ids: string[]): Promise<{ ok: boolean; count: number }> {
  const { storeId: sid } = await requireCapability("products:delete");
  if (!ids.length) return { ok: true, count: 0 };
  // Delete = archive (products are referenced by order_line_items), same as the single delete.
  const rows = await withTenant(sid, async (db) => {
    const archived = await db
      .update(schema.products)
      .set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() })
      .where(inArray(schema.products.id, ids))
      .returning({ id: schema.products.id });
    await syncAutoCollections(db, sid);
    return archived;
  });
  revalidatePath("/produk");
  return { ok: true, count: rows.length };
}
