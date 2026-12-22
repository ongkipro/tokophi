// Queue an order email (0149, ORDER-EMAIL). Kept apart from the sender so the order state machine and the settlement
// writers import one INSERT and nothing else.
import { sql, type SQL } from "drizzle-orm";

export type OrderEmailKind = "diterima" | "dibayar" | "dikirim" | "batal";
type Exec = { execute(q: SQL): Promise<unknown> };

/**
 * Call it INSIDE the transaction that makes the fact true. One statement decides: the store's switch is on, the buyer
 * typed an email on this order, and the order came from the storefront. A kind already queued or sent is left alone.
 */
export async function queueOrderEmail(db: Exec, o: { storeId: string; orderId: string; kind: OrderEmailKind }): Promise<void> {
  await db.execute(sql`
    insert into order_emails (store_id, order_id, kind)
    select o.store_id, o.id, ${o.kind}
      from orders o
      join store_settings s on s.store_id = o.store_id and s.buyer_email_enabled
     where o.id = ${o.orderId} and o.store_id = ${o.storeId}
       and o.buyer_email is not null and o.source = 'storefront'
    on conflict (order_id, kind) do nothing`);
}

/** A shipment was voided: forget the "dikirim" email, so the new parcel (and its new waybill) is announced again. */
export async function forgetShippedEmail(db: Exec, o: { storeId: string; orderId: string }): Promise<void> {
  await db.execute(sql`delete from order_emails where order_id = ${o.orderId} and store_id = ${o.storeId} and kind = 'dikirim'`);
}
