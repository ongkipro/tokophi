import { schema } from "@tokophi/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { withCurrentTenant } from "@/lib/tenant";

/** One row of the "Buat pesanan" product list: an ACTIVE product's variant, with what is on hand. */
export type SellableVariant = {
  /** `handle` + `variant` is how the order handler identifies a line, same as the storefront cart. */
  handle: string;
  product: string;
  variant: string;
  /** List price. A running flash sale may make the handler's price lower: the server total decides. */
  price: number;
  stock: number;
};

// lazy: loads every active variant once and the screen filters in memory. Past a few thousand
// variants, replace with a server-side search action.
export async function getSellableVariants(): Promise<SellableVariant[]> {
  return withCurrentTenant(async (db, storeId) => {
    const rows = await db
      .select({
        handle: schema.products.handle,
        product: schema.products.title,
        variant: schema.productVariants.title,
        price: schema.productVariants.priceIdr,
        stock: sql<number>`coalesce(sum(${schema.inventoryLevels.available}), 0)::int`,
      })
      .from(schema.productVariants)
      .innerJoin(schema.products, eq(schema.products.id, schema.productVariants.productId))
      .leftJoin(schema.inventoryLevels, eq(schema.inventoryLevels.variantId, schema.productVariants.id))
      .where(and(eq(schema.products.storeId, storeId), eq(schema.products.status, "active")))
      .groupBy(schema.products.id, schema.productVariants.id)
      .orderBy(asc(schema.products.title), asc(schema.productVariants.position));
    return rows.map((r) => ({ ...r, price: Number(r.price), stock: Number(r.stock) }));
  });
}
