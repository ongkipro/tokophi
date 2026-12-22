import { NextResponse, type NextRequest } from "next/server";
import { db, schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import { SESSION_COOKIE, SESSION_MAX_AGE, noteAccepted } from "@/lib/auth";
import { startSession, type SignInMethod } from "@/lib/session-store";
import { membershipOrder } from "@/lib/store-selection";
import { OAUTH_SIGNUP_CODE_COOKIE, OAUTH_STATE_COOKIE, exchangeCode, googleConfig } from "@/lib/google";
import { sessionCookieOptions } from "@tokophi/lib/session-cookie";
import { MCP_RESUME_COOKIE, resumeTarget } from "@/lib/mcp/resume";
import { PENDING_2FA_COOKIE, PENDING_2FA_MAX_AGE, signPending2FA } from "@/lib/second-factor-pending";
import { ProvisionConflictError, ProvisionInputError, SignupCodeError, provisionStore, signupOpen } from "@/lib/provision";

// Google OAuth callback: state check → code exchange → id_token verify (JWKS) → find-or-create the
// user → sign the SAME jose session JWT as lib/auth.ts.
// Rules: on mode=daftar an unknown email auto-provisions a store (one txn, 3-day trial);
// on mode=login an unknown email is rejected ("Akun belum terdaftar — silakan Daftar").
export const runtime = "nodejs";

// Relative Location (same reasoning as /impersonate: behind a proxy req.url is the internal host).
function redirectTo(path: string): NextResponse {
  return new NextResponse(null, { status: 307, headers: { Location: path } });
}

export async function GET(req: NextRequest) {
  const cfg = googleConfig();
  if (!cfg) return redirectTo("/login");

  const url = req.nextUrl;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = req.cookies.get(OAUTH_STATE_COOKIE)?.value;
  const mode = (cookieState ?? "").startsWith("daftar.") ? "daftar" : "login";
  const back = mode === "daftar" ? "/daftar" : "/login";

  if (url.searchParams.get("error")) return redirectTo(`${back}?error=google_batal`);
  if (!code || !state || !cookieState || state !== cookieState) return redirectTo(`${back}?error=google_state`);

  const profile = await exchangeCode(cfg, code);
  if (!profile || !profile.emailVerified) return redirectTo(`${back}?error=google_gagal`);

  // 1) known user (by google_sub, else by email → link the sub)
  const [bySub] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.googleSub, profile.sub))
    .limit(1);
  const [byEmail] = bySub
    ? [null]
    : await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, profile.email)).limit(1);
  const userId = bySub?.id ?? byEmail?.id ?? null;
  // 2FA is a fact about the ACCOUNT, read on its own — not through the membership join below, which
  // finds nothing for an account whose seats were all revoked. That gap let "Daftar dengan Google"
  // provision a new store onto a 2FA account and mint its session with no code (review 2026-12-20).
  const [account] = userId
    ? await db.select({ totpEnabled: schema.users.totpEnabled }).from(schema.users).where(eq(schema.users.id, userId)).limit(1)
    : [];

  if (userId && !bySub) {
    // existing (password) account with the same email → link Google, keep passwordHash intact
    await db.update(schema.users).set({ googleSub: profile.sub, authProvider: "google" }).where(eq(schema.users.id, userId));
  }

  let session: { userId: string; storeId: string; role: string; email: string; name: string } | null = null;
  let slug: string | null = null;
  let method: SignInMethod = "google";

  const [row] = userId
    ? await db
        .select({
          userId: schema.users.id,
          email: schema.users.email,
          name: schema.users.name,
          storeId: schema.storeUsers.storeId,
          role: schema.storeUsers.role,
          slug: schema.stores.slug,
          totpEnabled: schema.users.totpEnabled,
        })
        .from(schema.users)
        .innerJoin(schema.storeUsers, eq(schema.storeUsers.userId, schema.users.id))
        .innerJoin(schema.stores, eq(schema.stores.id, schema.storeUsers.storeId))
        .where(eq(schema.users.id, userId))
        .orderBy(...membershipOrder())
        .limit(1)
    : [];
  if (row?.totpEnabled) {
    // 🔴 2FA IS ON: Google proved the first factor only. No session here — a pending token that
    // `completeSecondFactor` exchanges for one after a good code (`lib/second-factor-pending.ts`).
    // Before 2026-12-20 this branch minted the session directly and 2FA did nothing for Google logins.
    const res = redirectTo("/login?langkah=2fa");
    res.cookies.set(PENDING_2FA_COOKIE, await signPending2FA({ userId: row.userId, storeId: row.storeId }), sessionCookieOptions(PENDING_2FA_MAX_AGE));
    res.cookies.delete(OAUTH_STATE_COOKIE);
    res.cookies.delete(OAUTH_SIGNUP_CODE_COOKIE);
    return res;
  }
  if (row) {
    await noteAccepted(row.userId, row.storeId);
    session = { userId: row.userId, storeId: row.storeId, role: row.role, email: row.email, name: row.name ?? profile.name };
    slug = row.slug;
  } else if (account?.totpEnabled) {
    // A 2FA account with no store: there is no store to bind a pending step to, and creating one is
    // exactly the session we refuse to mint on Google alone.
    return redirectTo(mode === "daftar" ? "/daftar?error=akun_2fa" : "/login?error=google_belum_daftar");
  } else if (mode === "daftar") {
    // Signup is closed → land on /daftar with a clear message instead of the 500 that provisionStore's
    // SignupClosedError would otherwise produce. Signing in with Google to an EXISTING store (the
    // `row` branch above) is untouched — this only blocks creating a NEW one.
    if (!signupOpen()) return redirectTo("/daftar?error=ditutup");
    // unknown email (or a user with no store yet) → auto-provision a store on the same one-txn path
    //
    // ⚠️ `provisionStore` now enforces the store-name bounds and reports a lost race, and BOTH arrive
    // here as a throw. `profile.name` is a Google display name — nobody typed it as a shop name, so a
    // one-character one is an ordinary event, not an attack. Landing on /daftar with a reason (and
    // the form right there) is the answer; a 500 was not.
    // ADR 0019 — the signup code from /daftar (set by the start route as `<CODE>.<0|1>`). Validated by
    // `provisionStore` exactly like the form path; the consent flag counts only for a Mengantar code.
    const [signupCode = "", consent = "0"] = (req.cookies.get(OAUTH_SIGNUP_CODE_COOKIE)?.value ?? "").split(".");
    let r: Awaited<ReturnType<typeof provisionStore>>;
    try {
      r = await provisionStore({
        storeName: profile.name,
        ownerName: profile.name,
        email: profile.email,
        authProvider: "google",
        googleSub: userId ? null : profile.sub,
        userId: userId ?? undefined,
        signupCode,
        mengantarConsent: consent === "1",
      });
    } catch (e) {
      // Before the generic input error: SignupCodeError IS a ProvisionInputError.
      if (e instanceof SignupCodeError) return redirectTo("/daftar?error=kode");
      if (e instanceof ProvisionInputError) return redirectTo("/daftar?error=nama_google");
      if (e instanceof ProvisionConflictError) return redirectTo("/daftar?error=bentrok");
      throw e;
    }
    session = { userId: r.userId, storeId: r.storeId, role: r.role, email: r.email, name: r.name };
    slug = r.slug;
    method = "signup";
  } else {
    return redirectTo("/login?error=google_belum_daftar");
  }

  const token = await startSession(session, method);
  // A parked Seller MCP consent request wins over the usual landing (lib/mcp/resume.ts).
  const resume = resumeTarget(req.cookies.get(MCP_RESUME_COOKIE)?.value);
  const res = redirectTo(resume ?? (slug ? `/store/${slug}` : "/"));
  if (resume) res.cookies.delete(MCP_RESUME_COOKIE);
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_MAX_AGE));
  res.cookies.delete(OAUTH_STATE_COOKIE);
  res.cookies.delete(OAUTH_SIGNUP_CODE_COOKIE);
  return res;
}
