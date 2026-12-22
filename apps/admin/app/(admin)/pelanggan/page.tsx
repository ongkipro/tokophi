import { readGate } from "@/lib/read-gate";
import { countCustomers, getCustomers } from "@/lib/data/customers";
import { getRuledSegment, segmentWhere } from "@/lib/data/segments";
import { describeRule } from "@/lib/segment-rule";
import { PelangganClient } from "./pelanggan-client";

export const dynamic = "force-dynamic";

export default async function PelangganPage({ searchParams }: { searchParams: Promise<{ segmen?: string | string[] }> }) {
  const denied = await readGate("customers:read");
  if (denied) return denied;
  const { segmen } = await searchParams;
  const segment = await getRuledSegment(typeof segmen === "string" ? segmen : undefined);
  const where = segment ? segmentWhere(segment.rule) : undefined;
  const [customers, total] = await Promise.all([getCustomers({ where }), countCustomers(where)]);
  return <PelangganClient customers={customers} total={total} segment={segment && { id: segment.id, name: segment.name, rule: describeRule(segment.rule).join(" · ") }} />;
}
