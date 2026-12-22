import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { FactorDb } from "./second-factor";
import { mcpGrants as G, mcpTokens as T } from "./schema";

/** A connection nobody used for this long is over (ADR 0024 Q4). */
export const GRANT_IDLE_DAYS = 90;

/** Not revoked and not idle-expired. The one definition the token endpoint, the Seller list and Super Admin share. */
export const grantIsLive = () =>
  and(isNull(G.revokedAt), gt(sql`coalesce(${G.lastUsedAt}, ${G.createdAt})`, sql`now() - make_interval(days => ${GRANT_IDLE_DAYS})`));

/** Still holds a token that works or can be refreshed. Without one the assistant must connect again (a refresh token lasts 30 days). */
export const grantHasToken = () =>
  sql`exists (select 1 from ${T} where ${T.grantId} = ${G.id} and ${T.revokedAt} is null and ${T.expiresAt} > now())`;

/**
 * End the AI connections of one store, or of one person in it, with their tokens. Run it inside the caller's
 * transaction (owner pool); the caller writes the audit line. Grants first, then tokens: the lock order of
 * `apps/admin/lib/mcp/oauth-store.ts`. Removing a member needs this: the token check refuses a non-member, but the
 * grant itself would work again the day that person is added back.
 */
export async function endStoreGrants(
  tx: FactorDb,
  x: { storeId: string; userId?: string },
  reason: "platform" | "member_removed",
): Promise<number> {
  const ended = await tx
    .update(G)
    .set({ revokedAt: sql`now()`, revokedReason: reason })
    .where(and(eq(G.storeId, x.storeId), x.userId === undefined ? undefined : eq(G.userId, x.userId), isNull(G.revokedAt)))
    .returning({ id: G.id });
  if (ended.length) {
    await tx.update(T).set({ revokedAt: sql`now()` }).where(and(inArray(T.grantId, ended.map((g) => g.id)), isNull(T.revokedAt)));
  }
  return ended.length;
}
