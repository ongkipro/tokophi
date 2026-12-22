import { readGate } from "@/lib/read-gate";
import { getSellableVariants } from "@/lib/data/manual-order";
import { ManualOrderClient } from "./manual-order-client";

export const dynamic = "force-dynamic";

export default async function BuatPesananPage() {
  const denied = await readGate("orders:read");
  if (denied) return denied;
  return <ManualOrderClient variants={await getSellableVariants()} />;
}
