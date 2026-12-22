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
  resolve: vi.fn(),
  sessionReads: vi.fn(),
  clientReads: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({
  getSession: async () => {
    m.sessionReads();
    return m.session;
  },
}));
vi.mock("@/lib/store-selection", () => ({
  listMemberships: async () => (m.membership ? [m.membership] : []),
  resolveMembership: async (userId: string, storeId: string) => {
    m.resolve(userId, storeId);
    return m.membership;
  },
}));
// A role that may connect but holds only ONE read scope. No shipped role is like that yet (owner and admin hold
// every read), so without it the "∩ held by the role" half of the rule could be deleted with every test green.
vi.mock("@/lib/rbac-policy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rbac-policy")>();
  return {
    ...actual,
    can: (role: string, cap: string) =>
      role === "limited" ? ["mcp:connect", "orders:read"].includes(cap) : actual.can(role, cap as never),
  };
});
vi.mock("@/lib/mcp/consent-store", () => ({
  findClient: async (id: string | null) => {
    m.clientReads(id);
    return id === "dcr_x" ? { clientId: "dcr_x", name: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] } : null;
  },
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
  process.env.MCP_STORES = "*";
  m.session = { userId: "u1", storeId: STORE, role: "owner", email: "pemilik@example.test", name: "P" };
  m.membership = { storeId: STORE, name: "Toko", slug: "toko", role: "owner" };
  m.approve.mockClear();
  m.resolve.mockClear();
  m.sessionReads.mockClear();
  m.clientReads.mockClear();
});
afterEach(() => {
  delete process.env.MCP_ISSUER;
  delete process.env.MCP_STORES;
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

type PageParams = Record<string, string | string[] | undefined>;
/** Render the page; a thrown redirect/404 comes back as its digest, a render as the returned element. */
async function page(params: PageParams): Promise<{ digest: string } | { element: { props: Record<string, unknown> } }> {
  const { default: Page } = await import("../../app/oauth/authorize/page");
  try {
    return { element: (await Page({ searchParams: Promise.resolve(params) })) as { props: Record<string, unknown> } };
  } catch (e) {
    const digest = (e as { digest?: string }).digest;
    if (typeof digest === "string") return { digest };
    throw e;
  }
}

describe("consent page", () => {
  it("while dormant: a 404 before it reads the session or the client — signed in or not", async () => {
    delete process.env.MCP_ISSUER;
    for (const session of [m.session, null]) {
      m.session = session;
      const r = await page({ ...FIELDS });
      expect("digest" in r && r.digest).toMatch(/404/);
    }
    expect(m.sessionReads).not.toHaveBeenCalled();
    expect(m.clientReads).not.toHaveBeenCalled();
  });

  it("enabled: a repeated scope or state redirects invalid_request to the client (never widens to all scopes)", async () => {
    for (const repeated of [{ scope: ["bogus:write", "admin:all"] }, { scope: ["orders:read", "orders:read"] }, { state: ["a", "b"] }] as PageParams[]) {
      const r = await page({ ...FIELDS, ...repeated });
      if (!("digest" in r)) throw new Error(`rendered instead of redirecting for ${JSON.stringify(repeated)}`);
      const to = new URL(r.digest.split(";")[2]);
      expect(`${to.origin}${to.pathname}`).toBe(FIELDS.redirect_uri);
      expect(to.searchParams.get("error")).toBe("invalid_request");
      expect(to.searchParams.get("iss")).toBe(ISS);
    }
  });

  it("enabled: a repeated client_id or redirect_uri renders the error page and does not redirect", async () => {
    for (const repeated of [{ client_id: ["dcr_x", "dcr_x"] }, { redirect_uri: [FIELDS.redirect_uri, "https://evil.example/cb"] }] as PageParams[]) {
      const r = await page({ ...FIELDS, ...repeated });
      if (!("element" in r)) throw new Error(`redirected for ${JSON.stringify(repeated)}: ${r.digest}`);
      expect(r.element.props.title).toBe("Permintaan tidak valid");
    }
  });
});

describe("decideMcpAuthorization", () => {
  it("approves: the code goes back to the client with state and iss; only ticked scopes are granted", async () => {
    const to = new URL(await act(form({ decision: "approve", store_id: STORE, grant: ["orders:read"] })));
    expect(`${to.origin}${to.pathname}`).toBe(FIELDS.redirect_uri);
    expect(Object.fromEntries(to.searchParams)).toEqual({ code: "the-code", state: "st-1", iss: ISS });
    expect(m.approve).toHaveBeenCalledTimes(1);
    expect(m.approve.mock.calls[0][0]).toMatchObject({ storeId: STORE, userId: "u1", scopes: ["orders:read"], sessionMfa: false });
    // The membership is looked up for THIS user and the SUBMITTED store, not the session's current store.
    expect(m.resolve).toHaveBeenCalledWith("u1", STORE);
  });

  it("passes whether THIS session proved a second factor (the store re-checks it under a row lock)", async () => {
    m.session = { ...m.session, mfa: true };
    await act(form({ decision: "approve", store_id: STORE, grant: ["orders:read"] }));
    expect(m.approve.mock.calls[0][0]).toMatchObject({ sessionMfa: true });
  });

  it("the submitted store is the one checked, even when it differs from the session's store", async () => {
    const OTHER = "22222222-2222-4222-8222-222222222222";
    m.membership = { storeId: OTHER, name: "Lain", slug: "lain", role: "admin" };
    await act(form({ decision: "approve", store_id: OTHER, grant: ["orders:read"] }));
    expect(m.resolve).toHaveBeenCalledWith("u1", OTHER);
    expect(m.approve.mock.calls[0][0]).toMatchObject({ storeId: OTHER });
  });

  it("a scope the ROLE does not hold is not granted, even when requested and ticked", async () => {
    m.membership = { storeId: STORE, name: "Toko", slug: "toko", role: "limited" };
    await act(form({ decision: "approve", store_id: STORE, grant: ["orders:read", "finance:read"] }));
    expect(m.approve.mock.calls[0][0]).toMatchObject({ scopes: ["orders:read"] });
  });

  it("a repeated authorization parameter in the form is refused back to the client", async () => {
    const f = form({ decision: "approve", store_id: STORE, grant: ["orders:read"] });
    f.append("scope", "customers:read");
    const to = new URL(await act(f));
    expect(to.searchParams.get("error")).toBe("invalid_request");
    expect(m.approve).not.toHaveBeenCalled();
  });

  it("a File smuggled under a parameter name (multipart) counts — it is never dropped to 'once' or 'absent'", async () => {
    const blob = () => new File(["x"], "x.txt");
    // String + File: would collapse to the string if Files were filtered out first.
    const twice = form({ decision: "approve", store_id: STORE, grant: ["orders:read"] });
    twice.append("scope", blob());
    expect(new URL(await act(twice)).searchParams.get("error")).toBe("invalid_request");
    // Only Files: would collapse to "absent" = every read scope.
    const only = form({ decision: "approve", store_id: STORE, grant: ["orders:read"] });
    only.delete("scope");
    only.append("scope", blob());
    expect(new URL(await act(only)).searchParams.get("error")).toBe("invalid_request");
    expect(m.approve).not.toHaveBeenCalled();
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
    // A malformed store id never reaches the lookup — even if the lookup would have said "owner".
    m.membership = { storeId: STORE, name: "Toko", slug: "toko", role: "owner" };
    m.resolve.mockClear();
    await expect(act(form({ decision: "approve", store_id: "not-a-uuid", grant: ["orders:read"] }))).rejects.toThrow();
    expect(m.resolve).not.toHaveBeenCalled();
    expect(m.approve).not.toHaveBeenCalled();
  });

  it("refuses a store that is not on MCP_STORES, even for its owner", async () => {
    const yes = () => act(form({ decision: "approve", store_id: STORE, grant: ["orders:read"] }));
    for (const closed of ["", "22222222-2222-4222-8222-222222222222"]) {
      process.env.MCP_STORES = closed;
      await expect(yes()).rejects.toThrow();
    }
    expect(m.approve).not.toHaveBeenCalled();
    process.env.MCP_STORES = STORE;
    await yes();
    expect(m.approve).toHaveBeenCalledTimes(1);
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
