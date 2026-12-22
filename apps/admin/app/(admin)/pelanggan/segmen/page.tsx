import { readGate } from "@/lib/read-gate";
import { getSegments } from "@/lib/data/segments";
import { SegmenClient } from "./segmen-client";

export const dynamic = "force-dynamic";

export default async function SegmenPage() {
  const denied = await readGate("customers:read");
  if (denied) return denied;
  const segments = await getSegments();
  return <SegmenClient segments={segments} />;
}
