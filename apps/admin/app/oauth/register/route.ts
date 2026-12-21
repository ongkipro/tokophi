import { issuerOr404, json, limited, preflight, readCapped } from "@/lib/mcp/http";
import { validateDcrBody } from "@/lib/mcp/oauth";
import { registerDcrClient } from "@/lib/mcp/oauth-store";

export const dynamic = "force-dynamic";

/**
 * RFC 7591 dynamic client registration — public clients only (`token_endpoint_auth_method: none`). Claude falls
 * back to this whenever client-ID metadata documents are not advertised, and registers a new client on every
 * fresh connection, so the limit is per IP per hour (plan §4.8) and a client row grants nothing by itself: no
 * grant exists until a Seller ticks the consent screen.
 */
export async function POST(req: Request) {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  const tooMany = limited(req, "mcp_register", 10, 60 * 60_000);
  if (tooMany) return tooMany;

  const text = await readCapped(req);
  if (text === null) return json({ error: "invalid_client_metadata", error_description: "request body too large" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "invalid_client_metadata", error_description: "body must be JSON" }, 400);
  }
  const v = validateDcrBody(body);
  if ("error" in v) return json(v, 400);
  const row = await registerDcrClient(v);
  return json(
    {
      client_id: row.clientId,
      client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000),
      client_name: row.name,
      redirect_uris: row.redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    201,
  );
}

export function OPTIONS() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return preflight();
}
