import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly, textWithoutComments } from "../../../../test/source-code";
import { MCP_PUBLIC_PATHS } from "./public-paths";

/**
 * MCP-3a source guards — the rules a later edit could quietly break (plan §3, §8 "source guards").
 *
 *  1. Every Seller MCP / OAuth / metadata route handler starts with `issuerOr404()`: while `MCP_ISSUER` is unset
 *     the whole surface answers 404 (dormant), whatever the handler would otherwise do.
 *  2. The middleware exempts these paths by EXACT match (`MCP_PUBLIC_PATHS.has(pathname)`), never a prefix —
 *     the `/impersonate` lesson in AGENTS.md — and `/oauth/authorize` is never exempt (it needs the cookie).
 *  3. The exempt list and the route files are the same set: no exempt path without a handler, no handler that
 *     the middleware would bounce to /login.
 *  4. The token store never reads a request, cookie or session, and never opens a tenant transaction: the store
 *     comes from the grant row only.
 *
 * Each check is a pure function of source text, and each is proven red here against a mutated copy.
 */
const ADMIN = join(__dirname, "..", "..");
const ROOTS = ["app/mcp", "app/oauth", "app/.well-known"].map((p) => join(ADMIN, p));

function routeFiles(dir: string): string[] {
  let out: string[] = [];
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out = out.concat(routeFiles(p));
    else if (e === "route.ts") out.push(p);
  }
  return out;
}

/** `app/oauth/token/route.ts` → `/oauth/token`. */
const routePath = (file: string) => "/" + relative(join(ADMIN, "app"), file).split(sep).slice(0, -1).join("/");

const HANDLER = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(/g;
const GATED = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\s*\([^)]*\)\s*\{\s*const\s+r\s*=\s*issuerOr404\s*\(\s*\)\s*;/g;

/** Handlers in the file that do NOT start with `const r = issuerOr404();`. */
export function ungatedHandlers(code: string): string[] {
  const all = [...code.matchAll(HANDLER)].map((m) => m[1]);
  const gated = new Set([...code.matchAll(GATED)].map((m) => m[1]));
  return all.filter((h) => !gated.has(h));
}

/** The middleware exempts MCP paths by exact set membership, and by nothing that matches a prefix. */
export function middlewareExactOnly(code: string, text: string): boolean {
  const exact = /MCP_PUBLIC_PATHS\s*\.\s*has\s*\(\s*pathname\s*\)/.test(code);
  // Literals matter here (a prefix is a string argument), so this half reads the text without comments.
  const prefix = /startsWith\s*\(\s*["'`]\/(?:mcp|oauth|\.well-known)/.test(text);
  return exact && !prefix;
}

/** The token store reads no request, cookie, session or tenant context. */
export function storeIsRequestFree(code: string): string[] {
  return ["headers", "cookies", "getSession", "withCurrentTenant", "withTenant", "requireCapability"].filter((n) =>
    new RegExp(`\\b${n}\\b`).test(code),
  );
}

describe("MCP-3a route guards", () => {
  const files = ROOTS.flatMap(routeFiles);

  it("finds the route files (a guard that scans zero files is green forever)", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it("every handler starts with issuerOr404() — dormant means 404", () => {
    for (const f of files) {
      expect(ungatedHandlers(codeOnly(readFileSync(f, "utf8"))), relative(ADMIN, f)).toEqual([]);
    }
  });

  it("the exempt list equals the set of route files, and never contains /oauth/authorize or a prefix", () => {
    expect(new Set(files.map(routePath))).toEqual(new Set(MCP_PUBLIC_PATHS));
    expect(MCP_PUBLIC_PATHS.has("/oauth/authorize")).toBe(false);
    for (const p of MCP_PUBLIC_PATHS) expect(p.endsWith("/"), p).toBe(false);
  });

  it("middleware.ts exempts by exact membership only", () => {
    const src = readFileSync(join(ADMIN, "middleware.ts"), "utf8");
    expect(middlewareExactOnly(codeOnly(src), textWithoutComments(src))).toBe(true);
  });

  it("oauth-store.ts reads no request, cookie, session or tenant context", () => {
    expect(storeIsRequestFree(codeOnly(readFileSync(join(__dirname, "oauth-store.ts"), "utf8")))).toEqual([]);
  });
});

describe("MCP-3a route guards are proven red on mutated copies", () => {
  it("a handler that does work before the dormant check is caught", () => {
    const ok = codeOnly(`export function GET() { const r = issuerOr404(); if ("response" in r) return r.response; }`);
    const bad = codeOnly(`export async function POST(req) { const body = await req.text(); const r = issuerOr404(); }`);
    expect(ungatedHandlers(ok)).toEqual([]);
    expect(ungatedHandlers(bad)).toEqual(["POST"]);
  });

  it("a prefix exemption, or a missing exact check, is caught", () => {
    const good = `if (MCP_PUBLIC_PATHS.has(pathname)) return next();`;
    const prefix = `if (MCP_PUBLIC_PATHS.has(pathname) || pathname.startsWith("/oauth/")) return next();`;
    const none = `if (pathname === "/mcp") return next();`;
    expect(middlewareExactOnly(codeOnly(good), textWithoutComments(good))).toBe(true);
    expect(middlewareExactOnly(codeOnly(prefix), textWithoutComments(prefix))).toBe(false);
    expect(middlewareExactOnly(codeOnly(none), textWithoutComments(none))).toBe(false);
  });

  it("a store that reads a header or a tenant is caught", () => {
    expect(storeIsRequestFree(codeOnly(`const ip = req.headers.get("x");`))).toEqual(["headers"]);
    expect(storeIsRequestFree(codeOnly(`await withTenant(id, fn);`))).toEqual(["withTenant"]);
    // …but a word in a COMMENT is not code. (String literals are kept by codeOnly, so a string mentioning
    // one of these names would trip the guard — a false alarm in the safe direction.)
    expect(storeIsRequestFree(codeOnly(`// headers, cookies\nconst s = 1;`))).toEqual([]);
  });
});
