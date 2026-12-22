import "server-only";
import { schema } from "@tokophi/db";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import { buyerAccountEnabled } from "@tokophi/lib/claim-token";
import { and, desc, eq, getTableColumns, max, min, countDistinct, sql, type SQL } from "drizzle-orm";
import type { Customer, Order } from "@/lib/types/domain";

// ⚠️ THE REAL CLOCK, in both places below. These were frozen to the seed's frames (`2026-06-30` for
// the customer, `2026-07-02` to "match the Pesanan screens"), so the detail page rendered "Pelanggan
// sejak −32 hari lalu" — a negative age — for anyone who signed up after the seed was written, and
// every real order read "baru saja" forever. `lib/data/orders.ts` is on the real clock too, so the
// two screens still agree. The seed may be anchored; the app is not.

// A customer, plus the one fact the flat mock shape never carried: does this person have an ACCOUNT?
//
//   registered_at IS NULL  →  Tamu (guest)
//
// Guest is the NORMAL case, not a defect. Indonesian checkout never asks for a registration, and it
// must not — a signup wall in front of the payment step is the most reliable way to lose the sale.
// The screen presents "Tamu" as the ordinary state, and "Terdaftar" as the extra.
export type CustomerRow = Customer & {
  registered: boolean;
  registeredDaysAgo: number | null;
  /** Connected to a TokoΦ Account (ADR 0016) through at least one saved order of THIS store. */
  accountLinked: boolean;
  lastOrderMinutesAgo: number | null;
};

function toCustomer(r: {
  id: string; name: string; email: string | null; phone: string | null; city: string | null;
  ordersCount: number; totalSpentIdr: number; segment: "baru" | "reguler" | "loyal" | "vip"; createdAt: Date;
  tags?: unknown; notes?: string | null; registeredAt?: Date | null; lastOrderAt?: Date | null;
  accountLinkedAt?: Date | null;
}): CustomerRow {
  // "Terdaftar" = the person can sign in and see their orders here. Since ADR 0016 the real source of
  // that fact is a TokoΦ Account link; `registered_at` is the older column nothing in the app writes
  // (production holds 0 rows with it set — measured 2026-11-14), kept so seeded data still reads.
  // Dormant while the TokoΦ Account feature is OFF (ADR 0016): no badge, no "connected since".
  const linkedAt = buyerAccountEnabled() ? (r.accountLinkedAt ?? null) : null;
  const since = linkedAt ?? r.registeredAt ?? null;
  return {
    id: r.id,
    name: r.name,
    email: r.email ?? "",
    phone: r.phone ?? "",
    city: r.city ?? "",
    orders: r.ordersCount,
    spent: r.totalSpentIdr,
    // Derived from the same live figures, never the stored (seed-only) column — see `segmentFor`.
    segment: segmentFor(r.ordersCount, r.totalSpentIdr),
    joinedDaysAgo: Math.round((Date.now() - r.createdAt.getTime()) / 86_400_000),
    tags: (r.tags as string[] | null) ?? undefined,
    notes: r.notes ?? undefined,
    registered: since != null,
    registeredDaysAgo: since ? Math.round((Date.now() - since.getTime()) / 86_400_000) : null,
    accountLinked: linkedAt != null,
    lastOrderMinutesAgo: r.lastOrderAt
      ? Math.max(0, Math.round((Date.now() - r.lastOrderAt.getTime()) / 60_000))
      : null,
  };
}

// ── TokoΦ Account, the merchant projection (ADR 0016) ─────────────────────────────────────────────
// A customer is "connected" when at least one of their orders in THIS store was saved to an account
// whose link to this store is still ACTIVE (the buyer can unlink; then the store sees a guest again).
// The Seller learns THAT and SINCE WHEN — never who the account is: `buyer_accounts` has no RLS policy,
// so even a deliberate join would return nothing under `tokophi_app`, and `buyer_id` never leaves here.
// Both tables are tenant-scoped (RLS); the explicit `store_id` predicates are the rule, RLS the net.
// Column names are written out, never interpolated: inside a template with its own FROM, drizzle
// renders `${schema.customers.id}` unqualified and the inner scope would capture it
// (packages/db/src/correlated-subquery-scoping.test.ts).
const accountLinkedAt = sql<Date | null>`(select min(l.created_at) from buyer_order_claims c
    join orders o on o.id = c.order_id and o.store_id = c.store_id
    join buyer_store_links l on l.buyer_id = c.buyer_id and l.store_id = c.store_id and l.status = 'active'
   where o.customer_id = "customers"."id" and c.store_id = "customers"."store_id")`.mapWith((v) => (v ? new Date(v) : null));

