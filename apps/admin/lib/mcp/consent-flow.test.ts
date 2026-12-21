import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * MCP-3b: the consent flow's behaviour, driven through the real middleware and the real approve action.
 *
 * Middleware (plan §3, §4.5):
 *   · `/oauth/authorize` is NOT exempt — signed out, it goes to /login like any panel page, and (only while MCP
 *     is enabled) the authorize query is parked in the resume cookie;
 *   · `/oauth/revoke` IS exempt (no cookie by design).
 * Approve action (plan §4.5, §4.6):
 *   · an impersonation session is refused before anything is written;
 *   · the store must be a membership of THIS user whose role holds `mcp:connect`;
 *   · granted scopes = requested ∩ ticked ∩ held by the role; none ticked → back to the page, nothing written;
 *   · "Tolak" answers access_denied to the client with state and iss.
 */
const m = vi.hoisted(() => ({
  session: null as null | Record<string, unknown>,
  membership: null as null | { storeId: string; name: string; slug: string; role: string },
  approve: vi.fn(async (_x: Record<string, unknown>) => "the-code"),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getSession: async () => m.session }));
vi.mock("@/lib/store-selection", () => ({ resolveMembership: async () => m.membership }));
vi.mock("@/lib/mcp/consent-store", () => ({
  findClient: async (id: string | null) =>
    id === "dcr_x" ? { clientId: "dcr_x", name: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] } : null,
  approveAuthorization: m.approve,
}));

const ISS = "https://app.tokophi.com";
const STORE = "11111111-1111-4111-8111-111111111111";
const FIELDS: Record<string, string> = {
  response_type: "code",
  client_id: "dcr_x",
  redirect_uri: "https://claude.ai/api/mcp/auth_callback",
  code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  code_challenge_method: "S256",
  scope: "orders:read finance:read",
  state: "st-1",
  resource: `${ISS}/mcp`,
};
function form(extra: Record<string, string | string[]> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ ...FIELDS, ...extra })) {
    for (const one of Array.isArray(v) ? v : [v]) f.append(k, one);
  }
  return f;
}
/** Run the action; return where it redirected (Next's redirect() throws a NEXT_REDIRECT error). */
async function act(f: FormData): Promise<string> {
  const { decideMcpAuthorization } = await import("@/lib/actions/mcp-consent");
  try {
    await decideMcpAuthorization(f);
  } catch (e) {
    const digest = (e as { digest?: string }).digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw e;
  }
  throw new Error("the action returned without redirecting");
}

beforeEach(() => {
  process.env.MCP_ISSUER = ISS;
  m.session = { userId: "u1", storeId: STORE, role: "owner", email: "pemilik@example.test", name: "P" };
  m.membership = { storeId: STORE, name: "Toko", slug: "toko", role: "owner" };
  m.approve.mockClear();
});
afterEach(() => {
  delete process.env.MCP_ISSUER;
});

describe("middleware", () => {
  const run = async (path: string) => {
    const { middleware } = await import("../../middleware");
    return middleware(new NextRequest(`https://app.tokophi.com${path}`));
  };

  it("signed out on /oauth/authorize → /login, with the query parked while MCP is enabled", async () => {
    const res = await run("/oauth/authorize?client_id=dcr_x&state=s");
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    const parked = res.cookies.get("mcp_authorize");
    expect(parked?.value).toBe("client_id=dcr_x&state=s");
    expect(parked?.httpOnly).toBe(true);
    expect(parked?.maxAge).toBe(600);
  });

  it("parks nothing while dormant, and nothing for any other page", async () => {
    delete process.env.MCP_ISSUER;
    expect((await run("/oauth/authorize?client_id=x")).cookies.get("mcp_authorize")).toBeUndefined();
    process.env.MCP_ISSUER = ISS;
    const other = await run("/pesanan?client_id=x");
    expect(other.status).toBe(307);
    expect(other.cookies.get("mcp_authorize")).toBeUndefined();
  });

  it("lets /oauth/revoke through without a session (its own handler 404s while dormant)", async () => {
    const res = await run("/oauth/revoke");
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });
});

describe("decideMcpAuthorization", () => {
  it("approves: the code goes back to the client with state and iss; only ticked scopes are granted", async () => {
    const to = new URL(await act(form({ decision: "approve", store_id: STORE, grant: ["orders:read"] })));
    expect(`${to.origin}${to.pathname}`).toBe(FIELDS.redirect_uri);
    expect(Object.fromEntries(to.searchParams)).toEqual({ code: "the-code", state: "st-1", iss: ISS });
    expect(m.approve).toHaveBeenCalledTimes(1);
    expect(m.approve.mock.calls[0][0]).toMatchObject({ storeId: STORE, userId: "u1", scopes: ["orders:read"] });
  });

  it("a ticked scope that was never requested is not granted", async () => {
    await act(form({ decision: "approve", store_id: STORE, grant: ["orders:read", "customers:read"] }));
    expect(m.approve.mock.calls[0][0]).toMatchObject({ scopes: ["orders:read"] });
  });

  it("refuses an impersonation session before writing anything", async () => {
    m.session = { ...m.session, imp: { operatorId: "op", operatorEmail: "op@tokophi.com", grantId: "g" } };
    await expect(act(form({ decision: "approve", store_id: STORE, grant: ["orders:read"] }))).rejects.toThrow(/impersonate/);
    expect(m.approve).not.toHaveBeenCalled();
  });

  it("refuses a store the user is not a member of, or one where the role cannot connect", async () => {
    m.membership = null;
    await expect(act(form({ decision: "approve", store_id: STORE, grant: ["orders:read"] }))).rejects.toThrow();
    m.membership = { storeId: STORE, name: "Toko", slug: "toko", role: "staff" };
    await expect(act(form({ decision: "approve", store_id: STORE, grant: ["orders:read"] }))).rejects.toThrow();
    await expect(act(form({ decision: "approve", store_id: "not-a-uuid", grant: ["orders:read"] }))).rejects.toThrow();
    expect(m.approve).not.toHaveBeenCalled();
  });

  it("no scope ticked → back to the consent page with a hint, nothing written", async () => {
    const to = await act(form({ decision: "approve", store_id: STORE }));
    expect(to.startsWith("/oauth/authorize?")).toBe(true);
    expect(new URLSearchParams(to.split("?")[1]).get("galat")).toBe("izin");
    expect(m.approve).not.toHaveBeenCalled();
  });

  it("Tolak answers access_denied with state and iss, and writes nothing", async () => {
    const to = new URL(await act(form({ decision: "deny", store_id: STORE, grant: ["orders:read"] })));
    expect(Object.fromEntries(to.searchParams)).toEqual({ error: "access_denied", state: "st-1", iss: ISS });
    expect(m.approve).not.toHaveBeenCalled();
  });

  it("a forged form with an unregistered redirect URI is refused without redirecting there", async () => {
    await expect(act(form({ decision: "approve", store_id: STORE, redirect_uri: "https://evil.example/cb" }))).rejects.toThrow();
    expect(m.approve).not.toHaveBeenCalled();
  });
});
