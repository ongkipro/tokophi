import "server-only";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { db, schema } from "@tokophi/db";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { authSecretBytes } from "@tokophi/lib/secret";
import { hashPassword, verifyPassword } from "@tokophi/lib/password";
import { sessionOutlivesPassword } from "@tokophi/lib/session-revocation";
import { sessionHoldsSecondFactor } from "@tokophi/lib/second-factor";

// Lazy (throws in prod if AUTH_SECRET is unset, never at build) — see @tokophi/lib/secret.
const secret = () => authSecretBytes();
export const SESSION_COOKIE = "session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7d — matches the JWT expiry

/**
 * WHO IS ACTING, when the person at the keyboard is not the merchant (Task 4.11 / SEC-10).
 *
 * Present ⇔ this session was minted by spending an `impersonation_grants` row, never by a login. It
 * rides INSIDE the signed JWT, so the holder of the cookie can neither add it (that would forge an
 * operator identity) nor strip it (that would launder an operator's writes into the merchant's own).
 *
 * ⚠️ IT IS AN IDENTITY, NOT A PERMISSION. Nothing grants capability from it — `requireCapability`
 * still reads `store_users.role`, and `getSession()` still re-reads that row on every request. Its
 * only jobs are the audit line on every gated write and the exit banner.
 */
export type ImpersonationContext = {
  operatorId: string;
  operatorEmail: string;
  /** The `impersonation_grants` row this session came from — the join back to when and by whom. */
  grantId: string;
};

export type Session = {
  userId: string;
  storeId: string;
  role: string;
  email: string;
  name: string;
  imp?: ImpersonationContext;
  /**
   * Present only on a session whose sign-in VERIFIED a second factor (or that just enrolled one). An
   * account with 2FA on accepts no session without it — see `sessionHoldsSecondFactor`.
   */
  mfa?: true;
  /** The `user_sessions` row of this device (0150). Absent on impersonation and on cookies older than 0150. */
  sid?: string;
  /** The verified token's `iat` (seconds), carried through `getSession` from the claims. */
  iat?: number;
};

// Re-exported, not re-implemented. There were FIVE byte-identical copies of this four-line function
// (here, `actions/security.ts`, `packages/db/src/seed.ts`, `@tokophi/lib/password`, and the deleted
// `super-admin/lib/temp-password.ts`) — the same shape that let the MINT drift to 24 bits in one copy
// while the other said 32. Nothing here drifts yet; the point is that a copy is where it would.
// `verifyPassword` is the reader of this format; since ADR 0022 (the affiliate app is a third password
// sign-in) it lives beside the writer in `@tokophi/lib/password` and is re-exported here too.
// The specifier stays `@/lib/auth` for every caller — this is a re-export, not a call-site change.
export { hashPassword, verifyPassword };

/**
 * The account + its DEFAULT membership, by the ONE selection contract (Task 5.9 / F-T10):
 * earliest `invited_at` first, tie-broken by store id — see `lib/store-selection.ts`, which owns
 * the ORDER BY. This used to be an unordered inner join with `limit(1)`, so a two-store user landed
 * on whichever membership the query plan surfaced — arbitrary, and measured flipping. It is also a
 * LEFT join now: membership fields are `null` for an account with no store, and `signIn` turns that
 * into a clear refusal instead of the "wrong password" lie an inner join forced.
 */
export { findLoginRow as findLogin } from "@/lib/store-selection";

/**
 * `issuedAt` overrides the token's `iat`. Exactly one caller passes it — `changePassword`, which has
 * just rotated the credential and must hand the merchant's own tab a replacement that is
 * unambiguously NEWER than the rotation it caused. See `sessionOutlivesPassword` for why "same
 * second" is not good enough. Everyone else mints at `now()`.
 *
 * `expiresIn` likewise has exactly one caller that is not the default: the impersonation exchange
 * (`app/impersonate/route.ts`), which mints a BOUNDED session —
 * `IMPERSONATION_SESSION_EXPIRY` = 30 minutes, not the merchant's own 7 days. An operator walking
 * into somebody's shop is an intervention with an end; a week-long cookie is a standing key.
 * ⚠️ The cookie's `maxAge` must be derived from the same constant, or one of the two outlives the
 * other — see the note on `IMPERSONATION_SESSION_MAX_AGE` in `@tokophi/lib/impersonation`.
 */
export async function signSession(s: Session, issuedAt?: Date, expiresIn: string = "7d"): Promise<string> {
  return new SignJWT({ ...s })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(issuedAt ? Math.floor(issuedAt.getTime() / 1000) : undefined)
    .setExpirationTime(expiresIn)
    .sign(secret());
}

/**
 * The signed claims only, with NO database check: never an authorization answer. For sign-out, which must end
 * the device's row even when `getSession` already refuses it (removed from the store, for example).
 */
export async function sessionClaims(): Promise<Session | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    const claims = payload as unknown as Session;
    return claims?.userId && claims?.storeId ? claims : null;
  } catch {
    return null;
  }
}

