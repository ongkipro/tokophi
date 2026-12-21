import { NextResponse } from "next/server";
import { CORS, issuerOr404, json, limited, preflight, readCapped } from "@/lib/mcp/http";
import { revokeToken } from "@/lib/mcp/oauth-store";

export const dynamic = "force-dynamic";

/**
 * RFC 7009 token revocation for the Seller MCP (plan §3). Public clients: `client_id` in the form body, no
 * secret. The answer is 200 with an empty body whether or not anything was revoked (an unknown, foreign or
 * already-dead token is not an error, §2.2) — so it tells a caller nothing about tokens it does not hold.
 * A refresh token ends the whole connection; an access token ends only itself.
 */
export async function POST(req: Request) {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  const tooMany = limited(req, "mcp_revoke", 30, 60_000);
  if (tooMany) return tooMany;

  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") {
    return json({ error: "invalid_request", error_description: "use application/x-www-form-urlencoded" }, 400);
  }
  const text = await readCapped(req);
  if (text === null) return json({ error: "invalid_request", error_description: "request body too large" }, 413);
  const f = new URLSearchParams(text);
  if (!f.get("token")) return json({ error: "invalid_request", error_description: "token is required" }, 400);

  await revokeToken({ token: f.get("token"), clientId: f.get("client_id") });
  return new NextResponse(null, { status: 200, headers: { ...CORS, "Cache-Control": "no-store" } });
}

export function OPTIONS() {
  const r = issuerOr404();
  if ("response" in r) return r.response;
  return preflight();
}
