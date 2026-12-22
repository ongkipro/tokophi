import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { authSecretBytes } from "@tokophi/lib/secret";
import { sessionCookieOptions } from "@tokophi/lib/session-cookie";
import { MCP_PUBLIC_PATHS } from "@/lib/mcp/public-paths";
import { MCP_AUTHORIZE_PATH, MCP_RESUME_COOKIE, MCP_RESUME_MAX_AGE, resumeValue } from "@/lib/mcp/resume";
import { mcpIssuer } from "@/lib/mcp/config";

// Edge-safe: only verifies the session JWT (no DB). Password check happens in the
// signIn server action (Node runtime). `secret` is lazy (throws in prod if AUTH_SECRET is unset,
// never at build) — see @tokophi/lib/secret.
const secret = () => authSecretBytes();

// Nothing in the merchant admin may be indexed. next.config.ts sets X-Robots-Tag for everything
// the router serves, but a middleware redirect/rewrite short-circuits that — so stamp it here too.
function noRobots(res: NextResponse) {
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

export async function middleware(req: NextRequest) {
  const token = req.cookies.get("session")?.value;
  let valid = false;
  if (token) {
    try {
      await jwtVerify(token, secret(), { algorithms: ["HS256"] });
      valid = true;
    } catch {
      valid = false;
    }
  }
  const { pathname } = req.nextUrl;
  const isLogin = pathname === "/login";
  // Public self-serve signup + the Google OAuth code-flow routes (start/callback) — all must run
  // unauthenticated: they are what *creates* the session.
  const isDaftar = pathname === "/daftar";
  const isGoogleAuth = pathname.startsWith("/api/auth/google/");
  // /impersonate spends a one-time, server-side exchange handle (from the super-admin) for a session
  // cookie on THIS domain — must run unauthenticated (cross-subdomain cookies aren't shared).
  // ⚠️ EXACT MATCH, NOT A PREFIX, AND THAT IS LOAD-BEARING: `/impersonate/exit` is the other half of
  // this feature and it must stay BEHIND the gate — it reads the session it is about to end, in
  // order to name the operator in the audit line. A `startsWith` here would exempt it, and the exit
  // would then log nothing. (Same class as the `/tema` prefix that ate its own index page.)
  const isImpersonate = pathname === "/impersonate";
  // Password reset by email (0145): both steps are for somebody who cannot sign in. EXACT match, same reason.
  // They stay open with a live session too: an emailed link must work in the browser that is still signed in.
  if (pathname === "/lupa-sandi" || pathname === "/atur-sandi") {
    const res = noRobots(NextResponse.next());
    // The link's token is in the URL. `same-origin`, not `no-referrer`: the latter turns a form POST's Origin
    // into "null", which Next refuses for a server action.
    res.headers.set("Referrer-Policy", "same-origin");
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
  // Seller MCP OAuth/metadata/endpoint: no cookie by design; each route 404s itself while MCP is dormant.
  if (MCP_PUBLIC_PATHS.has(pathname)) return noRobots(NextResponse.next());
  if (!valid && !isLogin && !isDaftar && !isGoogleAuth && !isImpersonate) {
    if (pathname.startsWith("/api/public/") || pathname.startsWith("/api/cron/")) {
      // Public & Cron APIs handle their own secret/public gates inside handlers
    } else if (pathname.startsWith("/api/")) {
      return noRobots(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    } else {
      const res = NextResponse.redirect(new URL("/login", req.url));
      // Seller MCP consent: park the authorize query so sign-in can come back to it (lib/mcp/resume.ts).
      // The consent page itself stays BEHIND this gate — it is never exempt.
      if (pathname === MCP_AUTHORIZE_PATH && mcpIssuer()) {
        const v = resumeValue(req.nextUrl.search);
        if (v) res.cookies.set(MCP_RESUME_COOKIE, v, sessionCookieOptions(MCP_RESUME_MAX_AGE));
      }
      return noRobots(res);
    }
  }
  if (valid && (isLogin || isDaftar)) {
    return noRobots(NextResponse.redirect(new URL("/", req.url)));
  }

  // Shopify-style store context in the URL: /store/{slug}/{rest} serves the internal route /{rest}.
  // The store is still scoped by the session (RLS enforces regardless), so the slug is a display/
  // deep-link handle — passed as a header for the layout to validate/label. Backward-compatible:
  // the un-prefixed routes (/produk, …) keep working.
  const m = pathname.match(/^\/store\/([^/]+)(\/.*)?$/);
  if (m) {
    const url = req.nextUrl.clone();
    url.pathname = m[2] || "/";
    const res = NextResponse.rewrite(url);
    res.headers.set("x-tokophi-store", m[1]);
    return noRobots(res);
  }
  return noRobots(NextResponse.next());
}

export const config = {
  // Protect everything except Next internals, static files, public product images,
  // the public storefront-facing API (e.g. /api/public/ongkir), and robots.txt (which must be
  // served to crawlers, not redirected to /login). Routes excluded here still get the
  // X-Robots-Tag header from next.config.ts `headers()`.
  //
  // ⚠️ `api/health/` is excluded for the same reason as `api/cron/`: it is asked BY A MACHINE that
  // holds no session — right after a deploy, to find out whether the environment actually arrived
  // (N60). Left inside the matcher it answered **307 to /login**, which a `curl` reads as "fine" —
  // measured while building it. It carries its own gate (`CRON_SECRET`, fail-closed in production),
  // so leaving the matcher does not leave it open.
  // `icon.svg` is the tab icon (app/icon.svg): inside the matcher it answered 307 to /login, so the
  // sign-in page had no icon (measured 2026-12-19). It is a static file with no data.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt|products/|api/public/|api/cron/|api/health/|api/uploads/).*)",
  ],
};
