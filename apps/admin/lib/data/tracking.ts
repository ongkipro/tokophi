import "server-only";
import { schema } from "@tokophi/db";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import { decryptSecret, secretScope } from "@/lib/crypto";
import { and, desc, gte, isNotNull, sql } from "drizzle-orm";
import { adsCredentials } from "@/lib/google-ads-server";
import { ADS_EVENT as ADS_EVENT_NAME, ENGINE_KEYS, ENGINE_ORDER, type EngineKey } from "@/lib/engine-keys";

// Read the store's marketing-pixel / conversion-tracking config for the Pemasaran → Pelacakan setup.
// The CAPI token ciphertext is NEVER returned to the client — the UI only needs to know whether one is
// stored (`capiConfigured`), so a merchant can tell "a token is saved" without the secret leaving the
// server. (ADR 0012 §9.2: merchant UI reads MUST exclude token ciphertext.)
export type TrackingChannelKey = "meta" | "google" | "tiktok";

export type TrackingConfig = {
  channel: TrackingChannelKey;
  enabled: boolean;
  pixelId: string;
  capiEnabled: boolean;
  /** true = a CAPI token is stored (its value is never sent to the client). */
  capiConfigured: boolean;
  testEventCode: string;
  /** Google Ads conversion destination, `AW-123456789/AbC-D_efGh`. Empty = Google Ads not wired. */
  adsSendTo: string;
  /** Seller Google Tag Manager container, `GTM-XXXX` (google row only, 0140). Empty = none. */
  gtmContainerId: string;
  /** Google Ads server delivery (0141, google row only): customer id + conversion action id. Empty = off. */
  adsCustomerId: string;
  adsConversionActionId: string;
};

const KEYS: TrackingChannelKey[] = ["meta", "google", "tiktok"];

/** What a role without `integrations:write` sees: the three cards, empty. No ids, no token presence. */
export const emptyTrackingConfig = (): TrackingConfig[] => KEYS.map(empty);

function empty(channel: TrackingChannelKey): TrackingConfig {
  return { channel, enabled: false, pixelId: "", capiEnabled: false, capiConfigured: false, testEventCode: "", adsSendTo: "", gtmContainerId: "", adsCustomerId: "", adsConversionActionId: "" };
}

/**
 * Is this channel actually tracking? Two booleans, no ids, no token presence — nothing a role without
 * `integrations:write` may not see.
 *
 * ⚠️ This exists because the badge used to be derived from `getTrackingConfig`, which IS gated. So a
 * Staf or Admin opening Pemasaran on a store with a live Meta pixel was told "Belum terhubung" on the
 * card, in the attribution table AND in the banner — then handed an "Atur pelacakan" button leading to
 * a tab that says only the Pemilik may look. Same lie as the two already fixed, arriving through the
 * read gate instead of a hard-coded string. Whether a pixel is connected is not a credential; the
 * pixel id and the token are, and those stay gated.
 */
/**
 * `ga4` = the Google tag is on with a GA4 `G-…` Measurement ID (not only Google Ads' `AW-…`).
 * `ads` = a Google Ads conversion destination is set and the tag is on. Only ever true for `google`;
 * the destination is public (it ships in the storefront's page source), so it is not gated.
 */
/** `adsServer` = Google Ads is also delivered from the server (0141: both ids set, and the platform
 *  service account configured on this deployment). Only ever true for `google`. */
export type TrackingStatus = Record<TrackingChannelKey, { browser: boolean; server: boolean; ads: boolean; ga4: boolean; adsServer: boolean }>;

