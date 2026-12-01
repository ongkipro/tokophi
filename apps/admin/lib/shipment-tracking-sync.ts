import "server-only";
import { db, schema } from "@tokophi/db";
import { and, eq, like, sql } from "drizzle-orm";
import { normalizeSortingCode } from "@tokophi/lib/couriers";
import { applyOrderStatusChange, type OrderStatus } from "./order-status";
import { decideCancelReconcile, type CancelVendorReply } from "./cancel-reconcile";

// ─────────────────────────────────────────────────────────────────────────────
// Provider-neutral shipment tracking → order state sync (extracted in SOM-9).
//
// The ONE place that turns a verified courier tracking pull into order state.
// Status follows the COURIER forward-only (`RANK`) inside ONE row-locked
// transaction (`FOR UPDATE`) so concurrent polling and manual actions serialise
// cleanly without holding locks across network calls.
// ─────────────────────────────────────────────────────────────────────────────

export type ShipmentOutcome = "booked" | "shipped" | "delivered" | "returned" | "canceled" | "problem";

const OUTCOME_STATUS: Record<ShipmentOutcome, OrderStatus | null> = {
  booked: "diproses",
  shipped: "dikirim",
  delivered: "selesai",
  returned: "retur",
  canceled: "batal",
  problem: null,
};

const RANK: Record<OrderStatus, number> = { baru: 0, diproses: 1, dikirim: 2, selesai: 3, retur: 4, batal: 4 };

export type SyncTrackingResult = { ok: boolean; changed: string[]; error?: string };

/**
 * Apply ONE verified tracking update to ONE order inside a row-locked transaction (`FOR UPDATE`).
 * Callers MUST finish all HTTP tracking calls BEFORE invoking this function.
 */
export async function syncOrderFromTracking(
  orderNumber: string,
  outcome: ShipmentOutcome | null,
  awb?: string | null,
  problemNote?: string | null,
  cancelReply?: CancelVendorReply,
  sortingCode?: string | null,
  expect?: { mgOrderId: string | null },
): Promise<SyncTrackingResult> {
  const code = normalizeSortingCode(sortingCode);
  const changed: string[] = [];
  let found = true;
  await db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: schema.orders.id,
        storeId: schema.orders.storeId,
        status: schema.orders.status,
        awb: schema.orders.awb,
        sortingCode: schema.orders.sortingCode,
        problemAt: schema.orders.problemAt,
        mgOrderId: schema.orders.mgOrderId,
      })
      .from(schema.orders)
      .where(eq(schema.orders.number, orderNumber))
      .for("update")
      .limit(1);
    if (!order) {
      found = false;
      return;
    }
    if (expect && order.mgOrderId !== expect.mgOrderId) return;

    const [pendingCancel] = await tx
      .select({ id: schema.shipmentBookings.id })
      .from(schema.shipmentBookings)
      .where(
        and(
          eq(schema.shipmentBookings.orderId, order.id),
          eq(schema.shipmentBookings.status, "cancellation_requested"),
        ),
      )
      .limit(1);
    if (pendingCancel) {
      const decision = decideCancelReconcile(cancelReply ?? { kind: "tracked", outcome });
      if (decision.action === "void") {
        await tx
          .update(schema.shipmentBookings)
          .set({
            status: "voided",
            voidedAt: new Date(),
            failureNote: "Kurir mengonfirmasi pembatalan. Pesanan bisa dibooking ulang.",
          })
          .where(eq(schema.shipmentBookings.id, pendingCancel.id));
        await tx
          .update(schema.orders)
          .set({
            awb: null,
            kaOrderId: null,
            sortingCode: null,
            problemAt: null,
            problemNote: null,
            mgOrderId: null,
            mgOrderCode: null,
            mgBatchId: null,
            mgIsPaid: null,
            mgCourier: null,
          })
          .where(eq(schema.orders.id, order.id));
        changed.push("cancel:voided");
        if (order.status === "dikirim") {
          const result = await applyOrderStatusChange(
            tx as unknown as Parameters<typeof applyOrderStatusChange>[0],
            { storeId: order.storeId, order: { id: order.id, status: "dikirim" }, status: "diproses" },
          );
          if (result.applied) changed.push("status:dikirim→diproses");
        }
        return;
      }
      if (decision.action === "attention") {
        await tx
          .update(schema.orders)
          .set({ problemAt: order.problemAt ?? new Date(), problemNote: decision.note })
          .where(eq(schema.orders.id, order.id));
        changed.push("cancel:attention");
        return;
      }
      if (decision.action === "revert") {
        await tx
          .update(schema.shipmentBookings)
          .set({ status: "accepted", failureNote: decision.note })
          .where(eq(schema.shipmentBookings.id, pendingCancel.id));
        changed.push("cancel:reverted");
      }
    }

    if (awb && awb !== order.awb) {
      await tx.update(schema.orders).set({ awb, sortingCode: code }).where(eq(schema.orders.id, order.id));
      changed.push(`awb:${awb}`);
      if (code) changed.push(`sorting:${code}`);
    } else if (code && code !== order.sortingCode && (awb ?? order.awb)) {
      await tx.update(schema.orders).set({ sortingCode: code }).where(eq(schema.orders.id, order.id));
      changed.push(`sorting:${code}`);
    }

    if (outcome === "problem") {
      await tx
        .update(schema.orders)
        .set({
          problemAt: order.problemAt ?? new Date(),
          problemNote: problemNote ?? "Kurir melaporkan kendala pengiriman.",
        })
        .where(eq(schema.orders.id, order.id));
      if (!order.problemAt) changed.push("problem:set");
    } else if (outcome && order.problemAt) {
      await tx
        .update(schema.orders)
        .set({ problemAt: null, problemNote: null })
        .where(eq(schema.orders.id, order.id));
      changed.push("problem:cleared");
    }

    const cur = order.status as OrderStatus;
    const target = outcome ? OUTCOME_STATUS[outcome] : null;
    if (target && RANK[target] > RANK[cur]) {
      const result = await applyOrderStatusChange(
        tx as unknown as Parameters<typeof applyOrderStatusChange>[0],
        {
          storeId: order.storeId,
          order: { id: order.id, status: cur },
          status: target,
        },
      );
      if (result.applied) changed.push(`status:${cur}→${target}`);
    }
  });
  if (!found) return { ok: false, changed: [], error: `order ${orderNumber} not found` };
  return { ok: true, changed };
}

export const TRACKING_REJECTION_MARK = "menolak permintaan pelacakan secara permanen";

export async function clearStaleTrackingRejection(orderNumber: string): Promise<boolean> {
  const rows = await db
    .update(schema.orders)
    .set({ problemAt: null, problemNote: null })
    .where(
      and(
        eq(schema.orders.number, orderNumber),
        sql`${schema.orders.problemAt} is not null`,
        like(schema.orders.problemNote, `%${TRACKING_REJECTION_MARK}%`),
      ),
    )
    .returning({ id: schema.orders.id });
  return rows.length > 0;
}
