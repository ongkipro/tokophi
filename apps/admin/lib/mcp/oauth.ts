import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Pure OAuth 2.1 helpers for the Seller MCP authorization server. No I/O — every rule here is unit-tested in
 * `oauth.test.ts`. Sources: MCP spec 2025-11-25 Authorization; RFC 7636 (PKCE); RFC 8252 §7.3 (loopback);
 * RFC 7591 (dynamic registration). See plan §4.1.
 */

/** 256-bit random, base64url. Used for codes, access tokens, refresh tokens and DCR client ids. */
export function newSecret(): string {
  return randomBytes(32).toString("base64url");
}

/** Only this is stored; the secret itself lives with the client. */
export function sha256Hex(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** RFC 7636 §4.1: 43–128 chars of [A-Z a-z 0-9 - . _ ~]. */
const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/;
/** An S256 challenge is base64url(sha256) = exactly 43 chars. */
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

export function isValidCodeChallenge(challenge: string | null | undefined): boolean {
  return typeof challenge === "string" && CHALLENGE_RE.test(challenge);
}

/** PKCE S256 only (`plain` is refused by OAuth 2.1 and by migration 0144). Constant-time comparison. */
export function pkceS256Matches(verifier: string | null | undefined, challenge: string): boolean {
  if (typeof verifier !== "string" || !VERIFIER_RE.test(verifier)) return false;
  if (!CHALLENGE_RE.test(challenge)) return false;
  const computed = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

function parseUrl(v: string): URL | null {
  try {
    return new URL(v);
  } catch {
    return null;
  }
}

/**
 * An http loopback redirect, read from the RAW string (never from a parsed URL: WHATWG parsing normalises dot
 * segments, empty `?`/`#`, case, IPv4 shorthand like `2130706433` and stray whitespace, and every one of those
 * would let a different string "match"). Groups: host, optional port, the rest (path + query). No `#`, no `@`,
 * no whitespace anywhere.
 */
const LOOPBACK_RAW = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::([1-9]\d{0,4}))?(\/[^#@\s]*)$/;

/** The loopback URI with its port removed, or null when it is not a raw http loopback URI. */
function loopbackWithoutPort(v: string): string | null {
  const m = LOOPBACK_RAW.exec(v);
  if (!m) return null;
  // A real, canonical port: 1–65535 with no leading zero (`:00080` would normalise away in a URL parser).
  if (m[2] !== undefined && Number(m[2]) > 65535) return null;
  if (m[3].split(/[?]/)[0].split("/").some((seg) => seg === "." || seg === "..")) return null;
  return `http://${m[1]}${m[3]}`;
}

/**
 * Is `presented` one of the client's registered redirect URIs?
 *
 * Exact string match (MCP spec / OAuth 2.1). The ONE exception is RFC 8252 §7.3: for an `http` LOOPBACK
 * redirect the port is ignored, because a native client (Claude Code) binds a fresh port per session while its
 * metadata declares `http://localhost/callback`. Scheme, host, path and query must still match exactly; a
 * non-loopback URI never gets the exception.
 */
export function redirectUriAllowed(registered: readonly string[], presented: string | null | undefined): boolean {
  if (typeof presented !== "string" || presented.length === 0) return false;
  if (registered.includes(presented)) return true;
  const p = loopbackWithoutPort(presented);
  if (!p) return false;
  return registered.some((r) => loopbackWithoutPort(r) === p);
}

/**
 * A redirect URI a client may register: https, or a raw http loopback URI; no `#` (even empty), no userinfo,
 * no whitespace, and already in canonical form (`new URL(v).href === v`), so the stored string is exactly the
 * string a later exact match compares against.
 */
export function redirectUriRegistrable(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 2000 || v.includes("#") || /\s/.test(v)) return false;
  if (loopbackWithoutPort(v) !== null) return parseUrl(v)?.href === v;
  const u = parseUrl(v);
  if (!u || u.protocol !== "https:" || u.username || u.password) return false;
  return u.href === v;
}

export type DcrInput = { name: string; redirectUris: string[] };
export type DcrError = { error: "invalid_redirect_uri" | "invalid_client_metadata"; error_description: string };

/**
 * Validate an RFC 7591 registration body for a PUBLIC client (token_endpoint_auth_method `none`, the only one
 * we support). Unknown fields are ignored, as RFC 7591 §2 allows; fields we do read are checked strictly.
 */
export function validateDcrBody(body: unknown): DcrInput | DcrError {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "invalid_client_metadata", error_description: "body must be a JSON object" };
  }
  const b = body as Record<string, unknown>;
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 20) {
    return { error: "invalid_redirect_uri", error_description: "redirect_uris must list 1-20 URIs" };
  }
  if (!uris.every(redirectUriRegistrable)) {
    return { error: "invalid_redirect_uri", error_description: "each redirect URI must be https, or http on a loopback host, without a fragment" };
  }
  const method = b.token_endpoint_auth_method;
  if (method !== undefined && method !== "none") {
    return { error: "invalid_client_metadata", error_description: "only token_endpoint_auth_method=none (public client) is supported" };
  }
  const grants = b.grant_types;
  if (grants !== undefined && (!Array.isArray(grants) || !grants.every((g) => g === "authorization_code" || g === "refresh_token"))) {
    return { error: "invalid_client_metadata", error_description: "grant_types may contain only authorization_code and refresh_token" };
  }
  const responses = b.response_types;
  if (responses !== undefined && (!Array.isArray(responses) || !responses.every((r) => r === "code"))) {
    return { error: "invalid_client_metadata", error_description: "response_types may contain only code" };
  }
  const rawName = typeof b.client_name === "string" ? b.client_name.trim() : "";
  // The name is shown on the consent screen next to the redirect host (plan §4.5); cap it, never trust it.
  const name = (rawName || "Asisten AI").slice(0, 100);
  return { name, redirectUris: [...new Set(uris as string[])] };
}

/** `scope` on the wire is space-separated. */
export function scopeString(scopes: readonly string[]): string {
  return scopes.join(" ");
}
