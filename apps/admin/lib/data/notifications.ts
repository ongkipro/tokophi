import "server-only";
import { sql } from "drizzle-orm";
import { IDR, num } from "@tokophi/lib/format";
import type { Notif, NotifFeed } from "@/lib/notif-feed";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import { getPendingAffiliateCount } from "./affiliates";
import { mayRead } from "@/lib/read-gate";
import { getDashboardOrderCounts } from "./orders";
import { unreadTicketCount } from "./support";
import { repliedCourierTickets } from "@/lib/courier-care";

// The Seller notification feed (2026-12-19). DERIVED, not stored: every row is read live from the
// tables that own the fact, so the feed cannot disagree with the screens it links to.
//
//  · `order` rows are EVENTS: one per order a buyer placed in the last 48 hours. Orders the seller
//    typed in themselves (`orders.source = 'seller'`) are not news to the seller and are left out.
//  · every other kind is a standing TASK with a count, linking to the screen that clears it. The
//    order counts are the dashboard's own (`getDashboardOrderCounts`), so bell, sidebar badge and
//    tab show one number.
//
// lazy: no `notifications` table. Ceiling: nothing older than the 48 h order window and no history of
// cleared tasks. Upgrade: a store-scoped table written by the order route and the status writer.
const ORDER_WINDOW_HOURS = 48;
const ORDER_LIMIT = 15;
const ORDER_KINDS: ReadonlySet<Notif["kind"]> = new Set<Notif["kind"]>(["order", "payment", "shipping", "courier"]);
const LOW_STOCK_THRESHOLD = 20; // same threshold as the dashboard's "Stok menipis"

export async function getNotificationFeed(): Promise<NotifFeed> {
  const [counts, affiliateWaiting, own] = await Promise.all([
    getDashboardOrderCounts(),
    getPendingAffiliateCount(),
    withCurrentTenant(async (db: Tx, storeId: string) => {
      const orders = (await db.execute(sql`
        select o.number as "number", coalesce(c.name, 'Pembeli') as "buyer", o.total_idr::bigint as "total", o.placed_at as "placedAt"
          from orders o
          left join customers c on c.id = o.customer_id
         where o.source <> 'seller'
           and o.status <> 'batal'
           and o.placed_at > now() - make_interval(hours => ${ORDER_WINDOW_HOURS})
         order by o.placed_at desc
         limit ${ORDER_LIMIT}
      `)) as unknown as { number: string; buyer: string; total: number | string; placedAt: Date | string }[];
      const [stock] = (await db.execute(sql`
        select count(*)::int as "n" from (
          select p.id
            from inventory_levels il
            join product_variants v on v.id = il.variant_id
            join products p        on p.id = v.product_id
           where p.archived_at is null
           group by p.id
          having sum(il.available) <= ${LOW_STOCK_THRESHOLD}
        ) low
      `)) as unknown as { n: number }[];
      const [review] = (await db.execute(sql`select count(*)::int as "n" from reviews where status = 'menunggu'`)) as unknown as { n: number }[];
      // Unread platform replies (internal notes excluded) — not `status = 'answered'`, which stayed lit
      // after the Seller had read the reply and would light for an internal note (0142).
      const ticket = await unreadTicketCount(db);
      return { orders, stock: stock?.n ?? 0, review: review?.n ?? 0, ticket, courier: repliedCourierTickets(storeId) };
    }),
  ]);

  const items: Notif[] = own.orders.map((o) => ({
    id: `order-${o.number}`,
    kind: "order",
    title: `Pesanan baru ${o.number}`,
    sub: `${o.buyer} · ${IDR(Number(o.total))}`,
    href: `/pesanan/${encodeURIComponent(o.number)}`,
    at: new Date(o.placedAt).toISOString(),
  }));

  const task = (kind: Notif["kind"], count: number, title: string, sub: string, href: string) => {
    if (count > 0) items.push({ id: `${kind}-${count}`, kind, title, sub, href, at: null, count });
  };
  task("payment", counts.menungguTransfer ?? 0, `${num(counts.menungguTransfer ?? 0)} transfer menunggu konfirmasi`, "Cek mutasi, lalu tandai lunas", "/pesanan?tab=belum_bayar");
  task("shipping", counts.perluDikirim, `${num(counts.perluDikirim)} pesanan perlu dikirim`, "Sudah dibayar atau COD, siap diproses", "/pesanan?tab=perlu_dikirim");
  task("stock", own.stock, `${num(own.stock)} produk stoknya menipis`, `Sisa ${LOW_STOCK_THRESHOLD} unit atau kurang`, "/produk/inventori");
  task("affiliate", affiliateWaiting, `${num(affiliateWaiting)} pendaftar affiliate menunggu`, "Terima atau tolak", "/affiliate");
  task("review", own.review, `${num(own.review)} ulasan perlu ditinjau`, "Menunggu moderasi", "/pelanggan/ulasan");
  task("ticket", own.ticket, `${num(own.ticket)} balasan tiket belum dibaca`, "Dari tim TokoΦ Support", "/bantuan");
  task("courier", own.courier, `${num(own.courier)} tiket kurir perlu dibalas`, "Dari Mengantar atau kurir", "/pesanan/tiket");
  // Order rows name the buyer: only for roles that may open Pesanan.
  return { items: (await mayRead("orders:read")) ? items : items.filter((n) => !ORDER_KINDS.has(n.kind)) };
}
