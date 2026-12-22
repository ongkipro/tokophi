import "server-only";
import { db, schema } from "@tokophi/db";
import { and, eq, lt, or, isNull, sql } from "drizzle-orm";
import { can } from "@/lib/rbac-policy";
import { mcpStoreOpen } from "./config";
import { sha256Hex } from "./oauth";
import { decidePrincipal, type PrincipalResult, type PrincipalRow } from "./principal-rule";

export { decidePrincipal, type McpPrincipal, type PrincipalResult, type PrincipalRow } from "./principal-rule";

type Db = typeof db;
const { mcpTokens: T, mcpGrants: G, mcpClients: C, storeUsers: SU, users: U } = schema;

/**
 * Bearer token → the Seller it acts for (plan §4.2). OWNER pool: `mcp_tokens` has RLS on with no policy, and before
 * the token is resolved there is no tenant to scope by. ONE read joins token → grant → client → membership → user,
 * keyed only by the token's hash; the store and the role come from those rows, never from the request.
 *
 * The role is read from `store_users` on EVERY call, so a demotion or removal takes effect on the next request,
 * exactly as it does for a browser session (`getSession` re-reads the membership too).
 */
export async function resolveMcpPrincipal(token: string, issuer: string, d: Db = db): Promise<PrincipalResult> {
  const [row] = await d
    .select({
      kind: T.kind,
      tokenExpiresAt: T.expiresAt,
      tokenRevokedAt: T.revokedAt,
      grantId: G.id,
      storeId: G.storeId,
      userId: G.userId,
      scopes: G.scopes,
      resource: G.resource,
      grantCreatedAt: G.createdAt,
      grantRevokedAt: G.revokedAt,
      clientId: C.clientId,
      role: SU.role,
      passwordChangedAt: U.passwordChangedAt,
    })
    .from(T)
    .innerJoin(G, eq(G.id, T.grantId))
    .innerJoin(C, eq(C.id, G.clientId))
    .leftJoin(SU, and(eq(SU.storeId, G.storeId), eq(SU.userId, G.userId)))
    .innerJoin(U, eq(U.id, G.userId)) // a grant with no user row is refused, never read as "password never changed"
    .where(eq(T.tokenHash, sha256Hex(token)))
    .limit(1);
  return decidePrincipal(row as PrincipalRow | undefined, issuer, new Date(), can, mcpStoreOpen);
}

/**
 * Bookkeeping for the Seller screen ("terakhir dipakai"). At most one write per grant per minute, by its own WHERE,
 * so a busy connection does not turn every read into a write. Never awaited on the request path; a failure is
 * logged and changes nothing about the answer.
 */
export async function touchGrant(grantId: string, d: Db = db): Promise<void> {
  await d
    .update(G)
    .set({ lastUsedAt: sql`now()` })
    .where(and(eq(G.id, grantId), or(isNull(G.lastUsedAt), lt(G.lastUsedAt, sql`now() - interval '1 minute'`))));
}
