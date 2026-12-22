// Counting an opened affiliate link (F-A20, `affiliate_clicks`): one statement adds 1 to today's (WIB) row.
import { normalizeAffiliateCode, normalizeUtm } from "@tokophi/lib/affiliate";
import { sql, type SQL } from "drizzle-orm";

type Exec = { execute(q: SQL): Promise<unknown> };

/**
 * The code must be an ACTIVE affiliate of THIS store while its programme is on (the same test that credits an order),
 * so a made-up code writes nothing. A link that is not saved is counted without a link. Returns whether it counted.
 */
export async function countAffiliateClick(db: Exec, storeId: string, input: { ref?: unknown; source?: unknown; campaign?: unknown }): Promise<boolean> {
  const code = normalizeAffiliateCode(input.ref);
  if (!code) return false;
  const source = normalizeUtm(input.source)?.toLowerCase() ?? null;
  const campaign = normalizeUtm(input.campaign)?.toLowerCase() ?? null;
  const rows = (await db.execute(sql`
    insert into affiliate_clicks (store_id, affiliate_id, link_id, day, clicks)
    select a.store_id, a.id,
           (select l.id from affiliate_links l where l.affiliate_id = a.id and l.source = ${source} and l.campaign = ${campaign}),
           (now() at time zone 'Asia/Jakarta')::date, 1
      from affiliates a
      join store_settings s on s.store_id = a.store_id and s.affiliate_enabled
     where a.store_id = ${storeId} and a.code = ${code} and a.status = 'aktif'
    on conflict (affiliate_id, link_id, day) do update set clicks = affiliate_clicks.clicks + 1
    returning id`)) as unknown as unknown[];
  return rows.length === 1;
}
