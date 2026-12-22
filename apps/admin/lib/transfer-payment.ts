import { schema } from "@tokophi/db";
import type { TransferDestination } from "@tokophi/db/schema";
import { and, eq, notInArray } from "drizzle-orm";
import { IDR } from "@tokophi/lib/format";
import { applyOrderStatusChange } from "@/lib/order-status";
import { queueOrderEmail } from "@/lib/order-email-queue";
import type { Tx } from "@/lib/tenant";

export type MarkTransferPaidResult =
  | {
      ok: true;
      orderId: string;
      orderNumber: string;
      paymentId: string;
      amountIdr: number;
    }
  | {
      ok: false;
      code: "not_found" | "order_closed" | "already_paid" | "not_transfer";
      error: string;
    };

/**
 * SOM-1b (ADR 0023): mark a manual bank transfer order as paid inside one tenant transaction.
 *
 * Atomicity & double-click safety:
 *   1. Locks the `orders` row `FOR UPDATE` (scoped to `storeId`).
 *   2. Transitions `payments` `menunggu → berhasil` via ONE compare-and-swap UPDATE with `.returning()`.
 *      A concurrent second click blocks at (1), then sees 0 rows updated at (2) and returns `already_paid`.
 *   3. Updates `orders.financial_status = 'dibayar'`, advances `baru → diproses` through the ONE legal
 *      status writer (`applyOrderStatusChange`), and records an audit row naming the actor.
 *   4. Writes ZERO `ledger_entries` (the buyer transferred directly to the seller's bank account).
 */
export async function markTransferPaidInTenant(
  db: Tx,
  args: { storeId: string; orderNumber: string; actorEmail: string },
): Promise<MarkTransferPaidResult> {
  const number = args.orderNumber.replace(/^#/, "").trim();
  if (!number) {
    return { ok: false, code: "not_found", error: "Pesanan tidak ditemukan." };
  }

  const [order] = await db
    .select({
      id: schema.orders.id,
      number: schema.orders.number,
      status: schema.orders.status,
      financialStatus: schema.orders.financialStatus,
    })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.storeId, args.storeId),
        eq(schema.orders.number, number),
      ),
    )
    .for("update")
    .limit(1);

  if (!order) {
    return { ok: false, code: "not_found", error: "Pesanan tidak ditemukan." };
  }
  if (order.status === "batal" || order.status === "retur") {
    return {
      ok: false,
      code: "order_closed",
      error: "Pesanan sudah dibatalkan atau diretur.",
    };
  }

  const [paid] = await db
    .update(schema.payments)
    .set({ status: "berhasil", paidAt: new Date() })
    .where(
      and(
        eq(schema.payments.orderId, order.id),
        eq(schema.payments.storeId, args.storeId),
        eq(schema.payments.method, "transfer"),
        eq(schema.payments.status, "menunggu"),
      ),
    )
    .returning({
      id: schema.payments.id,
      amountIdr: schema.payments.amountIdr,
      transferDestination: schema.payments.transferDestination,
    });

  if (!paid) {
    const existing = await db
      .select({ status: schema.payments.status })
      .from(schema.payments)
      .where(
        and(
          eq(schema.payments.orderId, order.id),
          eq(schema.payments.storeId, args.storeId),
          eq(schema.payments.method, "transfer"),
        ),
      );
    if (existing.some((p) => p.status === "berhasil")) {
      return {
        ok: false,
        code: "already_paid",
        error: "Pembayaran transfer ini sudah ditandai lunas.",
      };
    }
    return {
      ok: false,
      code: "not_transfer",
      error: "Pesanan ini tidak memiliki tagihan transfer manual yang menunggu konfirmasi.",
    };
  }

  await db
    .update(schema.orders)
    .set({ financialStatus: "dibayar" })
    .where(
      and(
        eq(schema.orders.id, order.id),
        eq(schema.orders.storeId, args.storeId),
        notInArray(schema.orders.status, ["batal", "retur"]),
      ),
    );

  if (order.status === "baru") {
    await applyOrderStatusChange(
      db as unknown as Parameters<typeof applyOrderStatusChange>[0],
      {
        storeId: args.storeId,
        order: { id: order.id, status: "baru" },
        status: "diproses",
      },
    );
  }

  await queueOrderEmail(db, { storeId: args.storeId, orderId: order.id, kind: "dibayar" });

  const dest = paid.transferDestination as TransferDestination | null;
  const destNote = dest ? ` → ${dest.bank} ${dest.account}` : "";
  await db.insert(schema.platformActivity).values({
    kind: "admin",
    storeId: args.storeId,
    text: `Pembayaran transfer pesanan #${order.number} (${IDR(paid.amountIdr)}${destNote}) ditandai lunas oleh ${args.actorEmail}`,
  });

  return {
    ok: true,
    orderId: order.id,
    orderNumber: order.number,
    paymentId: paid.id,
    amountIdr: paid.amountIdr,
  };
}
