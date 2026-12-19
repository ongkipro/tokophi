"use server";
import { revalidatePath } from "next/cache";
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
