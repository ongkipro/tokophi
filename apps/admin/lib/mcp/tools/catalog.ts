import "server-only";
import { z } from "zod";
import { LOW_STOCK } from "@/lib/low-stock";
import { productDetailRows, productIdByNumberRows, productListRows } from "@/lib/data/products";
import type { McpTool } from "../tool";

/**
 * Phase-1 catalogue tools (plan §5.1). Explicit projections; the product's own copy is the SELLER's text, not a
 * stranger's, so it is not wrapped as untrusted. Cost (HPP) is left out: it is margin data, and `catalog:read` is
 * granted for the catalogue, not for the books.
 */
const LIST_MAX = 25;

const listInput = z
  .object({
    status: z.enum(["active", "draft"]).optional(),
    // max BEFORE trim: zod runs checks in order, so trim-then-max would accept 100 000 spaces + a word.
    q: z.string().max(100).trim().optional().describe("Matches the product name, case-insensitive"),
    stock_filter: z.enum(["menipis", "habis"]).optional(),
    page: z.number().int().min(1).max(1000).optional(),
    limit: z.number().int().min(1).max(LIST_MAX).optional().describe(`Rows per page, max ${LIST_MAX}`),
  })
  .strict();
const getInput = z.object({ number: z.number().int().min(1).max(2_147_483_647) }).strict();

export const listProducts: McpTool = {
  name: "tokophi_list_products",
  title: "Daftar produk",
  description:
    "List this store's products (archived ones excluded), newest first: number, name, status, from-price, " +
    `total stock, units sold. stock_filter "menipis" = 1..${LOW_STOCK - 1} units left, "habis" = 0 (the Seller ` +
    "dashboard's rule). Use tokophi_get_product with the number for variants.",
  capability: "catalog:read",
  inputSchema: listInput,
  async run(args, tx, principal) {
    const a = args as z.infer<typeof listInput>;
    // lazy: filters run in memory over the store's whole list (the Produk screen does the same). Past a few
    // thousand products per store, push status/q/stock into productListRows' SQL with LIMIT/OFFSET.
    const all = await productListRows(tx, principal.storeId);
    const q = a.q?.toLocaleLowerCase("id-ID");
    const rows = all.filter(
      (p) =>
        (!a.status || p.status === a.status) &&
        (!q || p.name.toLocaleLowerCase("id-ID").includes(q)) &&
        (a.stock_filter !== "menipis" || (p.stock > 0 && p.stock < LOW_STOCK)) &&
        (a.stock_filter !== "habis" || p.stock <= 0),
    );
    const limit = a.limit ?? 10;
    const page = a.page ?? 1;
    return {
      total: rows.length,
      page,
      page_count: Math.max(1, Math.ceil(rows.length / limit)),
      products: rows.slice((page - 1) * limit, page * limit).map((p) => ({
        number: p.number ?? null,
        name: p.name,
        status: p.status,
        category: p.category || null,
        price_from_idr: p.price,
        stock: p.stock,
        units_sold: p.unitsSold,
        weight_missing: p.weightMissing === true,
      })),
    };
  },
};

export const getProduct: McpTool = {
  name: "tokophi_get_product",
  title: "Detail produk",
  description:
    "One product by its catalog number (from tokophi_list_products): description, status, price, compare-at " +
    "price, and every variant with its SKU, price and stock.",
  capability: "catalog:read",
  inputSchema: getInput,
  async run(args, tx, principal) {
    const { number } = args as z.infer<typeof getInput>;
    const id = await productIdByNumberRows(tx, principal.storeId, number);
    const p = id ? await productDetailRows(tx, principal.storeId, id) : null;
    if (!p) return { found: false, number };
    return {
      found: true,
      number: p.number ?? number,
      name: p.name,
      status: p.status,
      category: p.category || null,
      product_type: p.productType || null,
      vendor: p.vendor || null,
      short_description: p.shortDescription || null,
      description: p.description || null,
      price_from_idr: p.price,
      compare_at_idr: p.compareAt ?? null,
      stock: p.stock,
      units_sold: p.unitsSold,
      weight_grams: p.weightGrams ?? null,
      options: (p.options ?? []).map((o) => ({ name: o.name, values: o.values })),
      variants: (p.variants ?? []).map((v) => ({
        sku: v.sku || null,
        option1: v.option1 ?? null,
        option2: v.option2 ?? null,
        option3: v.option3 ?? null,
        price_idr: v.price,
        stock: v.stock,
      })),
    };
  },
};

export const CATALOG_TOOLS: readonly McpTool[] = [listProducts, getProduct];
