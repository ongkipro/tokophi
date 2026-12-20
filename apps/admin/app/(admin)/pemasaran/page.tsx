import { getAdChannels } from "@/lib/data/marketing";
import { getFeedStatus } from "@/lib/data/feed";
import { getEngineSummary, getTrackingStatus } from "@/lib/data/tracking";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/rbac-policy";
import { PemasaranClient } from "./pemasaran-client";

export const dynamic = "force-dynamic";

// The overview carries NO credential: platform cards, the ad catalog feed and attributed sales are
// open to every role. Each platform's configuration (pixel id, server token presence, delivery
// errors) lives on its own Kelola page, `/pemasaran/[platform]`, which gates its READ on
// `integrations:write` (owner + advertiser) — ADR 0012 §7 puts the capability in the chain, not just
// store membership.
export default async function PemasaranPage() {
  // The engine summary is delivery diagnostics — the same class as the Kelola page's health panel —
  // so it is read only for `integrations:write`; every other role gets the page without it.
  const session = await getSession();
  const mayReadEngine = !!session && can(session.role, "integrations:write");
  const [channels, feed, status, engine] = await Promise.all([
    getAdChannels(),
    getFeedStatus(),
    // Ungated on purpose — "is a pixel connected?" is not a credential, and deriving the badge from the
    // GATED config is what told every non-owner role that a live pixel was "Belum terhubung".
    getTrackingStatus(),
    mayReadEngine ? getEngineSummary() : Promise.resolve(null),
  ]);
  return <PemasaranClient channels={channels} feed={feed} status={status} engine={engine} />;
}
