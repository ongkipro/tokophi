import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { OAUTH_SIGNUP_CODE_COOKIE, OAUTH_STATE_COOKIE, authorizeUrl, googleConfig } from "@/lib/google";
import { normalizeSignupCode } from "@tokophi/lib/signup-code";

// Kick off the Google OAuth code flow. `mode` (login|daftar) rides along in the state cookie:
//   • daftar → an unknown email auto-provisions a store (same one-txn path as the Daftar form)
//   • login  → an unknown email is REJECTED (never silently create a store from /login)
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const cfg = googleConfig();
  if (!cfg) return new NextResponse(null, { status: 307, headers: { Location: "/login" } }); // feature-flagged off (relative Location: behind a proxy req.url is internal)
  const mode = req.nextUrl.searchParams.get("mode") === "daftar" ? "daftar" : "login";
  // ADR 0019 — a signup code typed on /daftar. A malformed one is refused HERE, before the round trip to
  // Google, with the same notice the callback gives an unknown one (relative Location, see the callback).
  const code = mode === "daftar" ? normalizeSignupCode(req.nextUrl.searchParams.get("kode")) : "";
  if (code === null) return new NextResponse(null, { status: 307, headers: { Location: "/daftar?error=kode" } });
  const nonce = randomBytes(16).toString("hex");
  const state = `${mode}.${nonce}`;

  const res = NextResponse.redirect(authorizeUrl(cfg, state));
  res.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600, // 10 min
    secure: process.env.NODE_ENV === "production",
  });
  // Always written on a signup start (SOM-7a: carries consent even when no signup code was typed),
  // so a code from an abandoned earlier attempt in this browser can never ride along into a later signup.
  if (mode === "daftar") {
    const setuju = req.nextUrl.searchParams.get("setuju") === "1" ? "1" : "0";
    const val = code || setuju === "1" ? `${code}.${setuju}` : "";
    res.cookies.set(OAUTH_SIGNUP_CODE_COOKIE, val, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: val ? 600 : 0,
      secure: process.env.NODE_ENV === "production",
    });
  }
  return res;
}
