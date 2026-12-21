import "server-only";
import { checkCapability } from "@/lib/rbac";
import { withTenant, type Tx } from "@/lib/tenant";
import type { McpScope } from "./config";
import type { McpPrincipal } from "./principal-rule";

/** The grant does not carry the scope a tool needs. The role may hold it; the Seller did not hand it over. */
export class McpScopeError extends Error {
  readonly scope: McpScope;
  constructor(scope: McpScope) {
    super(`Koneksi ini tidak diberi izin “${scope}”. Hubungkan ulang asisten AI dan centang izin tersebut.`);
    this.name = "McpScopeError";
    this.scope = scope;
  }
}

/**
 * THE gate every MCP tool body runs behind (plan §4.3). In order:
 *   1. the ROLE may do it — the same `checkCapability` the panel's `requireCapability` calls, so the two cannot
 *      drift (throws `ForbiddenError`);
 *   2. the GRANT carries the scope — a scope only ever narrows the role;
 *   3. the body runs in `withTenant(principal.storeId)` — the restricted role with `app.store_id` set, the tenant
 *      taken from the token. Never `withCurrentTenant`: it reads the cookie, and with none it scopes to the nil
 *      store and returns empty results that read as "no orders".
 *
 * Phase 1 tools are read-only, and reads stay allowed on a suspended store exactly as in the panel.
 * lazy: writes (billing `readOnly` refusal + audit line in the same transaction, plan §4.3 steps 2 and 4) arrive
 * with the first phase-2 write tool (MCP-9); until then there is no `write` option to forget.
 */
export async function mcpGate<T>(principal: McpPrincipal, cap: McpScope, body: (tx: Tx) => Promise<T>): Promise<T> {
  checkCapability({ role: principal.role }, cap);
  if (!principal.scopes.includes(cap)) throw new McpScopeError(cap);
  return withTenant(principal.storeId, body);
}
