import { readGate } from "@/lib/read-gate";
import { getAbandonedCarts, getCheckoutMetrics } from "@/lib/data/checkout";
import { KeranjangClient } from "./keranjang-client";

export const dynamic = "force-dynamic";

export default async function KeranjangDitinggalPage() {
  const denied = await readGate("customers:read");
  if (denied) return denied;
  const [carts, metrics] = await Promise.all([getAbandonedCarts(), getCheckoutMetrics()]);
  return <KeranjangClient carts={carts} metrics={metrics} />;
}
