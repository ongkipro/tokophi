import { getAdChannels } from "@/lib/data/marketing";
import { getFeedStatus } from "@/lib/data/feed";
import { getTrackingStatus } from "@/lib/data/tracking";
import { PemasaranClient } from "./pemasaran-client";

export const dynamic = "force-dynamic";

// The overview carries NO credential: platform cards, the ad catalog feed and attributed sales are
// open to every role. Each platform's configuration (pixel id, server token presence, delivery
// errors) lives on its own Kelola page, `/pemasaran/[platform]`, which gates its READ on
// `integrations:write` (owner + advertiser) — ADR 0012 §7 puts the capability in the chain, not just
// store membership.
export default async function PemasaranPage() {
  const [channels, feed, status] = await Promise.all([
    getAdChannels(),
    getFeedStatus(),
    // Ungated on purpose — "is a pixel connected?" is not a credential, and deriving the badge from the
    // GATED config is what told every non-owner role that a live pixel was "Belum terhubung".
    getTrackingStatus(),
  ]);
  return <PemasaranClient channels={channels} feed={feed} status={status} />;
}
