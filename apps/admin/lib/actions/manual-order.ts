"use server";
import { db, schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { resolveArea, type Area } from "@/lib/data/areas";
import { getSellableVariants } from "@/lib/data/manual-order";
import { MAX_CART_ITEMS } from "@/lib/public-guard";
import { quoteShipping, shippingConfigured } from "@/lib/shipping-quote";
import { requireCapability } from "@/lib/rbac";
import { placeManualOrder, type ManualOrderInput, type ManualOrderResult } from "@/lib/manual-order";

/** Record an order by hand. The same capability as every other order write; pricing, stock and COD
 *  policy are decided by the order handler itself (see `lib/manual-order.ts`). */
export async function createManualOrder(input: ManualOrderInput): Promise<ManualOrderResult> {
  const { storeId } = await requireCapability("orders:write");
  const result = await placeManualOrder(storeId, input);
  if (result.ok) {
    revalidatePath("/pesanan");
    revalidatePath("/");
  }
  return result;
}

export type ManualOrderRate = { code: string; type: string; name: string; cost: number; etd: string; cod: boolean };

/** Kecamatan search for the destination. Gated: it can reach the shipping provider. */
export async function searchManualOrderAreas(q: string): Promise<Area[]> {
  await requireCapability("orders:write");
  const term = String(q ?? "").trim();
  return term.length < 3 || term.length > 80 ? [] : resolveArea(term);
}

/** The services and prices for this cart and destination, from the one quote producer. Display
 *  only: the order handler quotes again and refuses a service that is no longer offered. */
export async function quoteManualOrder(input: {
  destId: number;
  items: { handle: string; variant: string; qty: number }[];
  cod: boolean;
}): Promise<{ ok: true; rates: ManualOrderRate[]; codEnabled: boolean } | { ok: false; error: string }> {
  const { storeId } = await requireCapability("orders:write");
  if (!Number.isInteger(input.destId) || input.destId <= 0) return { ok: false, error: "Pilih kecamatan tujuan." };
  if (!input.items.length || input.items.length > MAX_CART_ITEMS) return { ok: false, error: "Tambahkan produk dulu." };
  if (!(await shippingConfigured())) return { ok: false, error: "Pengiriman belum dikonfigurasi." };
  // `stores` has no store_id: the WHERE on the session's id is the rule.
  const [store] = await db.select({ city: schema.stores.city }).from(schema.stores).where(eq(schema.stores.id, storeId));
  const items = input.items.map((i) => ({ handle: String(i.handle), variant: String(i.variant), qty: Math.max(1, Math.trunc(Number(i.qty)) || 1) }));
  // The COD amount the provider prices against is the goods value. The handler sends its own
  // server-priced subtotal; this preview sends the list-price one, never a client figure.
  const priced = await getSellableVariants();
  const itemValue = items.reduce((sum, i) => sum + (priced.find((v) => v.handle === i.handle && v.variant === i.variant)?.price ?? 0) * i.qty, 0);
  const q = await quoteShipping({
    storeId,
    storeCity: store?.city ?? null,
    destinationId: input.destId,
    items,
    itemValue,
    cod: input.cod === true,
  });
  if (!q.ok) return { ok: false, error: q.error };
  return {
    ok: true,
    codEnabled: q.codEnabled,
    rates: q.rates.map((r) => ({ code: r.code, type: r.type, name: r.name, cost: r.cost, etd: r.etd, cod: r.cod })),
  };
}
