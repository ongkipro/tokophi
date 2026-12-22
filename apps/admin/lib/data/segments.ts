import "server-only";
import { schema } from "@tokophi/db";
import { likeContains } from "@tokophi/lib/like";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import { isUuid } from "@/lib/uuid";
import { parseSegmentRule, type SegmentRule } from "@/lib/segment-rule";
import type { CustSegment } from "@/lib/types/domain";
import { derivedLastOrderAt, derivedOrdersCount, derivedSpentIdr } from "./customers";

/** The rule as SQL over `customers`: the ONE place it is evaluated, for the count and for the member list. */
export function segmentWhere(r: SegmentRule): SQL {
  const c: SQL[] = [];
  if (r.minOrders != null) c.push(sql`${derivedOrdersCount} >= ${r.minOrders}`);
  if (r.maxOrders != null) c.push(sql`${derivedOrdersCount} <= ${r.maxOrders}`);
  if (r.minSpent != null) c.push(sql`${derivedSpentIdr} >= ${r.minSpent}`);
  if (r.activeDays != null) c.push(sql`${derivedLastOrderAt} >= now() - make_interval(days => ${r.activeDays}::int)`);
  if (r.idleDays != null) c.push(sql`${derivedLastOrderAt} <= now() - make_interval(days => ${r.idleDays}::int)`);
  if (r.city) c.push(sql`"customers"."city" ilike ${likeContains(r.city)}`);
  return and(...c) ?? sql`false`;
}

export async function getSegments(): Promise<CustSegment[]> {
  return withCurrentTenant(segmentRows);
}

/**
 * Members are counted live; the stored `member_count` / `growth` were only ever written by the demo seed and stay unread.
 * lazy: one count per segment over the store's customers; above ~10,000 customers, count from one grouped pass.
 */
export async function segmentRows(db: Tx, storeId: string): Promise<CustSegment[]> {
  const rows = await db.select().from(schema.customerSegments).where(eq(schema.customerSegments.storeId, storeId)).orderBy(asc(schema.customerSegments.name));
  const out: CustSegment[] = [];
  for (const r of rows) {
    const rule = parseSegmentRule(r.rule);
    out.push({ id: r.id, name: r.name, description: r.description ?? "", rule, members: rule ? await countSegment(db, storeId, rule) : null });
  }
  return out;
}

export async function countSegment(db: Tx, storeId: string, rule: SegmentRule): Promise<number> {
  const [n] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(schema.customers)
    .where(and(eq(schema.customers.storeId, storeId), segmentWhere(rule)));
  return n?.n ?? 0;
}

/** One segment that has a rule, for `/pelanggan?segmen=<id>`; null for anything else. */
export async function getRuledSegment(id: string | undefined): Promise<{ id: string; name: string; rule: SegmentRule } | null> {
  if (!id || !isUuid(id)) return null;
  return withCurrentTenant(async (db, storeId) => {
    const s = schema.customerSegments;
    const [r] = await db.select().from(s).where(and(eq(s.id, id), eq(s.storeId, storeId))).limit(1);
    const rule = parseSegmentRule(r?.rule);
    return r && rule ? { id: r.id, name: r.name, rule } : null;
  });
}
