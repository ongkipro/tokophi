import { describe, expect, it } from "vitest";
import { MCP_READ_SCOPES } from "./config";
import { authorizeRedirect, requestedScopes, validateAuthorize, type AuthorizeClient } from "./authorize";
import { MCP_AUTHORIZE_PATH, resumeTarget, resumeValue } from "./resume";

/**
 * MCP-3b: the authorization request, as pure rules (plan §4.5, OAuth 2.1 §4.1.2.1, RFC 8707, RFC 9207).
 * The page and the approve action both run `validateAuthorize`, so these cases bind both.
 */
const ISS = "https://app.tokophi.com";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const CLIENT: AuthorizeClient = { clientId: "dcr_x", name: "Claude", redirectUris: [REDIRECT, "http://localhost/callback"] };
const GOOD = {
  response_type: "code",
  client_id: "dcr_x",
  redirect_uri: REDIRECT,
  code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  code_challenge_method: "S256",
  scope: "orders:read catalog:read",
  state: "st-1",
  resource: `${ISS}/mcp`,
};
const run = (over: Partial<Record<keyof typeof GOOD, string | string[] | null>> = {}, client: AuthorizeClient | null = CLIENT) => {
  const p: Record<string, string | string[] | null> = { ...GOOD, ...over };
  return validateAuthorize((k) => p[k] ?? null, client, ISS);
};
const errorOf = (o: ReturnType<typeof run>) => {
  if (o.kind !== "redirect") throw new Error(`expected a redirect, got ${o.kind}`);
  const u = new URL(o.url);
  return { base: `${u.origin}${u.pathname}`, error: u.searchParams.get("error"), state: u.searchParams.get("state"), iss: u.searchParams.get("iss") };
};

describe("validateAuthorize", () => {
  it("accepts a well-formed request", () => {
    const o = run();
    expect(o).toEqual({
      kind: "ok",
      req: {
        clientId: "dcr_x",
        clientName: "Claude",
        redirectUri: REDIRECT,
        codeChallenge: GOOD.code_challenge,
        state: "st-1",
        scopes: ["orders:read", "catalog:read"],
        resource: `${ISS}/mcp`,
      },
    });
    // RFC 8252 loopback: any port on a registered loopback redirect.
    expect(run({ redirect_uri: "http://localhost:51234/callback" }).kind).toBe("ok");
  });

  it("NEVER redirects to an unknown client or an unregistered redirect URI (no open redirector)", () => {
    expect(run({}, null)).toMatchObject({ kind: "fatal" });
    expect(run({ client_id: "dcr_other" })).toMatchObject({ kind: "fatal" });
    expect(run({ client_id: null })).toMatchObject({ kind: "fatal" });
    expect(run({ redirect_uri: "https://evil.example/cb" })).toMatchObject({ kind: "fatal" });
    expect(run({ redirect_uri: null })).toMatchObject({ kind: "fatal" });
    // Even when every OTHER parameter is also wrong, the unregistered URI decides first.
    expect(run({ redirect_uri: "https://evil.example/cb", response_type: "token", resource: null })).toMatchObject({ kind: "fatal" });
  });

  it("sends every other refusal back to the client's redirect URI with state and iss", () => {
    const cases: [Partial<Record<keyof typeof GOOD, string | null>>, string][] = [
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ response_type: null }, "unsupported_response_type"],
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ code_challenge_method: null }, "invalid_request"],
      [{ code_challenge: "short" }, "invalid_request"],
      [{ code_challenge: null }, "invalid_request"],
      [{ resource: null }, "invalid_request"],
      [{ resource: "" }, "invalid_request"],
      [{ resource: "https://evil.example/mcp" }, "invalid_target"],
      [{ resource: `${ISS}/mcp/` }, "invalid_target"],
      [{ scope: "admin:all" }, "invalid_scope"],
      [{ state: "x".repeat(1001) }, "invalid_request"],
    ];
    for (const [over, error] of cases) {
      const e = errorOf(run(over));
      expect(e, JSON.stringify(over).slice(0, 80)).toMatchObject({ base: REDIRECT, error, iss: ISS });
      if (!("state" in over)) expect(e.state).toBe("st-1");
    }
  });

  it("refuses a REPEATED parameter instead of collapsing it (RFC 6749 §3.1) — review of MCP-3b", () => {
    // A repeated scope must not become "absent", which would mean every read scope.
    const scope = errorOf(run({ scope: ["bogus:write", "admin:all"] }));
    expect(scope).toMatchObject({ base: REDIRECT, error: "invalid_request", state: "st-1", iss: ISS });
    expect(errorOf(run({ scope: ["orders:read", "orders:read"] })).error).toBe("invalid_request");
    // A repeated state has no single value to echo back.
    expect(errorOf(run({ state: ["a", "b"] }))).toMatchObject({ error: "invalid_request", state: null });
    for (const k of ["response_type", "code_challenge", "code_challenge_method", "resource"] as const) {
      expect(errorOf(run({ [k]: [GOOD[k], GOOD[k]] })).error, k).toBe("invalid_request");
    }
    // Repeated identity of the redirect target: never redirect at all.
    expect(run({ client_id: ["dcr_x", "dcr_x"] })).toMatchObject({ kind: "fatal" });
    expect(run({ redirect_uri: [REDIRECT, "https://evil.example/cb"] })).toMatchObject({ kind: "fatal" });
  });

  it("keeps a query the client registered on its redirect URI", () => {
    expect(authorizeRedirect("https://a.example/cb?x=1", { code: "c", state: null, iss: ISS })).toBe(
      "https://a.example/cb?x=1&code=c&iss=https%3A%2F%2Fapp.tokophi.com",
    );
  });
});

describe("requestedScopes", () => {
  it("absent or empty = every read scope; unknown names are dropped; nothing known = null", () => {
    expect(requestedScopes(null)).toEqual([...MCP_READ_SCOPES]);
    expect(requestedScopes("")).toEqual([...MCP_READ_SCOPES]);
    expect(requestedScopes("offline_access finance:read")).toEqual(["finance:read"]);
    expect(requestedScopes("orders:write")).toBeNull();
  });
});

describe("resume after sign-in (no open redirect)", () => {
  it("parks only the query and always returns to the consent path", () => {
    const v = resumeValue("?client_id=a&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb");
    expect(v).toBe("client_id=a&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb");
    expect(resumeTarget(v)).toBe(`${MCP_AUTHORIZE_PATH}?client_id=a&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb`);
    // A planted value cannot change the path or the host.
    for (const planted of ["//evil.example", "https://evil.example/x", "/../../login", "\\\\evil.example"]) {
      const t = resumeTarget(planted);
      expect(t, planted).not.toBeNull();
      expect(t!.startsWith(`${MCP_AUTHORIZE_PATH}?`), planted).toBe(true);
    }
  });
  it("refuses empty and over-long values", () => {
    expect(resumeValue("")).toBeNull();
    expect(resumeValue(`?a=${"x".repeat(3001)}`)).toBeNull();
    expect(resumeTarget(undefined)).toBeNull();
    expect(resumeTarget("")).toBeNull();
    expect(resumeTarget(`a=${"x".repeat(3001)}`)).toBeNull();
  });
});
