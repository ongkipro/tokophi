import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * MCP-3a at the HTTP layer: the route handlers themselves, called with real `Request`s.
 *   · dormant (`MCP_ISSUER` unset or invalid): EVERY verb of EVERY route answers 404 — OPTIONS included;
 *   · enabled: the token endpoint refuses anything but form-urlencoded, every token response is `no-store`,
 *     `/mcp` answers 401 with the RFC 9728 pointer, metadata names the configured issuer (not the Host header).
 * No database is reached: every request here is refused before the store (the store is mocked to prove it).
 */
vi.mock("./oauth-store", () => ({
  exchangeAuthorizationCode: vi.fn(async () => ({ ok: false, error: "invalid_grant", error_description: "mock" })),
  rotateRefreshToken: vi.fn(async () => ({ ok: false, error: "invalid_grant", error_description: "mock" })),
  registerDcrClient: vi.fn(async () => {
    throw new Error("the store must not be reached in this test");
  }),
  revokeToken: vi.fn(async () => undefined),
}));
vi.mock("@tokophi/lib/cache", () => ({ rateLimit: () => ({ ok: true, remaining: 1, retryAfterMs: 0 }) }));

const ROUTES = {
  "/mcp": () => import("../../app/mcp/route"),
  "/oauth/token": () => import("../../app/oauth/token/route"),
  "/oauth/register": () => import("../../app/oauth/register/route"),
  "/oauth/revoke": () => import("../../app/oauth/revoke/route"),
  "/.well-known/oauth-authorization-server": () => import("../../app/.well-known/oauth-authorization-server/route"),
  "/.well-known/oauth-protected-resource": () => import("../../app/.well-known/oauth-protected-resource/route"),
  "/.well-known/oauth-protected-resource/mcp": () => import("../../app/.well-known/oauth-protected-resource/mcp/route"),
};
const VERBS = ["GET", "POST", "OPTIONS"] as const;
type Handler = (req: Request) => Response | Promise<Response>;

const req = (path: string, method: string, init: RequestInit = {}) =>
  new Request(`https://attacker.example${path}`, { method, headers: { host: "attacker.example" }, ...init });

afterEach(() => {
  delete process.env.MCP_ISSUER;
});

describe("dormant: every verb of every MCP route is 404", () => {
  for (const issuer of [undefined, "", "http://app.tokophi.com", "https://app.tokophi.com/x"]) {
    it(`MCP_ISSUER=${JSON.stringify(issuer)}`, async () => {
      if (issuer === undefined) delete process.env.MCP_ISSUER;
      else process.env.MCP_ISSUER = issuer;
      let checked = 0;
      for (const [path, load] of Object.entries(ROUTES)) {
        const mod = (await load()) as unknown as Record<string, Handler | undefined>;
        for (const verb of VERBS) {
          const h = mod[verb];
          if (!h) continue;
          const res = await h(req(path, verb, verb === "POST" ? { body: "x" } : {}));
          expect(res.status, `${verb} ${path}`).toBe(404);
          checked++;
        }
      }
      expect(checked).toBeGreaterThanOrEqual(15);
    });
  }
});

describe("enabled", () => {
  const ISS = "https://app.tokophi.com";

  it("/mcp answers 401 pointing at the CONFIGURED issuer's metadata, not the Host", async () => {
    process.env.MCP_ISSUER = ISS;
    const { POST } = await ROUTES["/mcp"]();
    const res = await POST(req("/mcp", "POST", { body: "{}" }));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${ISS}/.well-known/oauth-protected-resource/mcp"`);
  });

  it("metadata names the configured resource and issuer", async () => {
    process.env.MCP_ISSUER = ISS;
    const prm = await (await ROUTES["/.well-known/oauth-protected-resource/mcp"]()).GET().json();
    expect(prm).toMatchObject({ resource: `${ISS}/mcp`, authorization_servers: [ISS] });
    const asm = await (await ROUTES["/.well-known/oauth-authorization-server"]()).GET().json();
    expect(asm).toMatchObject({ issuer: ISS, token_endpoint: `${ISS}/oauth/token` });
  });

  it("the token endpoint refuses JSON and unknown grants, always with Cache-Control: no-store", async () => {
    process.env.MCP_ISSUER = ISS;
    const { POST } = await ROUTES["/oauth/token"]();
    const store = await import("./oauth-store");
    const exchange = vi.mocked(store.exchangeAuthorizationCode);
    exchange.mockClear();
    // A complete, well-formed FORM body sent as JSON: refused for its content type alone, the store never called.
    const formBody = "grant_type=authorization_code&code=c&code_verifier=v&redirect_uri=r&client_id=i&resource=x";
    const asJson = await POST(req("/oauth/token", "POST", { body: formBody, headers: { "content-type": "application/json" } }));
    expect(asJson.status).toBe(400);
    expect(await asJson.json()).toMatchObject({ error: "invalid_request" });
    expect(asJson.headers.get("cache-control")).toBe("no-store");
    expect(exchange).not.toHaveBeenCalled();
    const form = { "content-type": "application/x-www-form-urlencoded" };
    const pw = await POST(req("/oauth/token", "POST", { body: "grant_type=password", headers: form }));
    expect(await pw.json()).toMatchObject({ error: "unsupported_grant_type" });
    expect(pw.headers.get("cache-control")).toBe("no-store");
    const code = await POST(req("/oauth/token", "POST", { body: "grant_type=authorization_code&code=x", headers: form }));
    expect(code.status).toBe(400);
    expect(await code.json()).toMatchObject({ error: "invalid_grant" });
    expect(code.headers.get("cache-control")).toBe("no-store");
  });

  it("revocation: form only, token required, then 200 with no body whatever the token was", async () => {
    process.env.MCP_ISSUER = ISS;
    const store = await import("./oauth-store");
    const revoke = vi.mocked(store.revokeToken);
    revoke.mockClear();
    const { POST } = await ROUTES["/oauth/revoke"]();
    const form = { "content-type": "application/x-www-form-urlencoded" };
    expect((await POST(req("/oauth/revoke", "POST", { body: "token=t&client_id=c", headers: { "content-type": "application/json" } }))).status).toBe(400);
    expect((await POST(req("/oauth/revoke", "POST", { body: "client_id=c", headers: form }))).status).toBe(400);
    expect(revoke).not.toHaveBeenCalled();
    const ok = await POST(req("/oauth/revoke", "POST", { body: "token=t&client_id=c&token_type_hint=refresh_token", headers: form }));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("");
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(revoke).toHaveBeenCalledWith({ token: "t", clientId: "c" });
  });

  it("metadata advertises the revocation endpoint and RFC 9207 iss", async () => {
    process.env.MCP_ISSUER = ISS;
    const asm = await (await ROUTES["/.well-known/oauth-authorization-server"]()).GET().json();
    expect(asm).toMatchObject({
      revocation_endpoint: `${ISS}/oauth/revoke`,
      revocation_endpoint_auth_methods_supported: ["none"],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
      token_endpoint_auth_methods_supported: ["none"],
    });
  });

  it("registration refuses a non-JSON body and a bad redirect before reaching the store", async () => {
    process.env.MCP_ISSUER = ISS;
    const { POST } = await ROUTES["/oauth/register"]();
    expect((await POST(req("/oauth/register", "POST", { body: "nope" }))).status).toBe(400);
    const bad = await POST(req("/oauth/register", "POST", { body: JSON.stringify({ redirect_uris: ["https://a.example/cb#"] }) }));
    expect(await bad.json()).toMatchObject({ error: "invalid_redirect_uri" });
  });
});
