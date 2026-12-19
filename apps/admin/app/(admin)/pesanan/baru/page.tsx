import { getSellableVariants } from "@/lib/data/manual-order";
import { ManualOrderClient } from "./manual-order-client";

export const dynamic = "force-dynamic";

export default async function BuatPesananPage() {
  return <ManualOrderClient variants={await getSellableVariants()} />;
}
