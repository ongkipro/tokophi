import { readGate } from "@/lib/read-gate";
import { getWaTemplates } from "@/lib/data/crm";
import { TemplateClient } from "./template-client";

export const dynamic = "force-dynamic";

export default async function TemplatePage() {
  const denied = await readGate("customers:read");
  if (denied) return denied;
  const templates = await getWaTemplates();
  return <TemplateClient templates={templates} />;
}
