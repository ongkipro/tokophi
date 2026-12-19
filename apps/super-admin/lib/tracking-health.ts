/**
 * `/pelacakan` (Super Admin): the VERDICT for one store's server-side conversion channel. PURE.
 *
 * The seller sees the same counts for their own store in Pemasaran -> Pelacakan
 * (`apps/admin/lib/data/tracking.ts`); this is the cross-store view an operator needs to answer
 * "is the queue moving, and whose token is broken?". Same window (7 days) and the same rule for
 * rows held for payment, so the two screens cannot disagree about one store.
 */
export type TrackingHealthRow = {
  storeId: string;
  storeName: string;
  channel: "meta" | "google" | "tiktok";
  /** Browser pixel switched on by the seller. */
  browser: boolean;
  /** Server-side events (CAPI / Measurement Protocol / Events API) switched on. */
  server: boolean;
  succeeded: number;
  /** queued + processing, due now. Excludes rows parked until a prepaid order is paid. */
  queued: number;
  /** Parked until the order is paid: not a fault, not a backlog. */
  held: number;
  failed: number;
  deadLetter: number;
  lastDeliveredAt: Date | null;
  lastErrorCode: string | null;
};

export const TRACKING_CHANNEL_LABEL: Record<TrackingHealthRow["channel"], string> = {
  meta: "Meta",
  google: "Google",
  tiktok: "TikTok",
};

export type TrackingVerdict = "attention" | "retrying" | "healthy" | "idle" | "browser_only";

/**
 * Worst news first. `dead_letter` is a delivery that will never be retried on its own, so one of
 * them outranks any number of successes. A channel with server events on and no rows is `idle`, not
 * healthy: nothing was measured.
 */
export function trackingVerdict(r: Pick<TrackingHealthRow, "server" | "succeeded" | "queued" | "failed" | "deadLetter">): TrackingVerdict {
  if (r.deadLetter > 0) return "attention";
  if (r.failed > 0) return "retrying";
  if (r.succeeded > 0 || r.queued > 0) return "healthy";
  return r.server ? "idle" : "browser_only";
}

export const TRACKING_VERDICT_LABEL: Record<TrackingVerdict, string> = {
  attention: "Perlu perhatian",
  retrying: "Sedang dicoba ulang",
  healthy: "Sehat",
  idle: "Belum ada kiriman",
  browser_only: "Hanya pixel browser",
};

const ORDER: TrackingVerdict[] = ["attention", "retrying", "idle", "healthy", "browser_only"];

/** Problems on top, then by store name: the operator reads the first rows and stops. */
export function sortTrackingHealth<T extends TrackingHealthRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    ORDER.indexOf(trackingVerdict(a)) - ORDER.indexOf(trackingVerdict(b))
    || a.storeName.localeCompare(b.storeName, "id")
    || a.channel.localeCompare(b.channel));
}
