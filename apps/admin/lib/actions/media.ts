"use server";
import { db, schema } from "@tokophi/db";
import { and, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import { likeContains } from "@tokophi/lib/like";
import { revalidatePath } from "next/cache";
import { requireCapability } from "@/lib/rbac";
import { withCurrentTenant, withTenant } from "@/lib/tenant";
import { saveImage, checkFile, deleteImageFile } from "@/lib/image-store";

// ---- product images (product_media + registered in the media library) ----
export async function uploadProductImage(productId: string, formData: FormData): Promise<void> {
  const { storeId: sid } = await requireCapability("media:write");
  const file = formData.get("file");
  checkFile(file);
  // The product URL is the catalog NUMBER (ADR 0013); revalidating the uuid path would match no
  // rendered route — a no-op that reads like it works.
  let productNumber: number | null = null;

  await withTenant(sid, async (db) => {
    // product_media has no store_id and no RLS, so the parent read is the ONLY tenant boundary here —
    // a foreign productId would otherwise attach an image to another store's product. Guard before
    // saveImage too, so a rejected upload never leaves an orphan file on disk.
    const [owned] = await db.select({ id: schema.products.id, number: schema.products.number }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
    if (!owned) return;
    productNumber = owned.number;
    const saved = await saveImage(Buffer.from(await file.arrayBuffer()), file.type, `${productId}-${Date.now()}`);
    const [{ max }] = await db
      .select({ max: sql<number>`coalesce(max(${schema.productMedia.position}), -1)`.mapWith(Number) })
      .from(schema.productMedia)
      .where(eq(schema.productMedia.productId, productId));
    await db.insert(schema.productMedia).values({ productId, url: saved.url, position: max + 1 });
    await db.insert(schema.media).values({ storeId: sid, url: saved.url, filename: file.name, mime: saved.mime, sizeBytes: saved.size, width: saved.width, height: saved.height });
  });

  revalidatePath("/produk");
  if (productNumber) revalidatePath(`/produk/${productNumber}`);
  revalidatePath("/files");
}

export async function deleteProductImage(mediaId: string, productId: string): Promise<void> {
  const { storeId: sid } = await requireCapability("media:write");
  // The product URL is the catalog NUMBER (ADR 0013), taken from the parent read below.
  let productNumber: number | null = null;
  await withTenant(sid, async (db) => {
    // product_media is un-RLS'd, so matching (mediaId, productId) proves nothing about the tenant —
    // confirm the parent product is ours under RLS first, else any store's image is deletable.
    const [owned] = await db.select({ id: schema.products.id, number: schema.products.number }).from(schema.products).where(eq(schema.products.id, productId)).limit(1);
    if (!owned) return null;
    productNumber = owned.number;
    const [row] = await db.select({ url: schema.productMedia.url }).from(schema.productMedia).where(and(eq(schema.productMedia.id, mediaId), eq(schema.productMedia.productId, productId))).limit(1);
    if (!row) return null;
    await db.delete(schema.productMedia).where(eq(schema.productMedia.id, mediaId));
    // ⚠️ REINDEX, or deleting the FIRST photo takes the product off the shop and out of both ad feeds
    // — permanently. Everything that asks for a product's picture keys on `position = 0`
    // (storefront/src/data/catalog.ts, admin/lib/data/products.ts, admin/lib/data/feed.ts), and
    // `uploadProductImage` assigns `max + 1`. So photos at 0,1,2 minus the first left 1,2 with nothing
    // at 0: no thumbnail in the grid, no `image_link` in the feed, and every later upload landing at 3,
    // 4, 5 — position 0 unreachable for the life of the product. The merchant sees a product editor
    // full of photos and a Katalog Iklan card that says "1 tanpa foto".
    await db.execute(sql`
      update product_media m
         set position = t.rn
        from (select id, (row_number() over (order by position, id) - 1) as rn
                from product_media where product_id = ${productId}) t
       where m.id = t.id and m.position <> t.rn`);
    return row.url;
  });
  // (leave the file + library entry — a file can be reused across products; managed from Files)
  revalidatePath("/produk");
  if (productNumber) revalidatePath(`/produk/${productNumber}`);
}

// ---- media library (Files) ----
export type MediaItem = { id: string; url: string; filename: string; mime: string; sizeBytes: number; width: number | null; height: number | null; createdAt: Date };
// Reads run under RLS like every other tenant read (page-map AD-2): `withCurrentTenant` drops to
// `tokophi_app` with the session's store in the GUC. The `storeId` WHERE stays — RLS is the net, the
// WHERE is the rule. No session ⇒ the nil store id ⇒ zero rows, which is the old `[]` answer.
export async function getMedia(): Promise<MediaItem[]> {
  return withCurrentTenant(async (db, storeId) =>
    db.select().from(schema.media).where(eq(schema.media.storeId, storeId)).orderBy(desc(schema.media.createdAt)),
  );
}

// Paged read for the Store Builder image picker (owner request 2026-08-24): the picker used to pull
// the WHOLE library at open — fine on the demo, one long stall on a store with hundreds of uploads.
// A NEW action rather than a new getMedia() signature: Files and both editors legitimately want the
// full list and keep the old call unchanged. Search runs server-side so it sees rows the current
// page has not loaded — through likeContains, because `%`/`_` are wildcards and this is a typed box
// (the same rule every merchant search field follows).
export async function getMediaPage(opts: { offset: number; limit: number; q?: string }): Promise<{
  items: MediaItem[];
  total: number;
}> {
  const limit = Math.min(Math.max(1, opts.limit), 60);
  const offset = Math.max(0, opts.offset);
  const q = opts.q?.trim();
  return withCurrentTenant(async (db, storeId) => {
    const where = q
      ? and(eq(schema.media.storeId, storeId), ilike(schema.media.filename, likeContains(q)))
      : eq(schema.media.storeId, storeId);
    const [items, [{ n }]] = await Promise.all([
      db.select().from(schema.media).where(where).orderBy(desc(schema.media.createdAt)).limit(limit).offset(offset),
      db.select({ n: count() }).from(schema.media).where(where),
    ]);
    return { items, total: Number(n) };
  });
}

export async function uploadMedia(formData: FormData): Promise<{ ok: boolean; url?: string; error?: string }> {
  const { storeId: sid } = await requireCapability("media:write");
  const file = formData.get("file");
  try { checkFile(file); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "invalid" }; }
  const f = file as File;
  const saved = await saveImage(Buffer.from(await f.arrayBuffer()), f.type, `${sid.slice(0, 8)}-${Date.now()}`);
  await db.insert(schema.media).values({ storeId: sid, url: saved.url, filename: f.name, mime: saved.mime, sizeBytes: saved.size, width: saved.width, height: saved.height });
  revalidatePath("/files");
  // `url` lets the Store Builder image picker auto-select a freshly uploaded image; Files ignores it.
  return { ok: true, url: saved.url };
}

// ⚠️ THE `{ ok: false }` HERE IS LOAD-BEARING AND USED TO BE DROPPED ON THE FLOOR. `uploadMedia`
// six lines above has always been read by the same caller; this one was not, so a double-click, a
// second tab, or a file another session already deleted produced "File dihapus." over a delete that
// matched nothing. It carries an `error` string now, because a `false` with nothing to say forces
// the caller to invent the sentence.
//
// O-08: before removing the media row or deleting from disk, check whether this store still
// references the URL in any product, collection, blog article, store logo/favicon, or Store Builder
// page template. Deleting an in-use file used to silently 404 live storefront images.
export async function deleteMedia(id: string): Promise<{ ok: boolean; error?: string }> {
  const { storeId: sid } = await requireCapability("media:write");
  const outcome = await withTenant(sid, async (tx): Promise<{ ok: true; url: string } | { ok: false; error: string }> => {
    const [row] = await tx
      .select({ url: schema.media.url })
      .from(schema.media)
      .where(and(eq(schema.media.id, id), eq(schema.media.storeId, sid)))
      .limit(1);
    if (!row) return { ok: false, error: "File tidak ditemukan — mungkin sudah dihapus." };

    const places: string[] = [];
    const [inProduct] = await tx
      .select({ id: schema.productMedia.id })
      .from(schema.productMedia)
      .innerJoin(schema.products, eq(schema.products.id, schema.productMedia.productId))
      .where(and(eq(schema.products.storeId, sid), eq(schema.productMedia.url, row.url)))
      .limit(1);
    if (inProduct) places.push("produk");

    const [inCollection] = await tx
      .select({ id: schema.collections.id })
      .from(schema.collections)
      .where(and(eq(schema.collections.storeId, sid), eq(schema.collections.imageUrl, row.url)))
      .limit(1);
    if (inCollection) places.push("koleksi");

    const [inArticle] = await tx
      .select({ id: schema.articles.id })
      .from(schema.articles)
      .where(and(eq(schema.articles.storeId, sid), eq(schema.articles.imageUrl, row.url)))
      .limit(1);
    if (inArticle) places.push("artikel blog");

    const [inStore] = await tx
      .select({ id: schema.stores.id })
      .from(schema.stores)
      .where(
        and(
          eq(schema.stores.id, sid),
          or(eq(schema.stores.logoUrl, row.url), eq(schema.stores.faviconUrl, row.url)),
        ),
      )
      .limit(1);
    if (inStore) places.push("logo/ikon toko");

    const [inTemplate] = await tx
      .select({ id: schema.pageTemplates.id })
      .from(schema.pageTemplates)
      .where(
        and(
          eq(schema.pageTemplates.storeId, sid),
          ilike(sql`${schema.pageTemplates.sections}::text`, likeContains(row.url)),
        ),
      )
      .limit(1);
    if (inTemplate) places.push("tema toko");

    if (places.length > 0) {
      return {
        ok: false,
        error: `File masih dipakai di ${places.join(", ")} — lepaskan dulu sebelum menghapus.`,
      };
    }

    await tx.delete(schema.media).where(and(eq(schema.media.id, id), eq(schema.media.storeId, sid)));
    return { ok: true, url: row.url };
  });

  if (!outcome.ok) return outcome;
  await deleteImageFile(outcome.url);
  revalidatePath("/files");
  return { ok: true };
}
