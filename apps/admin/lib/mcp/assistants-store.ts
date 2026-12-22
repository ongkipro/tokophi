import "server-only";
import { db, schema } from "@tokophi/db";
import { grantHasToken, grantIsLive } from "@tokophi/db/mcp-grants";
import { and, desc, eq } from "drizzle-orm";
import { can } from "@/lib/rbac-policy";
import { revokeGrant } from "./oauth-store";

/**
 * The Seller's list of connected assistants (plan §4.7). OWNER POOL like the rest of `lib/mcp` (`mcp_clients` has no
 * policy), so every query names the store, which the caller took from its session. The owner sees every member's
 * connections; anyone else sees only their own.
 */
type Db = typeof db;
type Viewer = { storeId: string; userId: string; role: string };
const { mcpClients: C, mcpGrants: G, storeUsers: SU, users: U } = schema;

const mine = (v: Viewer) => and(eq(G.storeId, v.storeId), v.role === "owner" ? undefined : eq(G.userId, v.userId));

export async function listAssistants(v: Viewer, resource: string, d: Db = db) {
  const rows = await d
    .select({
      id: G.id,
      client: C.name,
      userId: G.userId,
      person: U.name,
      email: U.email,
      scopes: G.scopes,
      createdAt: G.createdAt,
      lastUsedAt: G.lastUsedAt,
      role: SU.role,
      passwordChangedAt: U.passwordChangedAt,
    })
    .from(G)
    .innerJoin(C, eq(C.id, G.clientId))
    .innerJoin(U, eq(U.id, G.userId))
    .innerJoin(SU, and(eq(SU.storeId, G.storeId), eq(SU.userId, G.userId)))
    .where(and(mine(v), eq(G.resource, resource), grantIsLive(), grantHasToken()))
    .orderBy(desc(G.createdAt));
  // The rest of `decidePrincipal`'s rules: a connection it refuses is not "connected".
  return rows.filter((r) => can(r.role, "mcp:connect") && !(r.passwordChangedAt && r.passwordChangedAt >= r.createdAt));
}

/** End one connection the viewer may see. False when it is not theirs or already over. */
export async function disconnectAssistant(v: Viewer, grantId: string, d: Db = db): Promise<boolean> {
  const [g] = await d.select({ id: G.id }).from(G).where(and(eq(G.id, grantId), mine(v), grantIsLive()));
  return !!g && revokeGrant(g.id, "seller", d, v.userId);
}
