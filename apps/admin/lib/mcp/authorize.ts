/**
 * Seller MCP — the authorization request (`/oauth/authorize`), validated as a PURE function (plan §4.5).
 *
 * The page AND the approve action both run this on the raw parameters: the action re-validates everything the
 * page showed, because the hidden form fields are client-supplied (a forged POST must not skip a rule).
 *
 * Two kinds of refusal, per OAuth 2.1 §4.1.2.1:
 *   · `fatal`  — the client is unknown or the redirect URI is not one it registered. We MUST NOT redirect
 *                (that would make this an open redirector); the page shows the error itself.
 *   · `redirect` — everything else: the error travels back to the client's own redirect URI with `state`
 *                and `iss` (RFC 9207), where the client can show it.
 */
import { MCP_READ_SCOPES, type McpScope, mcpResource } from "./config";
import { isValidCodeChallenge, redirectUriAllowed } from "./oauth";

export type AuthorizeClient = { clientId: string; name: string; redirectUris: string[] };

export type AuthorizeRequest = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  scopes: McpScope[];
  resource: string;
};

export type AuthorizeOutcome =
  | { kind: "ok"; req: AuthorizeRequest }
  | { kind: "fatal"; message: string }
  | { kind: "redirect"; url: string };

/** The parameters the page forwards to the approve action, and nothing else. */
export const AUTHORIZE_PARAMS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "code_challenge",
  "code_challenge_method",
  "scope",
  "state",
  "resource",
] as const;

const MAX_STATE = 1000;

/** Plan §4.6: shown by the page and thrown by the action when the session is an impersonation. */
export const IMPERSONATION_REFUSAL = "Sesi impersonate tidak bisa menghubungkan asisten AI.";

/** `redirectUri` + the given parameters (an existing query on the redirect URI is kept, per RFC 6749 §3.1.2). */
export function authorizeRedirect(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  return u.toString();
}

/** Requested scopes → the known read scopes. Absent/empty = all read scopes; unknown names are ignored. */
export function requestedScopes(raw: string | null): McpScope[] | null {
  const words = (raw ?? "").split(" ").filter(Boolean);
  if (words.length === 0) return [...MCP_READ_SCOPES];
  const known = MCP_READ_SCOPES.filter((s) => words.includes(s));
  return known.length > 0 ? known : null;
}

/**
 * A request parameter: its single value, null when absent, or an array when it was sent MORE THAN ONCE.
 * RFC 6749 §3.1: "Request and response parameters MUST NOT be included more than once" — a repeated parameter
 * is refused, never collapsed to the first value or to "absent" (an absent `scope` means ALL read scopes, so a
 * collapse to absent would widen the grant).
 */
export type ParamValue = string | string[] | null;

export function validateAuthorize(
  raw: (name: string) => ParamValue,
  client: AuthorizeClient | null,
  issuer: string,
): AuthorizeOutcome {
  const repeated = AUTHORIZE_PARAMS.filter((k) => Array.isArray(raw(k)));
  const get = (name: string): string | null => {
    const v = raw(name);
    return typeof v === "string" ? v : null;
  };
  const clientId = get("client_id");
  const redirectUri = get("redirect_uri");
  if (repeated.includes("client_id") || repeated.includes("redirect_uri")) {
    return { kind: "fatal", message: "Permintaan tidak valid: parameter dikirim lebih dari sekali." };
  }
  if (!clientId || !client || client.clientId !== clientId) {
    return { kind: "fatal", message: "Aplikasi yang meminta akses tidak dikenal." };
  }
  if (!redirectUri || !redirectUriAllowed(client.redirectUris, redirectUri)) {
    return { kind: "fatal", message: "Alamat kembali (redirect URI) aplikasi ini tidak terdaftar." };
  }

  const state = get("state");
  const back = (error: string, description: string) => ({
    kind: "redirect" as const,
    url: authorizeRedirect(redirectUri, { error, error_description: description, state, iss: issuer }),
  });
  if (repeated.length > 0) {
    return {
      kind: "redirect",
      url: authorizeRedirect(redirectUri, {
        error: "invalid_request",
        error_description: `repeated parameter: ${repeated.join(", ")}`,
        // `state` itself may be the repeated one; then there is no single value to echo.
        state: repeated.includes("state") ? null : state,
        iss: issuer,
      }),
    };
  }
  if (state !== null && state.length > MAX_STATE) return back("invalid_request", "state is too long");
  if (get("response_type") !== "code") return back("unsupported_response_type", "only response_type=code is supported");
  if (get("code_challenge_method") !== "S256") return back("invalid_request", "code_challenge_method must be S256");
  const codeChallenge = get("code_challenge");
  if (!codeChallenge || !isValidCodeChallenge(codeChallenge)) return back("invalid_request", "a valid S256 code_challenge is required");
  const resource = get("resource");
  if (!resource) return back("invalid_request", "resource is required");
  if (resource !== mcpResource(issuer)) return back("invalid_target", "unknown resource");
  const scopes = requestedScopes(get("scope"));
  if (!scopes) return back("invalid_scope", "no supported scope requested");

  return {
    kind: "ok",
    req: { clientId, clientName: client.name, redirectUri, codeChallenge, state, scopes, resource },
  };
}

/** The host the Seller is shown next to the client's name (MCP security best practices: consent names it). */
export function redirectHost(redirectUri: string): string {
  return new URL(redirectUri).host;
}