export async function getTrackingStatus(): Promise<TrackingStatus> {
  const adsServerAvailable = adsCredentials() !== null;
  return withCurrentTenant(async (db: Tx) => {
    const rows = await db
      .select({
        channel: schema.storeTrackingChannels.channel,
        enabled: schema.storeTrackingChannels.enabled,
        pixelId: schema.storeTrackingChannels.pixelId,
        capiEnabled: schema.storeTrackingChannels.capiEnabled,
        adsSendTo: schema.storeTrackingChannels.adsSendTo,
        adsIds: sql<boolean>`nullif(btrim(${schema.storeTrackingChannels.adsCustomerId}), '') is not null and nullif(btrim(${schema.storeTrackingChannels.adsConversionActionId}), '') is not null`,
        // Presence only — never the value, and never returned as its own field.
        hasToken: sql<boolean>`${schema.storeTrackingChannels.capiTokenCiphertext} is not null`,
      })
      .from(schema.storeTrackingChannels);
    const byKey = new Map(rows.map((r) => [r.channel, r]));
    return Object.fromEntries(
      KEYS.map((k) => {
        const r = byKey.get(k);
        const hasPixel = !!r?.pixelId?.trim();
        return [k, { browser: !!r?.enabled && hasPixel, server: !!r?.capiEnabled && !!r?.hasToken && hasPixel, ads: !!r?.enabled && hasPixel && !!r?.adsSendTo?.trim(), ga4: !!r?.enabled && /^G-/i.test(r?.pixelId?.trim() ?? ""), adsServer: k === "google" && !!r?.adsIds && adsServerAvailable }];
      }),
    ) as TrackingStatus;
  });
}

export async function getTrackingConfig(): Promise<TrackingConfig[]> {
  return withCurrentTenant(async (db: Tx, storeId: string) => {
    // The ciphertext IS selected here — and goes no further. It is needed to answer "can this token
    // still be decrypted?", which is the only honest version of `capiConfigured`; the mapping below
    // reduces it to a boolean and the raw value never leaves this function. ADR 0012 §9.2 forbids the
    // ciphertext reaching a component, not reading it on the server.
    const rows = await db
      .select({
        channel: schema.storeTrackingChannels.channel,
        enabled: schema.storeTrackingChannels.enabled,
        pixelId: schema.storeTrackingChannels.pixelId,
        capiEnabled: schema.storeTrackingChannels.capiEnabled,
        cipher: schema.storeTrackingChannels.capiTokenCiphertext,
        testEventCode: schema.storeTrackingChannels.testEventCode,
        adsSendTo: schema.storeTrackingChannels.adsSendTo,
        gtmContainerId: schema.storeTrackingChannels.gtmContainerId,
        adsCustomerId: schema.storeTrackingChannels.adsCustomerId,
        adsConversionActionId: schema.storeTrackingChannels.adsConversionActionId,
      })
      .from(schema.storeTrackingChannels);
    const byKey = new Map(rows.map((r) => [r.channel, r]));
    // Always return all three channels (a channel with no row yet renders as an empty, off card).
    return KEYS.map((k) => {
      const r = byKey.get(k);
      if (!r) return empty(k);
      return {
        channel: k,
        enabled: r.enabled,
        pixelId: r.pixelId ?? "",
        capiEnabled: r.capiEnabled,
        // Presence is not enough: after an `INTEGRATION_TOKEN_KEY` rotation the ciphertext is still
        // there and no longer readable, and the UI would keep saying "Token sudah tersimpan" while
        // every conversion dead-letters as `not_configured`. Ask whether it can actually be DECRYPTED.
        capiConfigured: !!r.cipher && decryptSecret(r.cipher, secretScope(storeId, k)) !== null,
        testEventCode: r.testEventCode ?? "",
        adsSendTo: r.adsSendTo ?? "",
        gtmContainerId: r.gtmContainerId ?? "",
        adsCustomerId: r.adsCustomerId ?? "",
        adsConversionActionId: r.adsConversionActionId ?? "",
      };
    });
  });
}