// ── Totals, DERIVED from `orders` (UI-REVIEW-1116 O-03) ────────────────────────────────────────────
// `customers.orders_count` / `total_spent_idr` / `segment` / `last_order_at` have NO writer outside the
// seed: an order placed through `/api/public/order` never touches them. Measured on a production copy:
// 13 of 37 customers with orders showed "0 pesanan · Rp0 · Baru". So the Pelanggan list, its segment
// tabs, "Pelanggan VIP" and "Rata-rata Belanja" were reading the seed's numbers forever.
// Now they are computed per row from the store's own orders — the same "not cancelled" rule every
// money figure uses (`orders.status <> 'batal'`), `total_idr` as the buyer paid it. Column names are
// written out, never interpolated (correlated-subquery scoping, see packages/db). The stored columns
// stay (nothing reads them now); dropping them is a migration for another day.
const ordersOf = sql`from orders o where o.customer_id = "customers"."id" and o.store_id = "customers"."store_id" and o.status <> 'batal'`;
export const derivedOrdersCount = sql<number>`(select count(*)::int ${ordersOf})`.mapWith(Number);
export const derivedSpentIdr = sql<number>`(select coalesce(sum(o.total_idr), 0)::bigint ${ordersOf})`.mapWith(Number);
export const derivedLastOrderAt = sql<Date | null>`(select max(o.placed_at) ${ordersOf})`.mapWith((v) => (v ? new Date(v) : null));

/**
 * The segment, from the same two figures (rule unchanged from the seed that used to stamp it):
 * VIP above Rp6.000.000 spent, else loyal above 12 orders, else reguler above 3, else baru.
 * Pure, so it is tested without a database (`customer-segment.test.ts`).
 */
export function segmentFor(orders: number, spentIdr: number): "baru" | "reguler" | "loyal" | "vip" {
  return spentIdr > 6_000_000 ? "vip" : orders > 12 ? "loyal" : orders > 3 ? "reguler" : "baru";
}

/** Exported for the RLS test (customers-account.test.ts), which runs the same columns as tokophi_app. */
export const customerCols = {
  ...getTableColumns(schema.customers),
  accountLinkedAt,
  // Override the stored (seed-only) columns with the derived ones; `toCustomer` reads these names.
  ordersCount: derivedOrdersCount,
  totalSpentIdr: derivedSpentIdr,
  lastOrderAt: derivedLastOrderAt,
};

// lazy: the Pelanggan screen filters, searches and counts client-side over this list, so the cap is
// set far above today's largest store (35 rows, 2026-12-07) and `countCustomers()` tells the screen when
// it bites. Past ~1,000 customers per store, move search/segments/stats to SQL with server pagination.
export const CUSTOMER_LIST_CAP = 1000;

/** Every customer of this store (or of one segment) — the uncapped figure behind "Total Pelanggan". */
export async function countCustomers(where?: SQL): Promise<number> {
  return withCurrentTenant(async (db, storeId) => {
    const [row] = await db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(schema.customers)
      .where(and(eq(schema.customers.storeId, storeId), where));
    return row?.n ?? 0;
  });
}

export async function getCustomers(
  { limit = CUSTOMER_LIST_CAP, offset = 0, where }: { limit?: number; offset?: number; where?: SQL } = {},
): Promise<CustomerRow[]> {
  return withCurrentTenant((db) => customerListRows(db, { limit, offset, where }));
}

/** The query behind the cookie wrapper above, on a caller-supplied tenant transaction (MCP-1). Scoped by the transaction's RLS tenant only — it has no explicit store filter, so call it inside withTenant(storeId). */
export async function customerListRows(db: Tx, { limit = CUSTOMER_LIST_CAP, offset = 0, where }: { limit?: number; offset?: number; where?: SQL } = {}): Promise<CustomerRow[]> {
  const rows = await db
    .select(customerCols)
    .from(schema.customers)
    .where(where)
    .orderBy(desc(derivedSpentIdr), desc(schema.customers.createdAt))
    .limit(limit)
    .offset(offset);
  return rows.map(toCustomer);
}

export async function getCustomer(id: string): Promise<CustomerRow | null> {
  return withCurrentTenant((db) => customerDetailRows(db, id));
}

/** The query behind the cookie wrapper above, on a caller-supplied tenant transaction (MCP-1). Scoped by the transaction's RLS tenant only — it has no explicit store filter, so call it inside withTenant(storeId). */
export async function customerDetailRows(db: Tx, id: string): Promise<CustomerRow | null> {
  const rows = await db.select(customerCols).from(schema.customers).where(eq(schema.customers.id, id)).limit(1);
  return rows[0] ? toCustomer(rows[0]) : null;
}

