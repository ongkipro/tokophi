import { describe, expect, it } from "vitest";
import { parseIssuer, mcpResource, mcpStoreOpen, resourceMetadataUrl } from "./config";
import {
  isValidCodeChallenge,
  pkceS256Matches,
  redirectUriAllowed,
  redirectUriRegistrable,
  sha256Hex,
  newSecret,
  validateDcrBody,
} from "./oauth";
import { authorizationServerMetadata, protectedResourceMetadata } from "./metadata";

describe("PKCE S256 (RFC 7636)", () => {
  // RFC 7636 Appendix B — the published test vector.
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

  it("accepts the RFC 7636 Appendix B vector", () => {
    expect(pkceS256Matches(verifier, challenge)).toBe(true);
    expect(isValidCodeChallenge(challenge)).toBe(true);
  });
  it("refuses a different verifier, and plain (verifier === challenge)", () => {
    expect(pkceS256Matches(verifier.replace("d", "e"), challenge)).toBe(false);
    expect(pkceS256Matches(challenge, challenge)).toBe(false);
  });
  it("refuses a verifier outside 43–128 unreserved characters", () => {
    expect(pkceS256Matches("short", challenge)).toBe(false);
    expect(pkceS256Matches("a".repeat(129), challenge)).toBe(false);
    expect(pkceS256Matches(`${verifier.slice(0, 42)}!`, challenge)).toBe(false);
    expect(pkceS256Matches(null, challenge)).toBe(false);
  });
  it("refuses a malformed challenge", () => {
    expect(isValidCodeChallenge("abc")).toBe(false);
    expect(isValidCodeChallenge(`${challenge}=`)).toBe(false);
  });
});

