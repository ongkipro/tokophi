/**
 * The pure half of `resolveMcpPrincipal` (plan §4.2): given the one joined row, may this bearer act, and as whom?
 * No DB and no `server-only`, so the refusal table is unit-tested row by row (`principal-rule.test.ts`).
 *
 * Refusals, in the order they are checked — every one is a 401 `invalid_token` to the client; the reason is only
 * for our log:
 *   unknown            no token with that hash
 *   not_access         a refresh token presented as a bearer (it is only for /oauth/token)
 *   revoked / expired  the token itself
 *   grant_revoked      the Seller (or we) ended the connection; refresh reuse; a second factor enrolled
 *   wrong_resource     the grant's audience is not this MCP endpoint (RFC 8707)
 *   store_closed       the store is not in `MCP_STORES` (pilot list), so taking a store off the list ends its access
 *   member_removed     the user is no longer in that store
 *   role_cannot_connect the role lost `mcp:connect` (demoted below Admin)
 *   password_changed   the password was rotated at or after the grant was made — like a browser session, a
 *                      password change ends every AI connection (tie → refused, the safe side)
 */
import type { Capability } from "@/lib/rbac-policy";
import { mcpResource } from "./config";

export type PrincipalRow = {
  kind: string;
  tokenExpiresAt: Date;
  tokenRevokedAt: Date | null;
  grantId: string;
  storeId: string;
  userId: string;
  scopes: string[];
  resource: string;
  grantCreatedAt: Date;
  grantRevokedAt: Date | null;
  clientId: string;
  role: string | null;
  passwordChangedAt: Date | null;
};

export type McpPrincipal = {
  storeId: string;
  userId: string;
  role: string;
  scopes: string[];
  grantId: string;
  clientId: string;
  /** Seconds since epoch, for the SDK's AuthInfo. */
  expiresAt: number;
};

export type PrincipalRefusal =
  | "unknown"
  | "not_access"
  | "revoked"
  | "expired"
  | "grant_revoked"
  | "wrong_resource"
  | "store_closed"
  | "member_removed"
  | "role_cannot_connect"
  | "password_changed";

export type PrincipalResult =
  { ok: true; principal: McpPrincipal } | { ok: false; reason: PrincipalRefusal; grantId?: string };

export function decidePrincipal(
  row: PrincipalRow | undefined,
  issuer: string,
  now: Date,
  can: (role: string, cap: Capability) => boolean,
  storeOpen: (storeId: string) => boolean,
): PrincipalResult {
  if (!row) return { ok: false, reason: "unknown" };
  const no = (reason: PrincipalRefusal): PrincipalResult => ({
    ok: false,
    reason,
    grantId: row.grantId,
  });
  if (row.kind !== "access") return no("not_access");
  if (row.tokenRevokedAt) return no("revoked");
  if (!(row.tokenExpiresAt.getTime() > now.getTime())) return no("expired");
  if (row.grantRevokedAt) return no("grant_revoked");
  if (row.resource !== mcpResource(issuer)) return no("wrong_resource");
  if (!storeOpen(row.storeId)) return no("store_closed");
  if (!row.role) return no("member_removed");
  if (!can(row.role, "mcp:connect")) return no("role_cannot_connect");
  if (row.passwordChangedAt && row.passwordChangedAt.getTime() >= row.grantCreatedAt.getTime())
    return no("password_changed");
  return {
    ok: true,
    principal: {
      storeId: row.storeId,
      userId: row.userId,
      role: row.role,
      scopes: row.scopes,
      grantId: row.grantId,
      clientId: row.clientId,
      expiresAt: Math.floor(row.tokenExpiresAt.getTime() / 1000),
    },
  };
}
