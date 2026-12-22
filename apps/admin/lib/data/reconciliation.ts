import "server-only";
import { sql } from "drizzle-orm";
import { withCurrentTenant } from "@/lib/tenant";
import type { Tx } from "@/lib/tenant";
import { latestPaymentFirst } from "@/lib/data/order-payment";

export type ReconciliationMismatch = {
  orderNumber: string;
  orderPayable: number;
  paymentTotal: number;
  expectedGatewayFee: number;
  actualGatewayFee: number;
};

/**
 * Authorized, tenant-scoped orders whose immutable allocation disagrees with the bill we issued.
 * The frozen platform ledger (SOM-6a) is history and is not compared: a seller can do nothing about it.
 *
 * Task 8.25 (a): the platform SETS the gateway fee (`order_financials.expected_gateway_fee_idr`) and
 * submits `buyerPayable` (= order payable + that fee) to the PSP as the grand total, so
 * `payments.admin_fee` / `payments.total` are our own figures written at checkout — never the
 * provider's arithmetic. A mismatch here therefore means OUR write path disagreed with itself
 * (a re-bill that dropped the fee, a hand-edited row), not that the provider priced the fee
 * differently. The provider's own fee nets against settlement and is not in this query.
 */
export async function reconciliationMismatchRows(
  db: Tx,
  storeId: string,
  limit = 50,
): Promise<ReconciliationMismatch[]> {
  const rows = (await db.execute(sql`
    with latest_payment as (
      select distinct on (payments.order_id)
             payments.order_id, payments.total, payments.admin_fee
        from payments
       where payments.store_id = ${storeId}
       order by payments.order_id, ${latestPaymentFirst()}
    )
    select o.number as "orderNumber",
           f.order_payable_idr as "orderPayable",
           coalesce(p.total, f.order_payable_idr) as "paymentTotal",
           f.expected_gateway_fee_idr as "expectedGatewayFee",
           coalesce(p.admin_fee, 0) as "actualGatewayFee"
      from orders o
      join order_financials f on f.order_id = o.id
      left join latest_payment p on p.order_id = o.id
     where o.store_id = ${storeId}
       and (
         f.order_payable_idr <> o.total_idr
         or (p.order_id is not null and p.total <> f.order_payable_idr + coalesce(p.admin_fee, 0))
         or (p.order_id is not null and f.expected_gateway_fee_idr <> coalesce(p.admin_fee, 0))
       )
     order by o.placed_at desc
     limit ${Math.max(1, Math.min(200, Math.floor(limit)))}
  `)) as unknown as Array<Record<string, string | number>>;
  return rows.map((row) => ({
    orderNumber: String(row.orderNumber),
    orderPayable: Number(row.orderPayable),
    paymentTotal: Number(row.paymentTotal),
    expectedGatewayFee: Number(row.expectedGatewayFee),
    actualGatewayFee: Number(row.actualGatewayFee),
  }));
}

export async function getReconciliationMismatches(
  limit = 50,
): Promise<ReconciliationMismatch[]> {
  return withCurrentTenant((db, storeId) =>
    reconciliationMismatchRows(db, storeId, limit),
  );
}