// ── Server-side delivery diagnostics (ADR 0012 §20.3/§20.4) ──────────────────────────────────────
// What the merchant needs to answer "is my server-side tracking actually working?" — counts by status
// over the last 7 days plus the newest failure's SANITIZED reason. Never a raw provider payload
// (§20.4: "do not show raw provider JSON to merchants"); `lastErrorMessage` was already stripped of
// anything token-shaped by lib/capi.ts before it was persisted.
export type TrackingHealth = {
  channel: TrackingChannelKey;
  queued: number;
  succeeded: number;
  failed: number;
  deadLetter: number;
  /** Prepaid conversions parked until the gateway confirms payment. NOT a queue, and not a failure. */
  holdingForPayment: number;
  lastDeliveredAt: Date | null;
  lastError: string | null;
};

const emptyHealth = (c: TrackingChannelKey): TrackingHealth => ({
  channel: c,
  queued: 0,
  succeeded: 0,
  failed: 0,
  deadLetter: 0,
  holdingForPayment: 0,
  lastDeliveredAt: null,
  lastError: null,
});

/** Zeroed health, for a role that may not read this store's integration diagnostics. */
export const emptyTrackingHealth = (): Record<TrackingChannelKey, TrackingHealth> => ({
  meta: emptyHealth("meta"),
  google: emptyHealth("google"),
  tiktok: emptyHealth("tiktok"),
});

/**
 * `ads: true` = only the Google Ads server rows (TRACK-ENGINE T1, event `AdsPurchase`); the default is
 * every OTHER row. They share the `google` channel, so without this split the GA4 Measurement Protocol
 * panel would count Google Ads failures as its own.
 */
export async function getTrackingHealth(opts?: { ads?: boolean }): Promise<Record<TrackingChannelKey, TrackingHealth>> {
  const out = emptyTrackingHealth();
  const kind = opts?.ads
    ? sql`${schema.trackingEventDeliveries.eventName} = ${ADS_EVENT_NAME}`
    : sql`${schema.trackingEventDeliveries.eventName} <> ${ADS_EVENT_NAME}`;

  return withCurrentTenant(async (db: Tx) => {
    const since = new Date(Date.now() - 7 * 24 * 3600_000);
    // RLS scopes these rows to the session's store; the aggregate is per channel.
    const rows = await db
      .select({
        channel: schema.trackingEventDeliveries.channel,
        status: schema.trackingEventDeliveries.status,
        n: sql<number>`count(*)::int`,
        lastDelivered: sql<Date | null>`max(${schema.trackingEventDeliveries.deliveredAt})`,
      })
      .from(schema.trackingEventDeliveries)
      .where(
        and(
          gte(schema.trackingEventDeliveries.createdAt, since),
          kind,
          // HELD rows are excluded. A prepaid order that is never paid keeps its row queued in 2126 on
          // purpose — but counting it as "antre" would show the Seller a queue that grows with every
          // abandoned VA screen and never moves, which reads as a broken worker.
          // ⚠️ Scoped to `queued`: `dead_letter` rows are ALSO parked in the future (a year out), and a
          // bare future-date filter would hide exactly the failures this panel exists to surface.
          sql`not (${schema.trackingEventDeliveries.status} = 'queued' and ${schema.trackingEventDeliveries.nextAttemptAt} > now() + interval '1 day')`,
        ),
      )
      .groupBy(schema.trackingEventDeliveries.channel, schema.trackingEventDeliveries.status);

    // …but they are not INVISIBLE either. Counted separately and labelled for what they are, so a
    // merchant can tell "nothing is queued" from "twelve prepaid orders are waiting on payment" —
    // which is also the shape a broken payment webhook takes, and used to be shown as a flat "0 antre".
    const heldRows = await db
      .select({ channel: schema.trackingEventDeliveries.channel, n: sql<number>`count(*)::int` })
      .from(schema.trackingEventDeliveries)
      .where(
        and(
          gte(schema.trackingEventDeliveries.createdAt, since),
          kind,
          sql`${schema.trackingEventDeliveries.status} = 'queued' and ${schema.trackingEventDeliveries.nextAttemptAt} > now() + interval '1 day'`,
        ),
      )
      .groupBy(schema.trackingEventDeliveries.channel);
    for (const r of heldRows) {
      const t = out[r.channel as TrackingChannelKey];
      if (t) t.holdingForPayment = Number(r.n);
    }

    for (const r of rows) {
      const t = out[r.channel as TrackingChannelKey];
      if (!t) continue;
      const n = Number(r.n);
      if (r.status === "succeeded") t.succeeded += n;
      else if (r.status === "dead_letter") t.deadLetter += n;
      else if (r.status === "failed") t.failed += n;
      else t.queued += n; // queued | processing — both are "waiting" to a merchant
      if (r.lastDelivered && (!t.lastDeliveredAt || r.lastDelivered > t.lastDeliveredAt)) t.lastDeliveredAt = r.lastDelivered;
    }

    // Newest failure per channel — one row each, enough to render a remediation line.
    const errs = await db
      .select({
        channel: schema.trackingEventDeliveries.channel,
        message: schema.trackingEventDeliveries.lastErrorMessage,
        code: schema.trackingEventDeliveries.lastErrorCode,
        updatedAt: schema.trackingEventDeliveries.updatedAt,
      })
      .from(schema.trackingEventDeliveries)
      .where(and(gte(schema.trackingEventDeliveries.createdAt, since), kind, isNotNull(schema.trackingEventDeliveries.lastErrorCode)))
      .orderBy(desc(schema.trackingEventDeliveries.updatedAt))
      .limit(30);
    for (const e of errs) {
      const t = out[e.channel as TrackingChannelKey];
      if (t && !t.lastError) t.lastError = e.message || e.code || null;
    }
    return out;
  });
}

