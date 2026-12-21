import "server-only";
import { schema } from "@tokophi/db";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import { likeContains } from "@tokophi/lib/like";
import { desc, eq, sql, type SQL } from "drizzle-orm";
import type { Order } from "@/lib/types/domain";
import type { OrderTotals } from "@/lib/data/dashboard";
import { latestPaymentFirst } from "@/lib/data/order-payment";
import { commissionState } from "@/lib/commission-state";

// ⚠️ THE REAL CLOCK for "x menit lalu" (both call sites below). This was `TODAY = 2026-07-02`, the
// seed's frame, so an order placed today rendered a NEGATIVE age and the list's freshest row read as
// the oldest. Computed on the server and shipped as a number, so SSR === client. The seed may be
// anchored; the app is not.
const CHANNEL_DISPLAY: Record<string, string> = {
  meta_ads: "Meta Ads", tiktok_ads: "TikTok Ads", google_ads: "Google Ads", organic: "Organic", other: "Other",
};

const sel = {
  number: schema.orders.number,
  customer: schema.customers.name,
  city: schema.orders.city,
  total: schema.orders.totalIdr,
  status: schema.orders.status,
  channel: schema.orders.channel,
  placedAt: schema.orders.placedAt,
  awb: schema.orders.awb,
  courier: schema.orders.courier,
  items: sql<number>`count(${schema.orderLineItems.id})`.mapWith(Number),
};

// `where` is applied BEFORE groupBy (chaining .where() after .groupBy() lands as HAVING → 0 rows).
function q(db: Tx, where?: SQL) {
  const base = db
    .select(sel)
    .from(schema.orders)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .leftJoin(schema.orderLineItems, eq(schema.orderLineItems.orderId, schema.orders.id));
  return (where ? base.where(where) : base).groupBy(schema.orders.id, schema.customers.name);
}

function toOrder(r: {
  number: string; customer: string | null; city: string | null; total: number;
  status: "baru" | "diproses" | "dikirim" | "selesai" | "batal" | "retur"; channel: string; placedAt: Date; items: number;
  awb?: string | null; courier?: string | null;
}): Order {
  return {
    id: "#" + r.number,
    customer: r.customer ?? "—",
    city: r.city ?? "",
    total: r.total,
    items: r.items,
    status: r.status,
    channel: CHANNEL_DISPLAY[r.channel] ?? r.channel,
    minutesAgo: Math.round((Date.now() - r.placedAt.getTime()) / 60_000),
    awb: r.awb ?? null,
    courierName: r.courier ?? null,
  };
}

