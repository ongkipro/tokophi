import { countCustomers, getCustomers } from "@/lib/data/customers";
import { PelangganClient } from "./pelanggan-client";

export const dynamic = "force-dynamic";

export default async function PelangganPage() {
  const [customers, total] = await Promise.all([getCustomers(), countCustomers()]);
  return <PelangganClient customers={customers} total={total} />;
}
