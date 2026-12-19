import "server-only";
import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { authSecretBytes } from "@tokophi/lib/secret";

/**
 * "Google said yes, the second factor has not yet" — the state between `/api/auth/google/callback`
 * and the code step on `/login?langkah=2fa`.
 *
 * 🔴 Until 2026-12-20 the callback minted the SESSION straight away, so an account with 2FA on was a
 * one-factor account for anyone holding its Google login. Now, when `totp_enabled` is true, the
 * callback hands over THIS instead, and only `completeSecondFactor` (lib/actions/auth.ts) turns it
 * into a session, after `consumeSecondFactor` accepts a code.
 *
 * It is NOT a session and must never verify as one: it is signed with a key DERIVED from
 * `AUTH_SECRET` for this one purpose, so `getSession()` (which verifies with the bare secret) rejects
 * it even if someone copies it into the `session` cookie. It names the user and the store the
 * callback resolved, and lives five minutes — long enough to open an authenticator app.
 */
export const PENDING_2FA_COOKIE = "seller_2fa_pending";
export const PENDING_2FA_MAX_AGE = 5 * 60;
const PURPOSE = "seller-2fa-pending";

const key = () => new Uint8Array(createHmac("sha256", authSecretBytes()).update(`tokophi:${PURPOSE}:v1`).digest());

export async function signPending2FA(p: { userId: string; storeId: string }): Promise<string> {
  return new SignJWT({ uid: p.userId, sid: p.storeId, pur: PURPOSE })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${PENDING_2FA_MAX_AGE}s`)
    .sign(key());
}

export async function readPending2FA(token: string | undefined): Promise<{ userId: string; storeId: string } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (payload.pur !== PURPOSE || typeof payload.uid !== "string" || typeof payload.sid !== "string") return null;
    return { userId: payload.uid, storeId: payload.sid };
  } catch {
    return null;
  }
}
