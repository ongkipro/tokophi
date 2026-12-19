import { db, schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import { internalOrderContext, markInternalOrder } from "@/lib/internal-order";

// ORDER-MANUAL: an order the SELLER records by hand (a WhatsApp chat, a shop counter).
//
// It is written by the SAME handler as a storefront order, `POST /api/public/order`, entered through
// the inside door in `lib/internal-order.ts`. So the price still comes from `product_variants`, the
// ongkir is still re-quoted, stock is still locked and decremented, COD still passes `lib/cod.ts`,
// and the voucher limit is still enforced in its own UPDATE. Nothing here computes money.
//
// Differences the handler applies for this door, and only these:
//   · no shopper rate limit (the caller is past `requireCapability`)
//   · `orders.channel = 'other'` (no ad, no storefront visit)
//   · no conversion enqueued (the only IP and user agent here are the seller's)
//
// Payment is COD or bank transfer. A payment-plugin method answers with a pay page meant for the
// buyer's own browser, which a seller typing the order has no use for.

export type ManualOrderInput = {
  items: { handle: string; variant: string; qty: number }[];
  customer: { name: string; phone: string; email?: string };
  address: { alamat: string; kodepos: string; kelurahan?: string };
  /** District id picked from the area search. Kota and Provinsi are derived from it server-side. */
  destId: number;
  /** WHICH service was picked. Its price is re-quoted by the handler, never taken from here. */
  shipping: { service: string; serviceType: string };
  payment: "cod" | "transfer";
  discountCode?: string;
};

export type ManualOrderResult =
  | { ok: true; orderNumber: string; total: number }
  | { ok: false; error: string; field?: string };

const FAILED = "Pesanan tidak dapat dibuat. Coba lagi sebentar.";

export async function placeManualOrder(storeId: string, input: ManualOrderInput): Promise<ManualOrderResult> {
  if (input.payment !== "cod" && input.payment !== "transfer") {
    return { ok: false, error: "Pilih COD atau Transfer Bank.", field: "payment" };
  }
  // `stores` has no store_id, so RLS cannot scope it: the WHERE on the session's id is the rule.
  const [store] = await db.select({ slug: schema.stores.slug }).from(schema.stores).where(eq(schema.stores.id, storeId));
  if (!store) return { ok: false, error: "Toko tidak ditemukan." };

  const req = new Request("http://internal.invalid/api/public/order", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      storeSlug: store.slug,
      items: input.items.map((i) => ({ handle: i.handle, variant: i.variant, qty: i.qty })),
      customer: input.customer,
      address: input.address,
      shipping: { service: input.shipping.service, serviceType: input.shipping.serviceType, destId: input.destId },
      channelCode: input.payment,
      ...(input.discountCode?.trim() ? { discountCode: input.discountCode.trim() } : {}),
    }),
  });
  markInternalOrder(req, { source: "seller", storeId });
  // Without the mark this would be written as a PUBLIC order (conversion sent with the seller's IP).
  if (internalOrderContext(req)?.storeId !== storeId) return { ok: false, error: FAILED };

  // Loaded here, not at the top: the route module owns heavy imports the Pesanan list never needs.
  const { POST } = await import("@/app/api/public/order/route");
  const res = await POST(req);
  const out = (await res.json().catch(() => null)) as
    | { ok?: boolean; error?: string; field?: string; orderNumber?: string; total?: number }
    | null;
  if (!out?.ok || !out.orderNumber) return { ok: false, error: out?.error ?? FAILED, field: out?.field };
  return { ok: true, orderNumber: out.orderNumber, total: Number(out.total ?? 0) };
}
