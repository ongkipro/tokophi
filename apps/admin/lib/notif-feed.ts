// Pure model of the Seller notification feed: types, the "what is new since the last poll" diff, and
// the per-device read state. No React, no DB, no browser API, so it is tested directly
// (`notif-feed.test.ts`).

/** `order` = a buyer placed an order (an EVENT). Every other kind is a standing TASK with a count. */
export type NotifKind = "order" | "payment" | "shipping" | "stock" | "affiliate" | "review" | "ticket" | "courier";

export type Notif = {
  /** Stable for an event (`order-PHI-4517`); for a task it carries the count (`shipping-25`), so a
   *  changed count is a new id and shows as unread again. */
  id: string;
  kind: NotifKind;
  title: string;
  sub: string;
  href: string;
  /** ISO time for an event; null for a standing task (it has no single moment). */
  at: string | null;
  /** Tasks only: how many are waiting. */
  count?: number;
};

export type NotifFeed = { items: Notif[] };

export const isOrderEvent = (n: Notif) => n.kind === "order";

/**
 * What a poll should announce, comparing the previous feed with the new one.
 *
 * - `newOrders`: order events whose id was not in the previous feed.
 * - `raised`: tasks whose count went UP (a new task counts as raised from 0). A count that fell is the
 *   seller clearing work and must stay silent.
 *
 * `prev === null` is the first load of the page: nothing is announced, or every open of the panel
 * would ring for orders the seller has already seen.
 */
export function diffFeed(prev: NotifFeed | null, next: NotifFeed): { newOrders: Notif[]; raised: Notif[] } {
  if (!prev) return { newOrders: [], raised: [] };
  const prevIds = new Set(prev.items.map((n) => n.id));
  const prevCount = new Map(prev.items.filter((n) => !isOrderEvent(n)).map((n) => [n.kind, n.count ?? 0]));
  const newOrders = next.items.filter((n) => isOrderEvent(n) && !prevIds.has(n.id));
  const raised = next.items.filter((n) => !isOrderEvent(n) && (n.count ?? 0) > (prevCount.get(n.kind) ?? 0));
  return { newOrders, raised };
}

/** Which sound a poll plays: an incoming order outranks everything else; silence when nothing rose. */
export function soundFor(d: { newOrders: Notif[]; raised: Notif[] }): "order" | "other" | null {
  if (d.newOrders.length) return "order";
  if (d.raised.length) return "other";
  return null;
}

// ── per-device read state ──────────────────────────────────────────────────────────────────────────
// lazy: read state lives in localStorage, per device and per store. Ceiling: it does not follow the
// seller to another device. Upgrade: a `notification_reads` table keyed by store_user.
const MAX_READ = 300;

export function parseRead(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(-MAX_READ) : [];
  } catch {
    return [];
  }
}

/** Adds ids to the read list, newest last, capped so the stored value cannot grow without bound. */
export function markRead(read: string[], ids: string[]): string[] {
  const set = new Set(read);
  for (const id of ids) set.add(id);
  return Array.from(set).slice(-MAX_READ);
}

export const unreadOf = (items: Notif[], read: string[]) => {
  const set = new Set(read);
  return items.filter((n) => !set.has(n.id));
};

// ── sound preferences (per device) ─────────────────────────────────────────────────────────────────
export type SoundPrefs = { order: boolean; other: boolean; volume: number };
export const DEFAULT_SOUND: SoundPrefs = { order: true, other: true, volume: 0.6 };

export function parseSound(raw: string | null): SoundPrefs {
  if (!raw) return DEFAULT_SOUND;
  try {
    const v = JSON.parse(raw) as Partial<SoundPrefs>;
    const volume = typeof v.volume === "number" && Number.isFinite(v.volume) ? Math.min(1, Math.max(0, v.volume)) : DEFAULT_SOUND.volume;
    return { order: v.order !== false, other: v.other !== false, volume };
  } catch {
    return DEFAULT_SOUND;
  }
}
