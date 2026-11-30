"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireCapability } from "@/lib/rbac";
import { withTenant } from "@/lib/tenant";
import { releasePurchase } from "@/lib/tracking-events";
import { runOrderCreated } from "@/lib/plugins/registry";
import {
  markTransferPaidInTenant,
  type MarkTransferPaidResult,
} from "@/lib/transfer-payment";

/**
 * SOM-1b (ADR 0023): Seller confirms receipt of a manual bank transfer ("Tandai lunas").
 * Gated by `orders:write`; runs atomically inside `withTenant`, then releases the held
 * Purchase conversion event (idempotent) and wakes first-party order plugins (e.g. Kelola).
 */
export async function markTransferPaid(
  orderId: string,
): Promise<MarkTransferPaidResult> {
  const session = await requireCapability("orders:write");
  const number = orderId.replace(/^#/, "").trim();
  const res = await withTenant(session.storeId, (db) =>
    markTransferPaidInTenant(db, {
      storeId: session.storeId,
      orderNumber: number,
      actorEmail: session.email,
    }),
  );

  if (res.ok) {
    try {
      await releasePurchase(session.storeId, res.orderId);
    } catch (err) {
      console.error("[transfer-payment] releasePurchase failed for", res.orderNumber, err);
    }
    try {
      after(() => runOrderCreated(session.storeId, res.orderId));
    } catch (err) {
      console.error("[transfer-payment] plugin hook not scheduled for", res.orderNumber, err);
    }
    revalidatePath("/");
    revalidatePath("/pesanan");
    revalidatePath(`/pesanan/${res.orderNumber}`);
  }

  return res;
}
