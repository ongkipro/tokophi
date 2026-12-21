import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import type { McpPrincipal } from "./principal-rule";

/**
 * MCP-5b catalogue + customer tools against real Postgres, through the real `mcpGate`:
 *   · only the TOKEN's store — store B holds a product with the SAME catalog number and a customer of its own;
 *   · a customer's name arrives as `untrusted` (bidi stripped); phone and email masked; no address, notes, tags;
 *   · products carry no cost (HPP).
 */
const h = vi.hoisted(() => ({ db: null as unknown as PostgresJsDatabase }));
vi.mock("@tokophi/db", async () => ({
  get db() {
    return h.db;
  },
  schema: await import("@tokophi/db/schema"),
}));
vi.mock("@/lib/tenant", () => ({
  withTenant: <T>(storeId: string, fn: (tx: PostgresJsDatabase) => Promise<T>) =>
    h.db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    }),
  withCurrentTenant: () => {
    throw new Error("an MCP path read the cookie tenant");
  },
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: Sql;
let catalog: typeof import("./tools/catalog");
let customers: typeof import("./tools/customers");
let gate: typeof import("./gate");
const created = { accounts: [] as string[], stores: [] as string[] };

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  h.db = drizzle(client, { casing: "snake_case" });
  catalog = await import("./tools/catalog");
  customers = await import("./tools/customers");
  gate = await import("./gate");
});
afterAll(async () => {
  if (!client) return;
  const s = created.stores;
  if (s.length) {
    await client`delete from inventory_levels where location_id in (select id from locations where store_id = any(${s}))`;
    await client`delete from product_variants where store_id = any(${s})`;
    await client`delete from products where store_id = any(${s})`;
    await client`delete from locations where store_id = any(${s})`;
    await client`delete from order_line_items where order_id in (select id from orders where store_id = any(${s}))`;
    await client`delete from orders where store_id = any(${s})`;
    await client`delete from customers where store_id = any(${s})`;
    await client`delete from stores where id = any(${s})`;
  }
  if (created.accounts.length) await client`delete from accounts where id = any(${created.accounts})`;
  await client.end();
});

async function product(storeId: string, loc: string, n: number, title: string, status: string, stock: number) {
  const [p] = await client<{ id: string }[]>`
    insert into products (store_id, title, handle, number, status, description)
    values (${storeId}, ${title}, ${"p-" + randomUUID().slice(0, 8)}, ${n}, ${status}::product_status,
            'Katun premium') returning id`;
  const [v] = await client<{ id: string }[]>`
    insert into product_variants (store_id, product_id, seq, sku, price_idr, cost_idr, option1)
    values (${storeId}, ${p.id}, 1, ${"SKU-" + n}, 99000, 41000, 'M') returning id`;
  await client`insert into inventory_levels (variant_id, location_id, available) values (${v.id}, ${loc}, ${stock})`;
}

async function world() {
  const n = randomUUID().slice(0, 8);
  const [a] = await client<{ id: string }[]>`insert into accounts (name) values ('MCP5b Acc') returning id`;
  const stores: string[] = [];
  for (const tag of ["a", "b"]) {
    const [s] = await client<{ id: string }[]>`
      insert into stores (account_id, name, slug) values (${a.id}, ${"MCP5b " + tag}, ${`mcp5b-${tag}-${n}`}) returning id`;
    stores.push(s.id);
  }
  const [sA, sB] = stores;
  created.accounts.push(a.id);
  created.stores.push(sA, sB);
  const [locA] = await client<{ id: string }[]>`insert into locations (store_id, name, is_default) values (${sA}, 'Gudang', true) returning id`;
  const [locB] = await client<{ id: string }[]>`insert into locations (store_id, name, is_default) values (${sB}, 'Gudang', true) returning id`;
  await product(sA, locA.id, 1, "Kemeja Batik Parang", "active", 5);
  await product(sA, locA.id, 2, "Rok Lilit", "draft", 0);
  await product(sB, locB.id, 1, "Produk Toko Lain", "active", 50);
  await product(sB, locB.id, 3, "Hanya di Toko Lain", "active", 50);
  const [cA] = await client<{ id: string }[]>`
    insert into customers (store_id, name, email, phone, city, notes)
    values (${sA}, ${"Budi\u202E Santoso"}, 'budi.santoso@example.test', '6281298765432', 'Surabaya', 'pelanggan rewel') returning id`;
  const [cB] = await client<{ id: string }[]>`
    insert into customers (store_id, name, email, phone) values (${sB}, 'Pelanggan Toko Lain', 'x@example.test', '6280000000000') returning id`;
  await client`insert into orders (store_id, number, customer_id, status, total_idr) values
    (${sA}, ${"C1-" + n}, ${cA.id}, 'selesai', 250000), (${sA}, ${"C2-" + n}, ${cA.id}, 'batal', 999000)`;
  // A guest order in the SAME store with the SAME phone, no customer row: never this customer's history.
  await client`insert into orders (store_id, number, status, total_idr, ship_phone, ship_recipient)
    values (${sA}, ${"G1-" + n}, 'selesai', 77000, '6281298765432', 'Budi Santoso')`;
  return { sA, sB, cA: cA.id, cB: cB.id };
}