describe("secrets", () => {
  it("are 256-bit base64url and hash to 64 hex chars", () => {
    const s = newSecret();
    expect(s).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newSecret()).not.toBe(s);
    expect(sha256Hex(s)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("redirect URI matching", () => {
  const claude = "https://claude.ai/api/mcp/auth_callback";
  it("matches an https URI exactly, never by prefix or case", () => {
    expect(redirectUriAllowed([claude], claude)).toBe(true);
    expect(redirectUriAllowed([claude], `${claude}/x`)).toBe(false);
    expect(redirectUriAllowed([claude], `${claude}?a=1`)).toBe(false);
    expect(redirectUriAllowed([claude], "https://claude.ai/api/mcp/AUTH_callback")).toBe(false);
    expect(redirectUriAllowed([claude], "https://claude.ai:443/api/mcp/auth_callback")).toBe(false);
    expect(redirectUriAllowed([claude], "https://evil.example/api/mcp/auth_callback")).toBe(false);
  });
  it("ignores the PORT for an http loopback redirect only (RFC 8252 §7.3, Claude Code)", () => {
    expect(redirectUriAllowed(["http://localhost/callback"], "http://localhost:3118/callback")).toBe(true);
    expect(redirectUriAllowed(["http://127.0.0.1/callback"], "http://127.0.0.1:49152/callback")).toBe(true);
    expect(redirectUriAllowed(["http://localhost/callback"], "http://localhost:3118/other")).toBe(false);
    expect(redirectUriAllowed(["http://localhost/callback"], "http://127.0.0.1:3118/callback")).toBe(false);
    expect(redirectUriAllowed(["http://localhost/callback"], "http://localhost:3118/callback#x")).toBe(false);
    // An https registration never gets the port exception.
    expect(redirectUriAllowed(["https://app.example/cb"], "https://app.example:8443/cb")).toBe(false);
    // A loopback host spelled as a public name does not count.
    expect(redirectUriAllowed(["http://localhost/callback"], "http://localhost.evil.example:80/callback")).toBe(false);
  });
  it("compares the RAW string: only the port may differ (review of MCP-3a)", () => {
    const reg = ["http://localhost/callback"];
    for (const bad of [
      "http://:secret@localhost:3118/callback", // password userinfo
      "http://u@localhost:3118/callback",
      "http://localhost:3118/callback#", // empty fragment
      "http://localhost:3118/callback?", // empty query
      "http://localhost:3118/a/../callback", // dot segment
      "http://localhost:3118/./callback",
      "http://LOCALHOST:3118/callback", // case
      "http://localhost:3118/callback\n", // trailing whitespace
      "http://local\thost:3118/callback",
      " http://localhost:3118/callback",
    ]) {
      expect(redirectUriAllowed(reg, bad), JSON.stringify(bad)).toBe(false);
    }
    expect(redirectUriAllowed(["http://127.0.0.1/callback"], "http://2130706433:3118/callback")).toBe(false); // IPv4 shorthand
    for (const port of ["99999", "65536", "00080", "0", "00000"]) {
      expect(redirectUriAllowed(reg, `http://localhost:${port}/callback`), port).toBe(false);
    }
    expect(redirectUriAllowed(reg, "http://localhost:65535/callback")).toBe(true);
    expect(redirectUriAllowed(["http://[::1]/cb"], "http://[::1]:5000/cb")).toBe(true);
    expect(redirectUriAllowed(["http://localhost/cb?x=1"], "http://localhost:5000/cb?x=1")).toBe(true);
    expect(redirectUriAllowed(["http://localhost/cb?x=1"], "http://localhost:5000/cb?x=2")).toBe(false);
  });
  it("refuses empty or missing", () => {
    expect(redirectUriAllowed([claude], "")).toBe(false);
    expect(redirectUriAllowed([claude], null)).toBe(false);
  });
});

describe("dynamic registration body (RFC 7591, public clients)", () => {
  it("accepts Claude's shape and defaults a blank name", () => {
    const v = validateDcrBody({
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      client_name: "  ",
    });
    expect(v).toEqual({ name: "Asisten AI", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] });
  });
  it("refuses confidential clients, implicit/password grants and bad redirect URIs", () => {
    const base = { redirect_uris: ["https://a.example/cb"] };
    expect(validateDcrBody({ ...base, token_endpoint_auth_method: "client_secret_basic" })).toMatchObject({ error: "invalid_client_metadata" });
    expect(validateDcrBody({ ...base, grant_types: ["password"] })).toMatchObject({ error: "invalid_client_metadata" });
    expect(validateDcrBody({ ...base, response_types: ["token"] })).toMatchObject({ error: "invalid_client_metadata" });
    expect(validateDcrBody({ redirect_uris: ["http://a.example/cb"] })).toMatchObject({ error: "invalid_redirect_uri" });
    expect(validateDcrBody({ redirect_uris: ["https://a.example/cb#frag"] })).toMatchObject({ error: "invalid_redirect_uri" });
    expect(validateDcrBody({ redirect_uris: [] })).toMatchObject({ error: "invalid_redirect_uri" });
    expect(validateDcrBody({ redirect_uris: Array(21).fill("https://a.example/cb") })).toMatchObject({ error: "invalid_redirect_uri" });
    expect(validateDcrBody([])).toMatchObject({ error: "invalid_client_metadata" });
  });
  it("caps the display name at 100 characters", () => {
    const v = validateDcrBody({ redirect_uris: ["https://a.example/cb"], client_name: "x".repeat(500) });
    expect("name" in v && v.name.length).toBe(100);
  });
  it("registrable: https, or http loopback; no userinfo", () => {
    expect(redirectUriRegistrable("http://127.0.0.1/cb")).toBe(true);
    expect(redirectUriRegistrable("https://u:p@a.example/cb")).toBe(false);
    expect(redirectUriRegistrable("javascript:alert(1)")).toBe(false);
    // Only the exact canonical string is stored.
    for (const bad of [
      "https://a.example/cb#",
      " https://a.example/cb",
      "https://a.example/cb\n",
      "https://A.example/cb",
      "https://a.example",
      "https://a.example/x/../cb",
      "http://2130706433/callback",
      "http://localhost/cb#",
      "http://:p@localhost/cb",
    ]) {
      expect(redirectUriRegistrable(bad), JSON.stringify(bad)).toBe(false);
    }
    expect(redirectUriRegistrable("http://localhost:3118/callback")).toBe(true);
    expect(redirectUriRegistrable("https://claude.ai/api/mcp/auth_callback")).toBe(true);
  });
});

describe("issuer (MCP_ISSUER) — the switch and the identity", () => {
  it("accepts an https origin and normalises a trailing slash", () => {
    expect(parseIssuer("https://app.tokophi.com")).toBe("https://app.tokophi.com");
    expect(parseIssuer("https://app.tokophi.com/")).toBe("https://app.tokophi.com");
    expect(parseIssuer("http://localhost:3000")).toBe("http://localhost:3000");
  });
  it("is dormant (null) for empty, http on a public host, a path, a query or userinfo", () => {
    for (const bad of [undefined, "", "  ", "http://app.tokophi.com", "https://app.tokophi.com/x", "https://app.tokophi.com?a", "https://u@app.tokophi.com", "not a url"]) {
      expect(parseIssuer(bad)).toBeNull();
    }
  });
  it("derives the resource and its RFC 9728 metadata URL", () => {
    expect(mcpResource("https://app.tokophi.com")).toBe("https://app.tokophi.com/mcp");
    expect(resourceMetadataUrl("https://app.tokophi.com")).toBe("https://app.tokophi.com/.well-known/oauth-protected-resource/mcp");
  });
});

describe("MCP_STORES — which stores may use it", () => {
  it("opens nothing when empty, the listed ids only, and every store for *", () => {
    for (const none of [undefined, "", " , "]) expect(mcpStoreOpen("aa-1", none)).toBe(false);
    expect(mcpStoreOpen("aa-1", "bb-2, AA-1")).toBe(true);
    expect(mcpStoreOpen("aa-1", "aa-10")).toBe(false);
    expect(mcpStoreOpen("aa-1", "*")).toBe(true);
  });
});

describe("metadata documents", () => {
  const iss = "https://app.tokophi.com";
  it("protected resource names the exact resource and the issuer first", () => {
    const m = protectedResourceMetadata(iss);
    expect(m.resource).toBe(`${iss}/mcp`);
    expect(m.authorization_servers[0]).toBe(iss);
  });
  it("authorization server advertises S256 and public clients only, and no write scope", () => {
    const m = authorizationServerMetadata(iss);
    expect(m.code_challenge_methods_supported).toEqual(["S256"]);
    expect(m.token_endpoint_auth_methods_supported).toEqual(["none"]);
    expect(m.scopes_supported.every((s) => s.endsWith(":read"))).toBe(true);
  });
});
