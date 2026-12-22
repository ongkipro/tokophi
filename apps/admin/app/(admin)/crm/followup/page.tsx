import { readGate } from "@/lib/read-gate";
import { getFollowups, getWaTemplates } from "@/lib/data/crm";
import { FollowupClient } from "./followup-client";

export const dynamic = "force-dynamic";

export default async function FollowupPage() {
  const denied = await readGate("customers:read");
  if (denied) return denied;
  const [followups, templates] = await Promise.all([getFollowups(), getWaTemplates()]);
  return <FollowupClient followups={followups} templates={templates} />;
}
