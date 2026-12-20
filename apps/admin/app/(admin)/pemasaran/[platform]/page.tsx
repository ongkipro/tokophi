import { notFound } from "next/navigation";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/rbac-policy";
import { getTrackingConfig, getTrackingHealth } from "@/lib/data/tracking";
import { isPlatformSlug } from "../platforms";
import { PlatformSettings } from "./platform-settings";

export const dynamic = "force-dynamic";

// Pemasaran → <platform> → Kelola: ONE ad platform's configuration (owner 2026-12-20: "pisah …
// secara config"). The pixel id, whether a server token is stored and the last provider error are
// store-level integration configuration, so the READ is gated on `integrations:write` (owner + advertiser),
// here, not only on the controls — hiding a button is not access control. Every write re-checks the
// capability in `lib/actions/tracking.ts`.
export default async function PemasaranPlatformPage({ params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  if (!isPlatformSlug(platform)) notFound();
  const session = await getSession();
  const mayRead = !!session && can(session.role, "integrations:write");
  if (!mayRead) return <PlatformSettings platform={platform} cfg={null} health={null} />;
  const [configs, health] = await Promise.all([getTrackingConfig(), getTrackingHealth()]);
  const cfg = configs.find((c) => c.channel === platform);
  if (!cfg) notFound();
  return <PlatformSettings platform={platform} cfg={cfg} health={health[platform] ?? null} />;
}