/**
 * The session, with its MEMBERSHIP RE-CHECKED against the database.
 *
 * ⚠️ It used to return the JWT payload verbatim. `role` and `storeId` are what `requireCapability`
 * gates on and what `withCurrentTenant` feeds into the RLS GUC — so for the token's full 7 days they
 * were whatever was true at login and nothing ever looked again. An owner demoted to `staf`, or
 * removed from the store entirely, kept full owner capability and full store access; and resetting the
 * password of a compromised or handed-over account — the obvious "lock them out" move, available to
 * both the merchant and super-admin — did not end the attacker's session. There was no revocation of
 * any kind: no `jti`, no token version, no re-read.
 *
 * One indexed lookup per call buys all of it back. This is a dashboard, not a high-QPS API, and the
 * alternative is a credential that cannot be withdrawn. `middleware.ts` still does the cheap edge-side
 * JWT check; this is the one that decides what you may DO.
 *
 * NOTE: `role` is taken from the row, not the token, so a demotion takes effect on the next request
 * rather than on the next login.
 *
 * ⚠️ THE COMMENT ABOVE OVERSOLD IT, AND THE GAP WAS DRIVEN, NOT ARGUED. The re-read bought back
 * demotion and removal — NOT credential rotation. Logged in as a store owner, `password_hash` was
 * rewritten and the browser stayed authenticated on `/produk`; only deleting the `store_users` row
 * ended it. So the merchant's own `/akun/keamanan` change and super-admin's "Reset password owner" —
 * both of them the obvious "lock them out" move — left a stolen 7-day cookie working.
 *
 * The same join now also reads `users.password_changed_at` (migration 0087, stamped by a BEFORE
 * UPDATE trigger so no writer can forget it) and refuses any token issued at or before it. Still ONE
 * round trip: it is an inner join onto a row this query was already keyed by.
 */
export async function getSession(): Promise<Session | null> {
  const claims = await sessionClaims();
  if (!claims) return null;
  const iat = claims.iat;
  try {
    const [membership] = await db
      .select({
        role: schema.storeUsers.role,
        name: schema.users.name,
        email: schema.users.email,
        passwordChangedAt: schema.users.passwordChangedAt,
        totpEnabled: schema.users.totpEnabled,
        validAfter: schema.users.sessionsValidAfter,
        deviceId: schema.userSessions.id,
        revokedAt: schema.userSessions.revokedAt,
        lastSeenAt: schema.userSessions.lastSeenAt,
      })
      .from(schema.storeUsers)
      .innerJoin(schema.users, eq(schema.users.id, schema.storeUsers.userId))
      .leftJoin(
        schema.userSessions,
        claims.sid ? and(eq(schema.userSessions.id, claims.sid), eq(schema.userSessions.userId, schema.users.id)) : sql`false`,
      )
      .where(and(eq(schema.storeUsers.userId, claims.userId), eq(schema.storeUsers.storeId, claims.storeId)))
      .limit(1);
    // Removed from the store (or the store is gone) → the session is over, immediately.
    if (!membership) return null;
    // The password that opened this session has been rotated since → so is this session, on every
    // surface at once. Applies to an impersonated session too, by the same rule and deliberately:
    // the merchant changing their own password is the ONE lever that ends an operator's live
    // impersonation of them, and that is the incident-response behaviour you would want.
    if (!sessionOutlivesPassword(iat, membership.passwordChangedAt)) return null;
    // 2FA was switched on after this session was minted without it → the session is over. This is
    // what makes enrolling end a session someone opened with a stolen password (review 2026-12-20).
    if (!sessionHoldsSecondFactor(claims, membership.totpEnabled)) return null;
    // This device was signed out from another one, or its row is gone (0150).
    if (claims.sid && (!membership.deviceId || membership.revokedAt)) return null;
    // lazy: cookies from before 0150 carry no `sid`; the last one expires 7 days after the deploy, then this
    // line and `users.sessions_valid_after` can go.
    if (!claims.sid && !claims.imp && !sessionOutlivesPassword(iat, membership.validAfter)) return null;
    if (claims.sid && membership.lastSeenAt) noteSeen(claims.sid, membership.lastSeenAt);
    // `...claims` carries `imp` through when there is one — the operator identity is part of the
    // signed payload, so it survives every re-check without a second lookup, and `role`/`name`/`email`
    // are overwritten from the live rows so profile edits and demotions take effect immediately.
    return { ...claims, role: membership.role, name: membership.name ?? claims.name, email: membership.email };
  } catch (err) {
    // A database blip must not silently hand back a stale role. Fail closed: the user re-authenticates.
    console.error("[auth] session membership re-check failed", err);
    return null;
  }
}

const SEEN_EVERY_MS = 5 * 60_000;
/** "Terakhir aktif", at most one write per device per five minutes; never awaited and never fails a request. */
function noteSeen(sid: string, last: Date): void {
  if (Date.now() - last.getTime() < SEEN_EVERY_MS) return;
  db.update(schema.userSessions)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(schema.userSessions.id, sid), lt(schema.userSessions.lastSeenAt, new Date(Date.now() - SEEN_EVERY_MS))))
    .catch((e) => console.error("[auth] last-seen stamp failed", e));
}

/**
 * Stamp `store_users.accepted_at` on the invitee's first successful sign-in (Task 5.3 / SEC-15).
 * Conditional on `accepted_at IS NULL` so subsequent logins preserve the original acceptance instant;
 * never throws into the login path.
 */
export async function noteAccepted(userId: string, storeId: string): Promise<void> {
  try {
    await db
      .update(schema.storeUsers)
      .set({ acceptedAt: new Date() })
      .where(
        and(
          eq(schema.storeUsers.userId, userId),
          eq(schema.storeUsers.storeId, storeId),
          isNull(schema.storeUsers.acceptedAt),
        ),
      );
  } catch (e) {
    console.error("[auth] invitation acceptance stamp failed", e);
  }
}
