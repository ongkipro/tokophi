/**
 * Seller MCP — come back to the consent screen after signing in (plan §4.5).
 *
 * An assistant opens `/oauth/authorize?…` in the Seller's browser. Without a session the middleware sends the
 * Seller to `/login`, and every sign-in path (password, password + 2FA, Google, Google + 2FA) ends by
 * redirecting to the store — so the OAuth flow would be lost there. The middleware therefore parks the
 * authorize QUERY in a short httpOnly cookie, and the three places that mint a session redirect to
 * `resumeTarget(cookie)` when it is present.
 *
 * Why it cannot become an open redirect: only the query is stored; the PATH of the target is this module's
 * constant, so the worst a planted value can do is open our own consent screen, which validates every
 * parameter and asks the Seller before anything is granted. A cookie can only be set cross-site by us.
 *
 * Pure and dependency-free: `middleware.ts` (edge) imports it.
 */
export const MCP_AUTHORIZE_PATH = "/oauth/authorize";
export const MCP_RESUME_COOKIE = "mcp_authorize";
/** Ten minutes — long enough for a password reset detour, short enough that a stale one rarely surprises. */
export const MCP_RESUME_MAX_AGE = 600;
/** Browsers cap a cookie near 4 KB; a query longer than this is simply not parked (the flow restarts). */
const MAX_QUERY = 3000;

/** The cookie value for an authorize URL's search string, or null when it should not be parked. */
export function resumeValue(search: string): string | null {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).toString();
  if (!q || q.length > MAX_QUERY) return null;
  return q;
}

/** Where to send the Seller after sign-in, or null to keep the normal destination. */
export function resumeTarget(value: string | undefined | null): string | null {
  if (!value || value.length > MAX_QUERY) return null;
  const q = new URLSearchParams(value).toString();
  return q ? `${MCP_AUTHORIZE_PATH}?${q}` : null;
}
