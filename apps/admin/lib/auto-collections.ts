import "server-only";
import { schema } from "@tokophi/db";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { withTenant } from "@/lib/tenant";
import { matchesRules, usableRules, type RuleFacts } from "@/lib/collection-rules";

type Tx = Parameters<Parameters<typeof withTenant>[1]>[0];

/**
 * Kategori otomatis: rewrite `collection_products` for this store's `otomatis` categories from their
 * conditions. Membership stays MATERIALISED, so the storefront and every other reader keep reading
 * `collection_products` and need no change.
 *
 * Call it INSIDE the `withTenant` transaction of any write that can change the answer: a category
 * save, and a product create / import / edit / archive.
 *
 * A category with no usable condition is left exactly as it is. Stores have `otomatis` categories
 * that predate this evaluator and hold hand-picked members with zero conditions; emptying them
 * would empty a live storefront page.
 *
 * `collection_products` and `collection_conditions` have no store_id and no RLS (child-table rule):
 * every collection id and product id written here was read from `collections` / `products`, which
 * ARE under RLS, inside this same transaction.
 *
 * lazy: reads the store's whole catalogue on every call. Fine for thousands of products; past that,
 * evaluate only the product that changed.
 */
export async function syncAutoCollections(db: Tx, storeId: string, onlyCollectionId?: string): Promise<void> {
  const collections = await db
    .select({ id: schema.collections.id, match: schema.collections.match })
    .from(schema.collections)
    .where(and(
      eq(schema.collections.storeId, storeId),
      eq(schema.collections.type, "otomatis"),
      onlyCollectionId ? eq(schema.collections.id, onlyCollectionId) : undefined,
    ));
  if (!collections.length) return;

  // One evaluation per store at a time. Two product saves racing here each read the members, delete
  // and re-insert: the second would insert rows the first just committed and fail on the primary key,
  // rolling back the seller's save. READ COMMITTED means every read below sees what the holder wrote.
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`auto-collections:${storeId}`})::bigint)`);

  const condRows = await db
    .select({ collectionId: schema.collectionConditions.collectionId, field: schema.collectionConditions.field, operator: schema.collectionConditions.operator, value: schema.collectionConditions.value })
    .from(schema.collectionConditions)
    .where(inArray(schema.collectionConditions.collectionId, collections.map((c) => c.id)));
  const ruled = collections
    .map((c) => ({ ...c, rules: usableRules(condRows.filter((r) => r.collectionId === c.id)) }))
    .filter((c) => c.rules.length > 0);
  if (!ruled.length) return;

  // Archived products are deleted as far as a seller is concerned; drafts stay members (the storefront
  // already hides them), so publishing a draft needs no second evaluation.
  const products = await db
    .select({
      id: schema.products.id, title: schema.products.title, type: schema.products.productType, category: schema.products.category,
      // The LOWEST variant price: the same number `getProducts` shows on the Produk list and hands
      // to the editor's preview. Change one and change the other.
      price: sql<number>`coalesce(min(${schema.productVariants.priceIdr}), 0)`.mapWith(Number),
    })
    .from(schema.products)
    .leftJoin(schema.productVariants, and(eq(schema.productVariants.productId, schema.products.id), eq(schema.productVariants.storeId, storeId)))
    .where(and(eq(schema.products.storeId, storeId), ne(schema.products.status, "archived")))
    .groupBy(schema.products.id)
    .orderBy(asc(schema.products.number));
  const facts = new Map<string, RuleFacts>(
    products.map((p) => [p.id, { title: p.title, type: p.type ?? "", category: p.category ?? "", price: p.price }]),
  );

  for (const c of ruled) {
    const wanted = new Set([...facts].filter(([, f]) => matchesRules(f, c.rules, c.match)).map(([id]) => id));
    const current = await db
      .select({ productId: schema.collectionProducts.productId })
      .from(schema.collectionProducts)
      .where(eq(schema.collectionProducts.collectionId, c.id))
      .orderBy(asc(schema.collectionProducts.position));
    // Members that still match keep their place; new matches follow in catalogue order.
    const kept = current.map((r) => r.productId).filter((id) => wanted.has(id));
    const next = [...kept, ...[...wanted].filter((id) => !kept.includes(id))];
    const same = next.length === current.length && next.every((id, i) => id === current[i].productId);
    if (same) continue;
    await db.delete(schema.collectionProducts).where(eq(schema.collectionProducts.collectionId, c.id));
    if (next.length) {
      await db.insert(schema.collectionProducts).values(next.map((productId, position) => ({ collectionId: c.id, productId, position })));
    }
  }
}