// NOTE: the storefront's copy of "which pixels are public" lives in
// `apps/storefront/src/data/tracking.ts` (`storeTracking`) — it runs in the Astro app, on the
// owner connection, with an explicit store_id. An unused duplicate used to sit here; two definitions of
// the same rule is exactly the drift the shared `retailerId()` helper exists to prevent.

// ── Conversion engine summary (TRACK-ENGINE T2, 2026-12-20) ───────────────────────────────────────
// ONE view across Meta, Google and TikTok: how many of the store's own website orders became a
// server-side Purchase per platform, how many failed or wait on payment, and how often each delivery
// carried the match keys that platform attributes with. Same 7-day window and the same held-row rule
// as `getTrackingHealth` above, so the two panels never disagree.
//
// Match keys (`ENGINE_KEYS`, lib/engine-keys.ts) are read from the delivery row's `payload.client` (cookies/click ids captured at
// checkout) and from the order itself (phone) and its customer (email) — presence only, never a value.
export type EngineChannel = {
  channel: EngineKey;
  /** Every delivery row in the window, held ones included — the order reached this platform's queue. */
  queuedTotal: number;
  succeeded: number;
  /** `failed` (will retry) + `dead_letter` (gave up). */
  failed: number;
  /** Prepaid orders parked until the payment callback; not a failure. */
  held: number;
  /** queued/processing and due — the cron has not sent them yet. */
  pending: number;
  /** Rows carrying each match key, keyed as in `ENGINE_KEYS`. */
  keys: Record<string, number>;
};

export type EngineSummary = {
  since: Date;
  /** Website orders placed in the window (a Seller-recorded order is never a website conversion). */
  webOrders: number;
  channels: Record<EngineKey, EngineChannel>;
};

const emptyEngineChannel = (c: EngineKey): EngineChannel => ({
  channel: c,
  queuedTotal: 0,
  succeeded: 0,
  failed: 0,
  held: 0,
  pending: 0,
  keys: Object.fromEntries(ENGINE_KEYS[c].map((k) => [k.key, 0])),
});

