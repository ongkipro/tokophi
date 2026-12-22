import { sql } from "drizzle-orm";
import type { FactorDb } from "@tokophi/db/second-factor";

export const LINK_RETENTION_DAYS = 30;

export const SESSION_RETENTION_DAYS = 90;

/** Sign-in history holds an IP address, so it is not kept forever. Returns the count. */
export async function purgeOldSessions(db: FactorDb): Promise<number> {
  const rows = await db.execute(sql`delete from user_sessions where expires_at < now() - make_interval(days => ${SESSION_RETENTION_DAYS}) returning id`);
  return (rows as unknown as unknown[]).length;
}

/** Deletes one-time links (password resets, operator entry grants) that expired over a month ago. Returns the count. */
export async function purgeExpiredLinks(db: FactorDb): Promise<number> {
  let n = 0;
  for (const table of ["user_password_resets", "affiliate_password_resets", "impersonation_grants"]) {
    const rows = await db.execute(sql`delete from ${sql.identifier(table)} where expires_at < now() - make_interval(days => ${LINK_RETENTION_DAYS}) returning id`);
    n += (rows as unknown as unknown[]).length;
  }
  return n;
}