export async function getOrders(
  { limit = 50, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<Order[]> {
  return withCurrentTenant(async (db) => {
    const rows = await q(db)
      .orderBy(desc(schema.orders.placedAt))
      .limit(limit)
      .offset(offset);
    return rows.map(toOrder).sort((a, b) => a.minutesAgo - b.minutesAgo);
  });
}

export async function getOrder(number: string): Promise<Order | null> {
  return withCurrentTenant(async (db) => {
    const rows = await q(db, eq(schema.orders.number, number)).limit(1);
    return rows[0] ? toOrder(rows[0]) : null;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Pesanan Saya — the Shopee-Seller-Centre-shaped list (server-side filter/search/page).
//
// TABS. Shopee's six tabs mapped onto OUR `order_status` enum + `orders.financial_status`.
// The five non-"Semua" tabs are a strict PARTITION of the table: every order lands in exactly
// one, and they sum to count(*). No order is counted twice, none is missed.
//
//   Belum Bayar   status in (baru, diproses) AND financial_status <> 'dibayar'
//   Perlu Dikirim status in (baru, diproses) AND financial_status  = 'dibayar'
//   Dikirim       status = 'dikirim'
//   Selesai       status = 'selesai'
//   Pengembalian  status in ('batal', 'retur')
//
// Why "Belum Bayar" is NOT simply `payments.status <> 'berhasil'`. Checked against the data:
// that predicate returns 43 orders, and all 43 are `batal` — a cancelled order whose payment
// failed. Not one is an order a seller should be chasing for money; they would be looking at the
// same 43 rows twice, once here and once under Pengembalian/Pembatalan. So the tab is scoped to
// orders that are still LIVE and awaiting dispatch (`baru`/`diproses`) and unpaid — which today is
// genuinely 0, because in this store every live order arrived already paid (all 685 payments are
// `transfer`, 642 `berhasil` / 43 `gagal`, and every `gagal` one belongs to a cancelled order).
// The empty state says exactly that instead of pretending the tab is broken.
//
// `financial_status` is used as the paid flag rather than joining `payments`: it is the
// authoritative column and agrees with `payments` on every row in this tenant (43 `pending` orders
// ⇔ 43 `gagal` payments). Keeping Belum Bayar to pre-dispatch orders also means a shipped COD
// parcel (unpaid until delivery, by definition) will not surface here as if it were a chase.
//
// NOT BUILT: "Batas Waktu Pengiriman" (Shopee's dispatch-SLA countdown). There is no promised
// dispatch date anywhere in the schema — no SLA column, no fulfilment deadline, nothing to
// subtract from. A countdown here would be a number we invented. The column is omitted and the
// screen says so out loud.
// ─────────────────────────────────────────────────────────────────────────────

// The types + label tables are client-safe and live in `components/admin/pesanan/order-list-types.ts`
// (this module is `server-only`; a "use client" file cannot import from it). Re-exported so server
// callers keep a single import.
export type {
  OrderTab, OrderSearchField, OrderListLine, OrderListRow, OrderTabCounts, OrderListResult,
} from "@/components/admin/pesanan/order-list-types";
export {
  ORDER_TABS, ORDER_SEARCH_FIELDS, PAYMENT_METHOD_LABEL,
} from "@/components/admin/pesanan/order-list-types";

import type {
  OrderTab, OrderSearchField, OrderTabCounts, OrderListResult,
} from "@/components/admin/pesanan/order-list-types";
import { PAYMENT_METHOD_LABEL } from "@/components/admin/pesanan/order-list-types";

export type OrderListParams = {
  tab?: OrderTab;
  field?: OrderSearchField;
  q?: string;
  courier?: string;
  method?: string;
  page?: number;
  pageSize?: number;
};

// A COD order is "ready to ship" the moment it is placed — the cash is collected on delivery, not
// before — so it belongs in Perlu Dikirim, not Belum Bayar, even though financial_status is still
// pending until delivery. Without this carve-out COD orders (the dominant channel) never appeared in
// the shipping queue at all. Identified by the COD payment row.
const IS_COD = sql`exists (select 1 from payments p where p.order_id = o.id and p.method = 'cod')`;

const TAB_WHERE: Record<OrderTab, SQL | null> = {
  semua: null,
  belum_bayar: sql`o.status in ('baru','diproses') and o.financial_status <> 'dibayar' and not ${IS_COD}`,
  perlu_dikirim: sql`o.status in ('baru','diproses') and (o.financial_status = 'dibayar' or ${IS_COD})`,
  dikirim: sql`o.status = 'dikirim'`,
  selesai: sql`o.status = 'selesai'`,
  pengembalian: sql`o.status in ('batal','retur')`,
};

const whereOf = (conds: SQL[]): SQL =>
  conds.length ? sql`where ${sql.join(conds, sql` and `)}` : sql.empty();

// Search/courier/method — everything EXCEPT the tab. Shared by the count pass and the row pass so
// the tab badges can never disagree with the table under them.
function filterConds(p: OrderListParams): SQL[] {
  const conds: SQL[] = [];
  const term = p.q?.trim();
  if (term) {
    // `%` and `_` are LIKE WILDCARDS and the merchant is typing a search box, not a pattern —
    // see `@tokophi/lib/like` for what an unescaped one does (measured: a bare `%` listed all 842
    // orders; `SPX_123` matched `SPX0123`).
    const like = likeContains(term);
    switch (p.field ?? "no") {
      case "pembeli":
        conds.push(sql`coalesce(nullif(o.ship_recipient,''), c.name, '') ilike ${like}`);
        break;
      case "produk":
        conds.push(sql`exists (select 1 from order_line_items li where li.order_id = o.id and li.title ilike ${like})`);
        break;
      case "resi":
        conds.push(sql`coalesce(o.awb,'') ilike ${like}`);
        break;
      default:
        conds.push(sql`o.number ilike ${like}`);
    }
  }
  if (p.courier) conds.push(sql`o.courier = ${p.courier}`);
  if (p.method) {
    conds.push(sql`exists (select 1 from payments p where p.order_id = o.id and p.method = ${p.method}::payment_method)`);
  }
  return conds;
}

export async function getOrderList(params: OrderListParams = {}): Promise<OrderListResult> {
  return withCurrentTenant((db) => orderListRows(db, params));
}

/** The query behind the cookie wrapper above, on a caller-supplied tenant transaction (MCP-1). Scoped by the transaction's RLS tenant only — it has no explicit store filter, so call it inside withTenant(storeId). */
export async function orderListRows(db: Tx, params: OrderListParams = {}): Promise<OrderListResult> {
  const tab: OrderTab = params.tab && TAB_WHERE[params.tab] !== undefined ? params.tab : "semua";
  const pageSize = params.pageSize ?? 10;
  const conds = filterConds(params);
  const where = whereOf(conds);                                        // counts: filters only, no tab
  const tabWhere = TAB_WHERE[tab];
  const rowWhere = whereOf(tabWhere ? [...conds, tabWhere] : conds);   // rows: filters + active tab

  // 1) tab counts — a single grouped pass over the filtered set (count(*), never an estimate)
  const [countRow] = (await db.execute(sql`
    select
      count(*)::int                                                                                          as "semua",
      count(*) filter (where o.status in ('baru','diproses') and o.financial_status <> 'dibayar' and not ${IS_COD})::int as "belum_bayar",
      count(*) filter (where o.status in ('baru','diproses') and (o.financial_status = 'dibayar' or ${IS_COD}))::int    as "perlu_dikirim",
      count(*) filter (where o.status = 'dikirim')::int                                                      as "dikirim",
      count(*) filter (where o.status = 'selesai')::int                                                      as "selesai",
      count(*) filter (where o.status in ('batal','retur'))::int                                             as "pengembalian"
    from orders o
    left join customers c on c.id = o.customer_id
    ${where}
  `)) as unknown as OrderTabCounts[];

  const counts: OrderTabCounts = {
    semua: Number(countRow?.semua ?? 0),
    belum_bayar: Number(countRow?.belum_bayar ?? 0),
    perlu_dikirim: Number(countRow?.perlu_dikirim ?? 0),
    dikirim: Number(countRow?.dikirim ?? 0),
    selesai: Number(countRow?.selesai ?? 0),
    pengembalian: Number(countRow?.pengembalian ?? 0),
  };

  const total = counts[tab];
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, params.page ?? 1), pageCount);
  const offset = (page - 1) * pageSize;

  // 2) the page of orders
  const orderRows = (await db.execute(sql`
    select
      o.id::text                                              as "id",
      o.number                                                as "number",
      coalesce(nullif(o.ship_recipient,''), c.name, '—')      as "buyer",
      coalesce(o.city,'')                                     as "city",
      o.ship_address                                          as "address",
      o.total_idr::bigint                                     as "total",
      e.seller_entitlement_idr::bigint                      as "sellerEntitlement",
      coalesce(f.goods_discount_idr, 0)::bigint               as "goodsDiscount",
      coalesce(f.shipping_discount_idr, 0)::bigint            as "shippingDiscount",
      (f.order_id is null)                                    as "allocationLegacy",
      o.status::text                                          as "status",
      (o.financial_status = 'dibayar')                        as "paid",
      o.courier                                               as "courier",
      o.awb                                                   as "awb",
      (o.problem_at is not null)                              as "problem",
      o.problem_note                                          as "problemNote",
      o.placed_at                                             as "placedAt",
      -- Affiliate commission frozen on this order (0116: at most one row per order). Same "ready" test as
      -- lib/data/affiliates.ts; the label is derived in lib/commission-state.ts, never here.
      af.code                                                 as "affCode",
      af.name                                                 as "affName",
      ac.commission_idr::bigint                               as "affCommission",
      ac.status::text                                         as "affStatus",
      (ac.status = 'pending' and ac.eligible_at is not null and ac.eligible_at <= now()) as "affReady",
      (ac.eligible_at is not null)                            as "affHasEligible",
      -- One definition of "the order's payment" — latestPaymentFirst() in lib/data/order-payment.ts,
      -- shared with lib/data/order-detail.ts (the DETAIL page). It is one exported ordering now
      -- because two hand-written copies of it did NOT agree: this one said "nulls last", the detail
      -- used drizzle's desc() (a bare DESC = NULLS FIRST in Postgres), so an order with an unpaid
      -- bill beside a collected one read cod here and va there — same order, two screens, two
      -- answers. The payments table is deliberately UNALIASED: the shared fragment renders
      -- qualified column names.
      -- (No backticks in this comment — it lives inside a JS template literal.)
      (select payments.method::text from payments where payments.order_id = o.id
       order by ${latestPaymentFirst()} limit 1)               as "paymentMethod"
    from orders o
    join order_seller_entitlements e on e.order_id = o.id
    left join order_financials f on f.order_id = o.id
    left join customers c on c.id = o.customer_id
    left join affiliate_commissions ac on ac.order_id = o.id and ac.store_id = o.store_id
    left join affiliates af on af.id = ac.affiliate_id and af.store_id = o.store_id
    ${rowWhere}
    order by o.placed_at desc
    limit ${pageSize} offset ${offset}
  `)) as unknown as {
    id: string; number: string; buyer: string; city: string; address: string | null;
    total: string | number; sellerEntitlement: string | number;
    goodsDiscount: string | number; shippingDiscount: string | number; allocationLegacy: boolean;
    status: Order["status"]; paid: boolean; courier: string | null;
    awb: string | null; problem: boolean; problemNote: string | null;
    placedAt: Date; paymentMethod: string | null;
    affCode: string | null; affName: string | null; affCommission: string | number | null;
    affStatus: "pending" | "dibayar" | "batal" | null; affReady: boolean | null; affHasEligible: boolean | null;
  }[];

  // 3) their line items (product-led row: photo + name + variant + qty)
  const ids = orderRows.map((r) => r.id);
  const lineRows = ids.length
    ? ((await db.execute(sql`
        select
          li.order_id::text                                   as "orderId",
          li.title                                            as "title",
          li.qty::int                                         as "qty",
          pv.title                                            as "variant",
          p.emoji                                             as "emoji",
          coalesce(
            (select pm.url from product_media pm where pm.product_id = p.id order by pm.position limit 1),
            case when p.handle is null then null else '/products/' || p.handle || '.webp' end
          )                                                   as "image"
        from order_line_items li
        left join product_variants pv on pv.id = li.variant_id
        left join products p on p.id = pv.product_id
        where li.order_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
        order by li.order_id, li.title
      `)) as unknown as {
        orderId: string; title: string; qty: number; variant: string | null; emoji: string | null; image: string | null;
      }[])
    : [];

  const byOrder = new Map<string, typeof lineRows>();
  for (const l of lineRows) {
    const arr = byOrder.get(l.orderId) ?? [];
    arr.push(l);
    byOrder.set(l.orderId, arr);
  }

  // 4) filter options — built from what the DB actually holds, never a hardcoded vendor list.
  const courierRows = (await db.execute(sql`
    select distinct o.courier as "courier" from orders o
    where o.courier is not null and o.courier <> '' order by 1
  `)) as unknown as { courier: string }[];

  // Real per-method order counts. COD is always offered (it is the filter merchants ask for
  // first) even at zero — a truthful "COD 0" beats hiding the option, and `payments.method`
  // has no COD row yet because nothing books COD.
  const methodRows = (await db.execute(sql`
    select p.method::text as "value", count(distinct p.order_id)::int as "count"
    from payments p join orders o on o.id = p.order_id
    group by 1 order by 2 desc
  `)) as unknown as { value: string; count: number }[];
  const methods = methodRows.map((m) => ({
    value: m.value,
    label: PAYMENT_METHOD_LABEL[m.value] ?? m.value,
    count: Number(m.count),
  }));
  if (!methods.some((m) => m.value === "cod")) {
    methods.push({ value: "cod", label: PAYMENT_METHOD_LABEL.cod, count: 0 });
  }

  return {
    rows: orderRows.map((r) => {
      const lines = byOrder.get(r.id) ?? [];
      return {
        id: "#" + r.number,
        number: r.number,
        buyer: r.buyer,
        city: r.city,
        address: r.address,
        total: Number(r.total),
        sellerEntitlement: Number(r.sellerEntitlement),
        paymentMethod: r.paymentMethod,
        paid: Boolean(r.paid),
        status: r.status,
        goodsDiscount: Number(r.goodsDiscount),
        shippingDiscount: Number(r.shippingDiscount),
        allocationLegacy: Boolean(r.allocationLegacy),
        courier: r.courier,
        awb: r.awb,
        problem: Boolean(r.problem),
        problemNote: r.problemNote,
        affiliate:
          r.affCode && r.affStatus
            ? {
                code: r.affCode,
                name: r.affName ?? r.affCode,
                commissionIdr: Number(r.affCommission ?? 0),
                state: commissionState({ status: r.affStatus, isReady: !!r.affReady, hasEligibleAt: !!r.affHasEligible }),
              }
            : null,
        minutesAgo: Math.round((Date.now() - new Date(r.placedAt).getTime()) / 60_000),
        lines: lines.slice(0, 2).map((l) => ({
          title: l.title,
          variant: l.variant,
          qty: Number(l.qty),
          image: l.image,
          emoji: l.emoji,
        })),
        lineCount: lines.length,
        totalQty: lines.reduce((s, l) => s + Number(l.qty), 0),
      };
    }),
    counts,
    total,
    page,
    pageCount,
    pageSize,
    couriers: courierRows.map((c) => c.courier),
    methods,
  };
}

/**
 * The Dashboard's "Antrian Kerja" order figures — the SAME predicates as the Pesanan tabs
 * (`TAB_WHERE`), counted over the whole table.
 *
 * Before 2026-11-16 the dashboard filtered the 50 most recent rows it had fetched for "Pesanan
 * Terbaru": "Perlu dikirim" was `status = 'diproses'` (15) while the sidebar badge, the bell and the
 * tab it links to said 25, "Pesanan baru" counted `baru` including UNPAID ones, and both capped out
 * silently at 50. `value` is what "Uang tertahan" names: rupiah in orders the seller can ship now.
 */
export type DashboardOrderCounts = {
  perluDikirim: number;
  perluDikirimValue: number;
  belumBayar: number;
  /** SOM-1b: live unpaid orders with a pending manual bank transfer awaiting seller confirmation. */
  menungguTransfer?: number;
};

export async function getDashboardOrderCounts(): Promise<DashboardOrderCounts> {
  return withCurrentTenant((db) => dashboardOrderCountRows(db));
}

/** The query behind the cookie wrapper above, on a caller-supplied tenant transaction (MCP-1). Scoped by the transaction's RLS tenant only — it has no explicit store filter, so call it inside withTenant(storeId). */
export async function dashboardOrderCountRows(db: Tx): Promise<DashboardOrderCounts> {
  const [row] = (await db.execute(sql`
    select
      count(*) filter (where ${TAB_WHERE.perlu_dikirim})::int                          as "perluDikirim",
      -- The SELLER's part (the entitlement view, same as Keuangan and the CSV "Hak Seller"), not
      -- total_idr: the bill also carries ongkir, the COD fee and its PPN, which are not the seller's.
      coalesce(sum(e.seller_entitlement_idr) filter (where ${TAB_WHERE.perlu_dikirim}), 0)::bigint as "perluDikirimValue",
      count(*) filter (where ${TAB_WHERE.belum_bayar})::int                            as "belumBayar",
      count(*) filter (
        where ${TAB_WHERE.belum_bayar}
          and exists (
            select 1 from payments p
             where p.order_id = o.id
               and p.method = 'transfer'
               and p.status = 'menunggu'
          )
      )::int                                                                           as "menungguTransfer"
    from orders o
    join order_seller_entitlements e on e.order_id = o.id
  `)) as unknown as {
    perluDikirim: number;
    perluDikirimValue: number | string;
    belumBayar: number;
    menungguTransfer: number;
  }[];
  return {
    perluDikirim: row?.perluDikirim ?? 0,
    perluDikirimValue: Number(row?.perluDikirimValue ?? 0),
    belumBayar: row?.belumBayar ?? 0,
    menungguTransfer: row?.menungguTransfer ?? 0,
  };
}

/**
 * The sidebar's Pesanan badge: orders the seller must ACT on right now.
 *
 * Deliberately the SAME predicate as the `perlu_dikirim` tab (`TAB_WHERE` above) — paid, not yet
 * shipped — so the badge and the list it links to can never disagree. Before this it was the literal
 * string `badge: "7"` in `lib/nav.ts`: a number that had never counted anything and was wrong for
 * every store on the platform, forever.
 *
 * Why "paid + unshipped" and not every unprocessed order: `status in ('baru','diproses')` also
 * contains the UNPAID ones (the `belum_bayar` tab), and those are not the seller's move — they are
 * waiting on the buyer. A badge that counts work you cannot do is a badge that teaches people to
 * ignore badges.
 */
/**
 * The Dashboard's "Status Pesanan · Seluruh pesanan" breakdown, counted over EVERY order of the store.
 *
 * ⚠️ It used to be a filter over `getOrders()` — whose default is the 50 newest rows — so on the demo
 * store (222 orders) the breakdown summed to 50. A count is a COUNT query, not a filter over a page.
 * (Antrian Kerja + "Uang tertahan" are `getDashboardOrderCounts()` above, not this.)
 */
export async function getOrderTotals(): Promise<OrderTotals> {
  return withCurrentTenant(async (db, storeId) => {
    // Explicit store filter on top of RLS: a count that silently spans tenants on an owner-role
    // connection is the failure mode this file must never have.
    const rows = (await db.execute(sql`
      select o.status::text as status, count(*)::int as n
      from orders o
      where o.store_id = ${storeId}
      group by o.status
    `)) as unknown as { status: Order["status"]; n: number }[];
    const byStatus: OrderTotals["byStatus"] = { baru: 0, diproses: 0, dikirim: 0, selesai: 0, retur: 0, batal: 0 };
    for (const r of rows) if (r.status in byStatus) byStatus[r.status] = r.n;
    return { byStatus, total: rows.reduce((a, r) => a + r.n, 0) };
  });
}

export async function getPerluDikirimCount(): Promise<number> {
  return withCurrentTenant((db) => perluDikirimCountRows(db));
}

/** The query behind the cookie wrapper above, on a caller-supplied tenant transaction (MCP-1). Scoped by the transaction's RLS tenant only — it has no explicit store filter, so call it inside withTenant(storeId). */
export async function perluDikirimCountRows(db: Tx): Promise<number> {
  const [row] = (await db.execute(sql`
    select count(*)::int as n
    from orders o
    where o.status in ('baru','diproses') and (o.financial_status = 'dibayar' or ${IS_COD})
  `)) as unknown as { n: number }[];
  return row?.n ?? 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// UI-BOARD — the Grup and Papan views of Pesanan (read-only).
//
// The same tab predicate and the same search/courier/method filters as `getOrderList`, split by
// `orders.status`. Per status it returns the TRUE count and the TRUE sum of `total_idr` over every
// matching order (window aggregates, computed before the cap) plus the newest `perStatus` rows, so a
// column header never reports the size of the page it happens to show.
//
// The sum is `total_idr`, the amount in the table's Total column, so a group's figure is the sum of
// the Total cells a seller would see by paging through that status.
// ─────────────────────────────────────────────────────────────────────────────
export type { OrderBoardRow, OrderBoardGroup, OrderBoardResult } from "@/components/admin/pesanan/order-list-types";
import { ORDER_STATUS_KEYS, type OrderBoardResult, type OrderBoardRow } from "@/components/admin/pesanan/order-list-types";

export const ORDER_BOARD_PER_STATUS = 20;

export async function getOrderBoard(
  params: Omit<OrderListParams, "page" | "pageSize"> & { perStatus?: number } = {},
): Promise<OrderBoardResult> {
  const tab: OrderTab = params.tab && TAB_WHERE[params.tab] !== undefined ? params.tab : "semua";
  const perStatus = Math.min(50, Math.max(1, Math.trunc(params.perStatus ?? ORDER_BOARD_PER_STATUS)));
  const tabWhere = TAB_WHERE[tab];

  return withCurrentTenant(async (db, storeId) => {
    // The explicit store filter sits on top of RLS, as in `getOrderTotals`: a sum that silently spans
    // tenants on an owner-role connection is the failure this file must never have.
    const conds = [sql`o.store_id = ${storeId}`, ...filterConds(params), ...(tabWhere ? [tabWhere] : [])];
    const orderRows = (await db.execute(sql`
      with f as (
        select
          o.id::text                                              as "id",
          o.number                                                as "number",
          coalesce(nullif(o.ship_recipient,''), c.name, '—')      as "buyer",
          coalesce(o.city,'')                                     as "city",
          o.total_idr::bigint                                     as "total",
          o.status::text                                          as "status",
          (o.financial_status = 'dibayar')                        as "paid",
          o.courier                                               as "courier",
          o.awb                                                   as "awb",
          (o.problem_at is not null)                              as "problem",
          o.problem_note                                          as "problemNote",
          o.placed_at                                             as "placedAt",
          (select payments.method::text from payments where payments.order_id = o.id
           order by ${latestPaymentFirst()} limit 1)               as "paymentMethod",
          count(*) over (partition by o.status)::int              as "statusCount",
          (sum(o.total_idr) over (partition by o.status))::bigint as "statusTotal",
          row_number() over (partition by o.status order by o.placed_at desc, o.id) as "rn"
        from orders o
        left join customers c on c.id = o.customer_id
        ${whereOf(conds)}
      )
      select * from f where "rn" <= ${perStatus} order by "status", "rn"
    `)) as unknown as {
      id: string; number: string; buyer: string; city: string; total: string | number;
      status: Order["status"]; paid: boolean; courier: string | null; awb: string | null;
      problem: boolean; problemNote: string | null; placedAt: Date; paymentMethod: string | null;
      statusCount: number; statusTotal: string | number;
    }[];

    const ids = orderRows.map((r) => r.id);
    const lineRows = ids.length
      ? ((await db.execute(sql`
          select
            li.order_id::text                                   as "orderId",
            li.title                                            as "title",
            li.qty::int                                         as "qty",
            pv.title                                            as "variant",
            p.emoji                                             as "emoji",
            coalesce(
              (select pm.url from product_media pm where pm.product_id = p.id order by pm.position limit 1),
              case when p.handle is null then null else '/products/' || p.handle || '.webp' end
            )                                                   as "image"
          from order_line_items li
          left join product_variants pv on pv.id = li.variant_id
          left join products p on p.id = pv.product_id
          where li.order_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
          order by li.order_id, li.title
        `)) as unknown as {
          orderId: string; title: string; qty: number; variant: string | null; emoji: string | null; image: string | null;
        }[])
      : [];
    const byOrder = new Map<string, typeof lineRows>();
    for (const l of lineRows) {
      const arr = byOrder.get(l.orderId) ?? [];
      arr.push(l);
      byOrder.set(l.orderId, arr);
    }

    const groups = ORDER_STATUS_KEYS.map((status) => {
      const mine = orderRows.filter((r) => r.status === status);
      return {
        status,
        count: Number(mine[0]?.statusCount ?? 0),
        total: Number(mine[0]?.statusTotal ?? 0),
        rows: mine.map((r): OrderBoardRow => {
          const lines = byOrder.get(r.id) ?? [];
          return {
            id: "#" + r.number,
            number: r.number,
            buyer: r.buyer,
            city: r.city,
            total: Number(r.total),
            paymentMethod: r.paymentMethod,
            paid: Boolean(r.paid),
            status: r.status,
            courier: r.courier,
            awb: r.awb,
            problem: Boolean(r.problem),
            problemNote: r.problemNote,
            minutesAgo: Math.round((Date.now() - new Date(r.placedAt).getTime()) / 60_000),
            lines: lines.slice(0, 2).map((l) => ({ title: l.title, variant: l.variant, qty: Number(l.qty), image: l.image, emoji: l.emoji })),
            lineCount: lines.length,
            totalQty: lines.reduce((s, l) => s + Number(l.qty), 0),
          };
        }),
      };
    });
    return { groups, perStatus };
  });
}