export const emptyEngineSummary = (since: Date): EngineSummary => ({
  since,
  webOrders: 0,
  channels: Object.fromEntries(ENGINE_ORDER.map((k) => [k, emptyEngineChannel(k)])) as Record<EngineKey, EngineChannel>,
});

/** The query, on a tenant transaction. Exported for the DB test; the page calls `getEngineSummary`. */
export async function engineSummaryIn(db: Tx, storeId: string, since: Date): Promise<EngineSummary> {
  const out = emptyEngineSummary(since);
  const sinceIso = since.toISOString();

  // `source = 'seller'` is the hand-recorded order `purchaseFacts` refuses; everything else came
  // through the storefront and is a conversion the platforms are owed.
  const [o] = (await db.execute(sql`
    select count(*)::int as n from orders
     where store_id = ${storeId} and placed_at >= ${sinceIso}::timestamptz and source <> 'seller'`)) as unknown as { n: number }[];
  out.webOrders = Number(o?.n ?? 0);

  // Explicit store_id on every table (RLS is the net, the WHERE is the rule). `customers` is joined on
  // the order's own customer id AND this store, so an email can never be counted across tenants.
  const rows = (await db.execute(sql`
    select case when d.event_name = ${ADS_EVENT_NAME} then 'google-ads' else d.channel::text end as channel,
           count(*)::int as total,
           count(*) filter (where d.status = 'succeeded')::int as succeeded,
           count(*) filter (where d.status in ('failed', 'dead_letter'))::int as failed,
           count(*) filter (where d.status = 'queued' and d.next_attempt_at > now() + interval '1 day')::int as held,
           count(*) filter (where d.status in ('queued', 'processing') and d.next_attempt_at <= now() + interval '1 day')::int as pending,
           count(*) filter (where nullif(d.payload->'client'->>'fbp', '') is not null)::int as fbp,
           count(*) filter (where nullif(d.payload->'client'->>'fbc', '') is not null)::int as fbc,
           count(*) filter (where nullif(d.payload->'client'->>'gaClientId', '') is not null)::int as "gaClientId",
           count(*) filter (where coalesce(nullif(d.payload->'client'->>'gclid', ''), nullif(d.payload->'client'->>'gbraid', '')) is not null)::int as gclid,
           count(*) filter (where nullif(d.payload->'client'->>'ttp', '') is not null)::int as ttp,
           count(*) filter (where nullif(d.payload->'client'->>'ttclid', '') is not null)::int as ttclid,
           count(*) filter (where nullif(btrim(c.email), '') is not null)::int as email,
           count(*) filter (where nullif(btrim(ord.ship_phone), '') is not null)::int as phone
      from tracking_event_deliveries d
      -- The SAME population as webOrders above (placed in the window, not seller-recorded), so a
      -- column can never read "2 of 1": a delivery is counted by its ORDER's date, not its own.
      join orders ord on ord.id = d.order_id and ord.store_id = ${storeId}
       and ord.placed_at >= ${sinceIso}::timestamptz and ord.source <> 'seller'
      left join customers c on c.id = ord.customer_id and c.store_id = ${storeId}
     where d.store_id = ${storeId} and d.event_name in ('Purchase', ${ADS_EVENT_NAME})
     group by 1`)) as unknown as Record<string, number | string>[];

  for (const r of rows) {
    const ch = out.channels[r.channel as EngineKey];
    if (!ch) continue;
    ch.queuedTotal = Number(r.total);
    ch.succeeded = Number(r.succeeded);
    ch.failed = Number(r.failed);
    ch.held = Number(r.held);
    ch.pending = Number(r.pending);
    for (const k of ENGINE_KEYS[ch.channel]) ch.keys[k.key] = Number(r[k.key] ?? 0);
  }
  return out;
}

export async function getEngineSummary(): Promise<EngineSummary> {
  const since = new Date(Date.now() - 7 * 24 * 3600_000);
  return withCurrentTenant((db: Tx, storeId: string) => engineSummaryIn(db, storeId, since));
}
