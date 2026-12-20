import { db as rootDb } from "@tokophi/db";
import { sql } from "drizzle-orm";

/**
 * SOM-6a (ADR 0023): TokoΦ no longer holds seller order funds, credits `ledger_entries`, or creates
 * platform `refunds` rows from order paths. Buyer payments travel straight to the seller (direct
 * bank transfer, per-store payment plugin, or Mengantar COD).
 *
 * Historic `ledger_entries`, `payouts`, and `refunds` rows remain intact in the database (read-only history; the /saldo screens were removed 2026-12-20)
 (Super Admin's /pencairan went at the same time), and `npm run verify-ledger -w @tokophi/db` remains runnable on
 * history. The retired writer helpers stay exported as read-only no-ops until SOM-6b deletes them.
 */
export type Db = typeof rootDb;

/** Retired in SOM-6a (ADR 0023): read-only no-op; no new `ledger_entries` rows are written. */
export async function creditSaleForPayment(
  _db: Db,
  _paymentId: string,
): Promise<void> {
  void _db;
  void _paymentId;
}

/** Retired in SOM-6a (ADR 0023): read-only no-op; no new `refunds` rows are written. */
export async function refundUncreditedPayment(
  _db: Db,
  _paymentId: string,
): Promise<void> {
  void _db;
  void _paymentId;
}

/**
 * COD: the courier collected cash at the door. Flip the order's pending COD payment(s) to
 * `berhasil` and update `orders.financial_status = 'dibayar'` so order lists reflect delivery.
 * Writes ZERO `ledger_entries` rows (SOM-6a).
 */
export async function collectCodOnDelivery(
  db: Db,
  orderId: string,
): Promise<string[]> {
  const rows = (await db.execute(sql`
    update payments
       set status = 'berhasil', paid_at = coalesce(paid_at, now())
     where order_id = ${orderId} and method = 'cod' and status = 'menunggu'
    returning id
  `)) as unknown as { id: string }[];
  await db.execute(sql`
    update orders set financial_status = 'dibayar'
     where id = ${orderId} and financial_status <> 'dibayar'
       and exists (select 1 from payments p where p.order_id = orders.id and p.method = 'cod' and p.status = 'berhasil')
  `);
  return rows.map((r) => r.id);
}

/** Retired in SOM-6a (ADR 0023): read-only no-op; no new `ledger_entries` rows are written. */
export async function creditSalesForOrder(
  _db: Db,
  _orderId: string,
): Promise<void> {
  void _db;
  void _orderId;
}

/** Retired in SOM-6a (ADR 0023): read-only no-op; no new `ledger_entries` rows are written or released. */
export async function settleOrderLedger(
  _db: Db,
  _args: {
    storeId: string;
    orderId: string;
    status: string;
    prevStatus: string;
  },
): Promise<void> {
  void _db;
  void _args;
}
