import { schema } from "@tokophi/db";
import type { db as adminDb } from "@tokophi/db";
import { and, eq, ne, notInArray, sql } from "drizzle-orm";
import { IDR } from "@tokophi/lib/format";
import { queueOrderEmail } from "@/lib/order-email-queue";
import { applyOrderStatusChange } from "@/lib/order-status";
import type { PluginCallbackOutcome } from "@/lib/plugins/registry";

type SettledOutcome = Extract<PluginCallbackOutcome, { kind: "settled" }>;
type Db = Pick<typeof adminDb, "transaction">;

export type PluginSettlementResult =
  | { settled: true; paid: true; orderId: string; orderNumber: string }
  | { settled: true; paid: false; orderId: string; orderNumber: string }
  | { settled: false; paid: false; reason: string };

/**
 * Core settlement writer for payment plugin webhooks (SOM-4 / ADR 0021 §2.7 + ADR 0023).
 *
 * Plugins NEVER write `orders` or `payments` directly; they authenticate and parse the webhook into
 * a `PluginCallbackOutcome` and hand it here. Runs atomically under the order row lock:
 *   · `paid`            → CAS `payments` (`status != 'berhasil' → 'berhasil'`), `orders.financial_status = 'dibayar'`,
 *                         `baru → diproses` via `applyOrderStatusChange`, audit row, ZERO `ledger_entries`
 *                         (money goes directly to the seller's own gateway account).
 *   · `expired`/`failed`→ CAS `payments` (`status = 'menunggu' → 'gagal'`), never downgrading `berhasil`.
 */
export async function settlePluginPaymentCallback(
  db: Db,
  pluginId: string,
  outcome: SettledOutcome,
  opts?: { sourceLabel?: string },
): Promise<PluginSettlementResult> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: schema.orders.id,
        number: schema.orders.number,
        status: schema.orders.status,
      })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.storeId, outcome.storeId),
          eq(schema.orders.number, outcome.orderNumber),
        ),
      )
      .for("update")
      .limit(1);

    if (!order) {
      return { settled: false, paid: false, reason: "order_not_found" };
    }

    if (outcome.outcome === "paid") {
      const [paid] = await tx
        .update(schema.payments)
        .set({
          status: "berhasil",
          paidAt: sql`coalesce(${schema.payments.paidAt}, now())`,
          ...(outcome.externalId
            ? { trxId: sql`coalesce(${schema.payments.trxId}, ${outcome.externalId})` }
            : {}),
        })
        .where(
          and(
            eq(schema.payments.storeId, outcome.storeId),
            eq(schema.payments.orderId, order.id),
            eq(schema.payments.provider, pluginId),
            eq(schema.payments.reffId, outcome.reffId),
            ne(schema.payments.status, "berhasil"),
          ),
        )
        .returning({
          id: schema.payments.id,
          amountIdr: schema.payments.amountIdr,
          total: schema.payments.total,
        });

      if (!paid) {
        return { settled: false, paid: false, reason: "already_paid" };
      }

      if (order.status !== "batal" && order.status !== "retur") {
        await tx
          .update(schema.orders)
          .set({ financialStatus: "dibayar" })
          .where(
            and(
              eq(schema.orders.id, order.id),
              eq(schema.orders.storeId, outcome.storeId),
              notInArray(schema.orders.status, ["batal", "retur"]),
            ),
          );

        if (order.status === "baru") {
          await applyOrderStatusChange(
            tx as unknown as Parameters<typeof applyOrderStatusChange>[0],
            {
              storeId: outcome.storeId,
              order: { id: order.id, status: "baru" },
              status: "diproses",
            },
          );
        }
        await queueOrderEmail(tx, { storeId: outcome.storeId, orderId: order.id, kind: "dibayar" });
      }

      const paidAmount =
        Number(paid.total ?? 0) > 0 ? Number(paid.total) : Number(paid.amountIdr);
      const via = opts?.sourceLabel ?? "callback";
      await tx.insert(schema.platformActivity).values({
        kind: "admin",
        storeId: outcome.storeId,
        text: `Pembayaran ${pluginId} pesanan #${order.number} (${IDR(paidAmount)}) diterima via ${via}`,
      });

      return { settled: true, paid: true, orderId: order.id, orderNumber: order.number };
    }

    // `expired` / `failed`: never downgrade an already-paid payment.
    const [failed] = await tx
      .update(schema.payments)
      .set({ status: "gagal" })
      .where(
        and(
          eq(schema.payments.storeId, outcome.storeId),
          eq(schema.payments.orderId, order.id),
          eq(schema.payments.provider, pluginId),
          eq(schema.payments.reffId, outcome.reffId),
          eq(schema.payments.status, "menunggu"),
        ),
      )
      .returning({ id: schema.payments.id });

    if (!failed) {
      return { settled: false, paid: false, reason: "not_pending" };
    }
    return { settled: true, paid: false, orderId: order.id, orderNumber: order.number };
  });
}
