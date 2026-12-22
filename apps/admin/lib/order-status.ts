import { schema } from "@tokophi/db";
import { and, eq, sql } from "drizzle-orm";
import { collectCodOnDelivery, type Db } from "./ledger-credit";
import { onOrderStatusForAffiliate } from "./affiliate-attribution";
import { defaultInventoryLevelId } from "./inventory-location";
import { forgetShippedEmail, queueOrderEmail } from "./order-email-queue";
import type { OrderStatusRefusal } from "./order-status-refusal";

export type OrderStatus = "baru" | "diproses" | "dikirim" | "selesai" | "batal" | "retur";

/**
 * "This order's status is no longer a SHIPMENT's to move" — `selesai`, `batal`, `retur`. Deliberately
 * WIDER than `applyOrderStatusChange`'s terminal guard (which must keep `selesai → retur` legal); the
 * full reasoning is the note above its use in `actions/shipping.ts`. Lives here, not in that
 * `"use server"` file, because a server-action module can export only async functions and both
 * shipping providers' booking paths need the one definition (SHIP-MENGANTAR).
 */
export const shipmentLocked = (status: string | null | undefined): boolean => status === "selesai" || status === "batal" || status === "retur";

// A DISCRIMINATED union, not `{ applied: boolean; reason?: string }`. `reason` used to be a free
// string, so a caller could neither exhaust it nor turn it into a message — which is part of why the
// merchant-facing caller ignored the whole result. The refusals and their wording live in the pure
// `order-status-refusal.ts` (no db import) so client components can read them too.
export type OrderStatusChangeResult =
  | { applied: true; reason?: undefined }
  | { applied: false; reason: OrderStatusRefusal };
export type OrderStatusChangeArgs = {
  storeId: string;
  order: { id: string; status: OrderStatus };
  status: OrderStatus;
  returnReason?: string;
};