const principal = (storeId: string, scopes: string[]): McpPrincipal => ({
  storeId,
  userId: randomUUID(),
  role: "owner",
  scopes: scopes as McpPrincipal["scopes"],
  grantId: randomUUID(),
  clientId: "c",
  expiresAt: 0,
});

async function call(tool: import("./tool").McpTool, p: McpPrincipal, args: Record<string, unknown> = {}) {
  const out = (await gate.mcpGate(p, tool.capability, (tx) => tool.run(tool.inputSchema.parse(args), tx, p))) as Record<
    string,
    unknown
  >;
  const { UNTRUSTED_NOTE } = await import("./redact");
  if (JSON.stringify(out).includes('"untrusted":')) expect(tool.description, tool.name).toContain(UNTRUSTED_NOTE);
  return out;
}

describe("list inputs are bounded before they are trimmed", () => {
  it("a 100 000-space query is refused, not trimmed into a short one", async () => {
    const big = " ".repeat(100_000) + "batik";
    const c = await import("./tools/catalog");
    const u = await import("./tools/customers");
    const o = await import("./tools/orders");
    expect(c.listProducts.inputSchema.safeParse({ q: big }).success).toBe(false);
    expect(u.listCustomers.inputSchema.safeParse({ q: big }).success).toBe(false);
    expect(o.listOrders.inputSchema.safeParse({ q: big }).success).toBe(false);
    expect(c.listProducts.inputSchema.parse({ q: "  batik  " })).toEqual({ q: "batik" });
  });
});

suite("tokophi_list_products", () => {
  it("only the token's store; stock filters follow the dashboard rule; no cost", async () => {
    const w = await world();
    const p = principal(w.sA, ["catalog:read"]);
    const all = await call(catalog.listProducts, p, { limit: 25 });
    expect((all.products as { name: string }[]).map((x) => x.name).sort()).toEqual(["Kemeja Batik Parang", "Rok Lilit"]);
    expect(JSON.stringify(all)).not.toContain("Toko Lain");
    const low = await call(catalog.listProducts, p, { stock_filter: "menipis" });
    expect((low.products as { number: number }[]).map((x) => x.number)).toEqual([1]);
    const out = await call(catalog.listProducts, p, { stock_filter: "habis", status: "draft" });
    expect(out.products).toMatchObject([{ number: 2, stock: 0, status: "draft" }]);
    expect(JSON.stringify(all)).not.toMatch(/41000|cost/i);
  });
});

suite("tokophi_get_product", () => {
  it("number 1 is the TOKEN store's product, never store B's number 1; variants without cost", async () => {
    const w = await world();
    const r = await call(catalog.getProduct, principal(w.sA, ["catalog:read"]), { number: 1 });
    expect(r).toMatchObject({
      found: true,
      name: "Kemeja Batik Parang",
      description: "Katun premium",
      variants: [{ sku: "SKU-1", option1: "M", price_idr: 99000, stock: 5 }],
    });
    expect(JSON.stringify(r)).not.toMatch(/41000|cost|Toko Lain/i);
    expect(await call(catalog.getProduct, principal(w.sA, ["catalog:read"]), { number: 99 })).toEqual({ found: false, number: 99 });
    // #3 exists ONLY in store B: the token's store must not find it.
    expect(await call(catalog.getProduct, principal(w.sA, ["catalog:read"]), { number: 3 })).toEqual({ found: false, number: 3 });
  });
});

suite("tokophi_list_customers", () => {
  it("only the token's store; name untrusted and cleaned; phone/email masked; no notes; batal excluded", async () => {
    const w = await world();
    const r = await call(customers.listCustomers, principal(w.sA, ["customers:read"]), { limit: 25 });
    expect(r.customers).toEqual([
      expect.objectContaining({
        id: w.cA,
        name: { untrusted: { source: "customer_name", text: "Budi Santoso" } },
        city: "Surabaya",
        orders: 1,
        spent_idr: 250000,
        phone: "••••5432",
        email: "b•••@example.test",
      }),
    ]);
    const text = JSON.stringify(r);
    for (const leak of ["6281298765432", "budi.santoso", "rewel", "Toko Lain", "\u202E"]) expect(text, leak).not.toContain(leak);
  });
});

suite("tokophi_get_customer", () => {
  it("another store's customer id is not found; recent orders are this customer's", async () => {
    const w = await world();
    const p = principal(w.sA, ["customers:read"]);
    expect(await call(customers.getCustomer, p, { id: w.cB })).toEqual({ found: false, id: w.cB });
    const r = await call(customers.getCustomer, p, { id: w.cA });
    expect(r).toMatchObject({ found: true, phone: "••••5432", email: "b•••@example.test", name: { untrusted: { text: "Budi Santoso" } } });
    // Linked by customer id only: the guest order with the same phone is not in this history.
    expect((r.recent_orders as { status: string; total_idr: number }[]).map((o) => o.total_idr).sort()).toEqual([250000, 999000]);
    const text = JSON.stringify(r);
    for (const leak of ["6281298765432", "budi.santoso", "rewel", "\u202E", "77000"]) expect(text, leak).not.toContain(leak);
    expect(() => customers.getCustomer.inputSchema.parse({ id: "1 or 1=1" })).toThrow();
  });
});
