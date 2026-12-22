import { readGate } from "@/lib/read-gate";
import { getLeads, getWaTemplates } from "@/lib/data/crm";
import { PipelineClient } from "./pipeline-client";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  const denied = await readGate("customers:read");
  if (denied) return denied;
  const [leads, templates] = await Promise.all([getLeads(), getWaTemplates()]);
  return <PipelineClient leads={leads} templates={templates} />;
}
