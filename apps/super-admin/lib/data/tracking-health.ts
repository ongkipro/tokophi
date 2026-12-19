import "server-only";
import { db, schema } from "@tokophi/db";
import { and, eq, gte, or, sql } from "drizzle-orm";
import { sortTrackingHealth, type TrackingHealthRow } from "../tracking-health";

const WINDOW_DAYS = 7;
const key = (storeId: string, channel: string) => `${storeId}:${channel}`;

/**
 * Every channel a seller has switched on (browser or server), with its server-side deliveries of the
 * last 7 days. Owner connection: the control plane reads across stores, there is no tenant to scope by.
 *
 * Reads counts, timestamps and the sanitized error CODE only. Never `payload`, never a pixel id or a
 * token: this screen is about whether the pipe works, not about a store's customers.
 */
export async function getTrackingHealth(): Promise<TrackingHealthRow[]> {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
  const d = schema.trackingEventDeliveries;
  // Parked until a prepaid order is paid (see apps/admin/lib/data/tracking.ts). Scoped to `queued`:
  // dead-letter rows are parked in the future too and must stay visible.
  const held = sql`(${d.status} = 'queued' and ${d.nextAttemptAt} > now() + interval '1 day')`;

  const [channels, counts, errors] = await Promise.all([
    db
      .select({
        storeId: schema.storeTrackingChannels.storeId,
        storeName: schema.stores.name,
        channel: schema.storeTrackingChannels.channel,
        browser: schema.storeTrackingChannels.enabled,
        server: schema.storeTrackingChannels.capiEnabled,
      })
      .from(schema.storeTrackingChannels)
      .innerJoin(schema.stores, eq(schema.stores.id, schema.storeTrackingChannels.storeId))
      .where(or(eq(schema.storeTrackingChannels.enabled, true), eq(schema.storeTrackingChannels.capiEnabled, true))),
    db
      .select({
        storeId: d.storeId,
        channel: d.channel,
        succeeded: sql<number>`count(*) filter (where ${d.status} = 'succeeded')::int`,
        queued: sql<number>`count(*) filter (where ${d.status} in ('queued', 'processing') and not ${held})::int`,
        held: sql<number>`count(*) filter (where ${held})::int`,
        failed: sql<number>`count(*) filter (where ${d.status} = 'failed')::int`,
        deadLetter: sql<number>`count(*) filter (where ${d.status} = 'dead_letter')::int`,
        lastDeliveredAt: sql<Date | null>`max(${d.deliveredAt})`,
      })
      .from(d)
      .where(gte(d.createdAt, since))
      .groupBy(d.storeId, d.channel),
    // The most recent error code per store and channel among rows that are still in trouble.
    db
      .selectDistinctOn([d.storeId, d.channel], { storeId: d.storeId, channel: d.channel, code: d.lastErrorCode })
      .from(d)
      .where(and(gte(d.createdAt, since), sql`${d.status} in ('failed', 'dead_letter')`, sql`${d.lastErrorCode} is not null`))
      .orderBy(d.storeId, d.channel, sql`${d.updatedAt} desc`),
  ]);

  const countBy = new Map(counts.map((c) => [key(c.storeId, c.channel), c]));
  const errorBy = new Map(errors.map((e) => [key(e.storeId, e.channel), e.code]));
  return sortTrackingHealth(channels.map((c) => {
    const n = countBy.get(key(c.storeId, c.channel));
    const last = n?.lastDeliveredAt ? new Date(n.lastDeliveredAt) : null;
    return {
      ...c,
      succeeded: n?.succeeded ?? 0,
      queued: n?.queued ?? 0,
      held: n?.held ?? 0,
      failed: n?.failed ?? 0,
      deadLetter: n?.deadLetter ?? 0,
      lastDeliveredAt: last,
      lastErrorCode: errorBy.get(key(c.storeId, c.channel)) ?? null,
    };
  }));
}
