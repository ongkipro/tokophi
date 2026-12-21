/**
 * Seller MCP paths that carry NO Seller cookie and must not be redirected to /login by `middleware.ts`.
 * EXACT paths only, never a prefix (the `/impersonate` lesson, AGENTS.md: `/impersonate/exit` must stay gated).
 * `/oauth/authorize` is deliberately NOT here — the consent page needs the Seller session (plan §4.5).
 * Guard: `lib/mcp/oauth-routes.test.ts`.
 */
export const MCP_PUBLIC_PATHS: ReadonlySet<string> = new Set([
  "/mcp",
  "/oauth/token",
  "/oauth/register",
  "/oauth/revoke",
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server",
]);