// One row of a customer's order history (subset of the flat `Order` shape used everywhere else).
export type CustomerOrder = Pick<
  Order,
  "id" | "city" | "total" | "items" | "status" | "channel" | "minutesAgo" | "awb" | "courierName"
> & {
  /** The buyer saved this order to their TokoΦ Account and the link to this store is active (ADR 0016). */
  savedToAccount: boolean;
};

// Real order history for ONE customer — matched on `orders.customer_id` (never on name).
// Newest first.
export async function getCustomerOrders(customerId: string): Promise<CustomerOrder[]> {
  return withCurrentTenant((db) => customerOrderRows(db, customerId));
}

/** The query behind `getCustomerOrders`, on a tenant transaction (exported for the RLS test). */
export async function customerOrderRows(db: Tx, customerId: string): Promise<CustomerOrder[]> {
  const enabled = buyerAccountEnabled(); // ADR 0016: no "Tersimpan di Akun TokoΦ" marker while OFF
  const rows = await db
    .select({
      number: schema.orders.number,
      city: schema.orders.city,
      total: schema.orders.totalIdr,
      status: schema.orders.status,
      channel: schema.orders.channel,
      placedAt: schema.orders.placedAt,
      awb: schema.orders.awb,
      courier: schema.orders.courier,
      items: sql<number>`count(${schema.orderLineItems.id})`.mapWith(Number),
      savedToAccount: sql<boolean>`exists (select 1 from buyer_order_claims c
          join buyer_store_links l on l.buyer_id = c.buyer_id and l.store_id = c.store_id and l.status = 'active'
         where c.order_id = "orders"."id" and c.store_id = "orders"."store_id")`,
    })
    .from(schema.orders)
    .leftJoin(schema.orderLineItems, eq(schema.orderLineItems.orderId, schema.orders.id))
    .where(eq(schema.orders.customerId, customerId))
    .groupBy(schema.orders.id);

  return rows
    .map((r): CustomerOrder => ({
      id: "#" + r.number,
      city: r.city ?? "",
      total: r.total,
      items: r.items,
      status: r.status,
      channel: r.channel,
      minutesAgo: Math.round((Date.now() - r.placedAt.getTime()) / 60_000),
      awb: r.awb,
      courierName: r.courier,
      savedToAccount: enabled && r.savedToAccount === true,
    }))
    .sort((a, b) => a.minutesAgo - b.minutesAgo);
}

// ── Pelanggan → Akun Pembeli (ADR 0016) ───────────────────────────────────────────────────────────
// THIS store's customers who saved at least one order to a TokoΦ Account, with how many of this store's
// orders they saved and since when the link exists. Nothing about the account itself (email, name,
// other stores, devices) is selected — that is the merchant projection ADR 0016 allows.
export type AccountCustomer = {
  id: string;
  name: string;
  phone: string;
  city: string;
  savedOrders: number;
  linkedDaysAgo: number;
  lastSavedMinutesAgo: number;
};

export async function getAccountCustomers(): Promise<AccountCustomer[]> {
  return withCurrentTenant(accountCustomerRows);
}

/** The query behind `getAccountCustomers`, on a tenant transaction (exported for the RLS test). */
export async function accountCustomerRows(db: Tx, storeId: string): Promise<AccountCustomer[]> {
  const c = schema.buyerOrderClaims;
  const l = schema.buyerStoreLinks;
  const o = schema.orders;
  const cu = schema.customers;
  const rows = await db
    .select({
      id: cu.id,
      name: cu.name,
      phone: cu.phone,
      city: cu.city,
      savedOrders: countDistinct(c.orderId),
      linkedAt: min(l.createdAt),
      lastSavedAt: max(c.claimedAt),
    })
    .from(c)
    .innerJoin(o, and(eq(o.id, c.orderId), eq(o.storeId, c.storeId)))
    .innerJoin(l, and(eq(l.buyerId, c.buyerId), eq(l.storeId, c.storeId), eq(l.status, "active")))
    .innerJoin(cu, and(eq(cu.id, o.customerId), eq(cu.storeId, o.storeId)))
    .where(eq(c.storeId, storeId))
    .groupBy(cu.id)
    .orderBy(desc(max(c.claimedAt)));
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone ?? "",
    city: r.city ?? "",
    savedOrders: Number(r.savedOrders),
    linkedDaysAgo: r.linkedAt ? Math.max(0, Math.round((now - new Date(r.linkedAt).getTime()) / 86_400_000)) : 0,
    lastSavedMinutesAgo: r.lastSavedAt ? Math.max(0, Math.round((now - new Date(r.lastSavedAt).getTime()) / 60_000)) : 0,
  }));
}
