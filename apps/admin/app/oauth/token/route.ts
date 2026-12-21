import { issuerOr404, json, limited, preflight, readCapped } from "@/lib/mcp/http";
import { exchangeAuthorizationCode, rotateRefreshToken } from "@/lib/mcp/oauth-store";

export const dynamic = "force-dynamic";

/**
 * OAuth 2.1 token endpoint for the Seller MCP (plan §4.1). `application/x-www-form-urlencoded` only — that is
 * what Claude sends, and RFC 6749 §3.2 requires it. Public clients: `client_id` in the body, no secret.
 * Every refusal of a code or refresh token is `invalid_grant` (Claude treats anything else as a bug).
 * Owner pool, no session, no Host-derived values — see `lib/mcp/oauth-store.ts`.
 */
export async function POST(req: Request) {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  const tooMany = limited(req, "mcp_token", 30, 60_000);
  if (tooMany) return tooMany;

  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") {
    return json({ error: "invalid_request", error_description: "use application/x-www-form-urlencoded" }, 400);
  }
  const text = await readCapped(req);
  if (text === null) return json({ error: "invalid_request", error_description: "request body too large" }, 413);
  const f = new URLSearchParams(text);
  const grantType = f.get("grant_type");

  let result;
  if (grantType === "authorization_code") {
    result = await exchangeAuthorizationCode({
      code: f.get("code"),
      codeVerifier: f.get("code_verifier"),
      redirectUri: f.get("redirect_uri"),
      clientId: f.get("client_id"),
      resource: f.get("resource"),
    });
  } else if (grantType === "refresh_token") {
    result = await rotateRefreshToken({
      refreshToken: f.get("refresh_token"),
      clientId: f.get("client_id"),
      resource: f.get("resource"),
    });
  } else {
    return json({ error: "unsupported_grant_type", error_description: "use authorization_code or refresh_token" }, 400);
  }
  if (result.ok) return json(result.body);
  return json({ error: result.error, error_description: result.error_description }, 400);
}

export function OPTIONS() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return preflight();
}
