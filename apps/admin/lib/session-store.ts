import "server-only";
import { headers } from "next/headers";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, schema } from "@tokophi/db";
import { SESSION_MAX_AGE, sessionClaims, signSession, type Session } from "@/lib/auth";

/**
 * The server-side half of a Seller session (0150): one `user_sessions` row per sign-in, whose id the cookie
 * carries as `sid`. `getSession` (`lib/auth.ts`) refuses a session whose row is missing or revoked.
 * Impersonation is NOT here: it has its own 30-minute grant and audit, and is not the merchant's device.
 */
export type SignInMethod = "password" | "google" | "signup";

const T = schema.userSessions;
const expiry = () => new Date(Date.now() + SESSION_MAX_AGE * 1000);
const clip = (v: string | null | undefined, max: number) => v?.trim().slice(0, max) || null;

/** Record a completed sign-in and return its cookie token. Call it only once every proof has passed. */
export async function startSession(s: Session, method: SignInMethod): Promise<string> {
  const h = await headers();
  const country = h.get("cf-ipcountry");
  const [row] = await db
    .insert(T)
    .values({
      userId: s.userId,
      method,
      mfa: s.mfa === true,
      ip: clip(h.get("cf-connecting-ip") || h.get("x-forwarded-for")?.split(",")[0], 64),
      // XX = unknown, T1 = Tor: Cloudflare's own placeholders, not countries.
      country: country && /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : null,
      userAgent: clip(h.get("user-agent"), 400),
      expiresAt: expiry(),
    })
    .returning({ id: T.id });
  return signSession({ ...s, sid: row.id });
}

/**
 * Re-issue the cookie of the SAME device (store switch, password change, 2FA enrolment). It never clears
 * `revoked_at`, so a sign-out that lands meanwhile still wins. Pass the current `iat` unless the person has just
 * proved the password: a fresh one would outlive a password change that landed during the request.
 */
export async function renewSession(s: Session, issuedAt?: Date): Promise<string> {
  if (s.sid) {
    await db
      .update(T)
      .set({ mfa: s.mfa === true, expiresAt: expiry(), issuedAt: issuedAt ?? new Date() })
      .where(and(eq(T.id, s.sid), eq(T.userId, s.userId), isNull(T.revokedAt)));
  }
  return signSession(s, issuedAt);
}

/** End one device of this user. False when it is not theirs or already ended. */
export async function revokeSession(userId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(T)
    .set({ revokedAt: new Date() })
    .where(and(eq(T.id, id), eq(T.userId, userId), isNull(T.revokedAt)))
    .returning({ id: T.id });
  return rows.length > 0;
}

/** Sign-out: end this device on the server too, so a copy of its cookie stops working. Works on a session `getSession` already refuses. */
export async function endCurrentSession(): Promise<void> {
  const s = await sessionClaims();
  if (s?.sid) await revokeSession(s.userId, s.sid);
}

/** End every other device, including cookies from before 0150. */
export async function revokeOtherSessions(userId: string, keep: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(schema.users).set({ sessionsValidAfter: new Date() }).where(eq(schema.users.id, userId));
    await tx.update(T).set({ revokedAt: new Date() }).where(and(eq(T.userId, userId), ne(T.id, keep), isNull(T.revokedAt)));
  });
}