// The order state machine — inventory + payments + ledger — minus the auth/tenant wrapper, so it is
// callable with a `db`/`tx` and can be exercised against a real Postgres. `setOrderStatus` (the server
// action in actions/orders.ts) does requireCapability + withTenant + the order lookup, then calls this
// INSIDE the tenant transaction. Same seam as `settleOrderLedger`.
//
// Call with the order's CURRENT status as `order.status` (read BEFORE this runs) — the guard below
// depends on it, and the row is updated to the new status here.
export async function applyOrderStatusChange(
  db: Db,
  args: OrderStatusChangeArgs,
): Promise<OrderStatusChangeResult> {
  const { storeId, order, status, returnReason } = args;

  // Idempotent + terminal-safe. A repeat or concurrent call with the SAME status is a no-op, and a
  // TERMINAL order (batal/retur) accepts no further transition. This is what stops:
  //   · batal↔retur — each restores stock, so allowing the second would double-restore (phantom stock)
  //   · batal/retur → active — reactivating a cancelled order whose stock was already put back, giving
  //     an active order with nothing decremented (oversell)
  // The FOR UPDATE lock in setOrderStatus serializes concurrent calls, so the second one reads the
  // already-updated status and lands on one of these guards instead of re-running the restore.
  if (order.status === status) return { applied: false, reason: "status-unchanged" };
  if (order.status === "batal" || order.status === "retur")
    return { applied: false, reason: "terminal-order" };

  // ── AND THE TRANSITION ITSELF MUST BE ONE WE ALLOW ──────────────────────────────────────────────
  //
  // The two guards above refuse a REPEAT and refuse leaving a terminal state. They do not say which
  // moves are legal, so everything else was permitted — including two that cost money out of
  // `selesai`, which is settled but deliberately NOT terminal (so a return can still be recorded):
  //   · `selesai → batal` restores stock AND claws back an `available` sale on a delivered COD order
  //     whose cash the merchant is holding.
  //   · `selesai → dikirim` silently un-completes a settled order.
  // `setOrderStatus` is a "use server" action taking `status` straight from the client with no
  // runtime check, so the UI hiding these is not the boundary — this is.
  const ALLOWED: Record<string, string[]> = {
    baru: ["diproses", "dikirim", "batal"],
    // Tracking can skip pickup/in-transit events, so a courier-confirmed delivery or return may be
    // the first update after booking. Those outcomes must still run COD collection/ledger or restore.
    diproses: ["dikirim", "selesai", "batal", "retur"],
    // `diproses` = the shipment was VOIDED and the order needs (re)booking. `cancelShipment` routes
    // through here, and this transition was missing — so voiding a shipment on a `dikirim` order
    // silently did nothing: the AWB and courier were cleared while the status stayed "Dikirim", which
    // is the exact stuck state `actions/shipping.ts` says it was written to prevent (with `kaOrderId`
    // now null, the tracking poller can never move it either). It moves no stock, fails no payment and
    // books no money — `restores` is batal|retur only and `settleOrderLedger` matches none of its
    // branches for `diproses`. Found by a ledger test that had been silently dead since migration 0081.
    dikirim: ["selesai", "batal", "retur", "diproses"],
    // Settled, but a parcel can still come back. `retur` is the ONLY way out, and it carries its own
    // claw-back that reverses the sale correctly.
    selesai: ["retur"],
  };
  if (!ALLOWED[order.status]?.includes(status))
    return { applied: false, reason: "transition-not-allowed" };

  // Cancelling OR returning a live order → put the stock back. `batal` never shipped; `retur` shipped
  // and came back — but in BOTH cases the goods are on the merchant's shelf again, so both must restore
  // inventory. Missing the `retur` case would quietly shrink real stock on every refused COD parcel.
  // (The same-status / terminal guards above already ensure we only reach here on the FIRST transition
  // into batal/retur, so this can't double-restore.)
  const restores = status === "batal" || status === "retur";
  if (restores) {
    const lines = await db
      .select({ variantId: schema.orderLineItems.variantId, qty: schema.orderLineItems.qty })
      .from(schema.orderLineItems)
      .where(eq(schema.orderLineItems.orderId, order.id));
    for (const l of lines) {
      if (!l.variantId) continue;
      // Restore to ONE row (the default location), mirroring the create-path decrement — a bare
      // `where variant_id = X` adds qty to EVERY location row, inflating stock N× under multi-location.
      //
      // 🔴 The `storeId` argument IS THE TENANT BOUNDARY — the CHILD-TABLE RULE (AGENTS.md) — and
      // this path is why the helper takes it rather than reading it from a session: `ka-tracking.ts`
      // reaches here on the OWNER connection, where RLS is off entirely. See
      // `lib/inventory-location.ts`. (This used to be hand-written SQL here, and it was the ONLY one
      // of the expression's five copies that carried the filter at all.)
      const invId = await defaultInventoryLevelId(db, l.variantId, storeId);
      if (invId)
        await db
          .update(schema.inventoryLevels)
          .set({ available: sql`${schema.inventoryLevels.available} + ${l.qty}` })
          .where(eq(schema.inventoryLevels.id, invId));
    }

    // fail any still-pending payment so a cancelled/returned order can't be marked paid later. For a
    // refused COD parcel this is the whole point: the cash was never collected.
    await db
      .update(schema.payments)
      .set({ status: "gagal" })
      .where(and(eq(schema.payments.orderId, order.id), eq(schema.payments.status, "menunggu")));
    // SOM-6a (ADR 0023): TokoΦ no longer holds buyer order funds or writes platform `refunds` rows.
    // Any refund for a paid order is handled directly by the seller outside the platform ledger.
  }

  await db
    .update(schema.orders)
    .set(
      status === "retur"
        ? { status, returnedAt: new Date(), returnReason: returnReason?.trim() || "Pembeli menolak paket" }
        : { status },
    )
    .where(eq(schema.orders.id, order.id));

  // SOM-6a (ADR 0023): ledger credits and claw-backs are retired (read-only history). Delivered COD
  // orders still flip `payments.status = 'berhasil'` and `orders.financial_status = 'dibayar'`.
  if (status === "selesai") {
    await collectCodOnDelivery(db, order.id);
  }
  // Affiliate commission (0125, F-A7): voided with the order, or its hold window started — same txn.
  await onOrderStatusForAffiliate(db, { storeId, orderId: order.id, status });
  // Order email (0149): queued in this txn, sent later by the cron. A voided shipment forgets its announcement.
  if (status === "dikirim" || status === "batal") await queueOrderEmail(db, { storeId, orderId: order.id, kind: status });
  else if (order.status === "dikirim" && status === "diproses") await forgetShippedEmail(db, { storeId, orderId: order.id });

  return { applied: true };
}
