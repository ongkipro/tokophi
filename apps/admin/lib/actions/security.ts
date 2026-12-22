"use server";
import { db, schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { cookies } from "next/headers";
import { after } from "next/server";
import { getSession, verifyPassword, SESSION_COOKIE, SESSION_MAX_AGE, type Session } from "@/lib/auth";
import { renewSession } from "@/lib/session-store";
import { hashPassword } from "@tokophi/lib/password";
import { rateLimit } from "@tokophi/lib/cache";
import { otpauthURL } from "@tokophi/lib/totp";
import { beginEnrolment, confirmEnrolment, disableSecondFactor, regenerateRecoveryCodes, secondFactorStatus } from "@tokophi/db/second-factor";
import { sendSecurityNotice, type SecurityEvent } from "@tokophi/lib/security-notice";
import { sessionCookieOptions } from "@tokophi/lib/session-cookie";
import { revokeUserGrants } from "@/lib/mcp/oauth-store";

/** Tell the account's own address, after the response. Never blocks or fails the change itself. */
const notify = (email: string, event: SecurityEvent) => after(() => sendSecurityNotice(email, event, "seller"));

export async function getSecurity(): Promise<{ email: string; twoFactor: boolean; recoveryLeft: number; hasPassword: boolean } | null> {
  const session = await getSession();
  if (!session) return null;
  const [u] = await db
    .select({ email: schema.users.email, passwordHash: schema.users.passwordHash })
    .from(schema.users)
    .where(eq(schema.users.id, session.userId))
    .limit(1);
  if (!u) return null;
  const f = await secondFactorStatus(db, "seller", session.userId);
  return { email: u.email, twoFactor: f.enabled, recoveryLeft: f.recoveryLeft, hasPassword: Boolean(u.passwordHash) };
}

export async function changePassword(current: string, next: string): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesi berakhir." };
  if (session.imp) {
    return { ok: false, error: "Kata sandi hanya bisa diubah oleh pemilik akun sendiri, bukan dari mode Super Admin." };
  }
  if (next.length < 8) return { ok: false, error: "Kata sandi baru minimal 8 karakter." };
  if (next === current) return { ok: false, error: "Kata sandi baru harus berbeda dari yang sekarang." };
  const [u] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, session.userId)).limit(1);
  if (!u) return { ok: false, error: "Sesi berakhir." };
  if (!u.hash) return { ok: false, error: "Akun ini masuk lewat Google dan tidak memakai kata sandi TokoΦ." };
  if (!rateLimit(`pw-change:seller:${session.userId}`, 10, 15 * 60_000).ok) {
    return { ok: false, error: "Terlalu banyak percobaan kata sandi. Coba lagi dalam 15 menit." };
  }
  if (!verifyPassword(current, u.hash)) return { ok: false, error: "Kata sandi saat ini salah." };
  const [rotated] = await db
    .update(schema.users)
    .set({ passwordHash: hashPassword(next) })
    .where(eq(schema.users.id, session.userId))
    .returning({ changedAt: schema.users.passwordChangedAt, email: schema.users.email });
  if (rotated) notify(rotated.email, "password");

  // That UPDATE fired the `users_stamp_password_changed_at` trigger, which just revoked EVERY session
  // this user has — the point of the change, and it includes the tab we are answering. So hand THIS
  // browser a replacement: the person here proved they know the current password one line ago, which
  // is the whole basis of a session, and signing them out with a toast that says "berhasil" would send
  // them to /login with no idea why.
  //
  // `iat` is pinned one second PAST the stamp rather than left at `now()`, because both happen inside
  // one request and would land in the same second — which `sessionOutlivesPassword` resolves to
  // REVOKED on purpose. Pinning makes the replacement unambiguously newer instead of relying on the
  // second boundary falling in the right place. (jose validates `exp`/`nbf`, never `iat`, so a token
  // stamped a second ahead verifies normally; `maxTokenAge` is not set anywhere.)
  const stamp = rotated?.changedAt ?? new Date();
  const token = await renewSession(
    { userId: session.userId, storeId: session.storeId, role: session.role, email: session.email, name: session.name, ...(session.mfa ? { mfa: true as const } : {}), ...(session.sid ? { sid: session.sid } : {}) },
    new Date(stamp.getTime() + 1000),
  );
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_MAX_AGE));
  return { ok: true };
}

// 2FA — the rules (sealed secret, replay step, recovery codes, race-safe writes) live in ONE place,
// `@tokophi/db/second-factor`, shared with the Super Admin. These wrappers only add the session.
// The gate is the SESSION, not a capability, on purpose: each acts on the caller's own row only.
// 🔴 Never under impersonation: an operator could otherwise bind THEIR authenticator to the Seller's
// account, and the Seller would be locked out the moment the 30-minute session ended (review 2026-12-20).

const IMPERSONATED = "Pengaturan 2FA hanya bisa diubah oleh pemilik akun sendiri, bukan dari mode Super Admin.";

/** The caller's own, non-impersonated session — or the refusal sentence. */
async function ownSession(): Promise<Session | string> {
  const session = await getSession();
  if (!session) return "Sesi berakhir.";
  if (session.imp) return IMPERSONATED;
  return session;
}

export async function setup2FA(): Promise<{ ok: boolean; qr?: string; secret?: string; error?: string }> {
  const session = await ownSession();
  if (typeof session === "string") return { ok: false, error: session };
  const r = await beginEnrolment(db, "seller", session.userId);
  if (!r.ok) return r;
  const qr = await QRCode.toDataURL(otpauthURL(r.secret, session.email), { margin: 1, width: 200 });
  return { ok: true, qr, secret: r.secret };
}

export async function enable2FA(code: string): Promise<{ ok: boolean; recoveryCodes?: string[]; error?: string }> {
  const session = await ownSession();
  if (typeof session === "string") return { ok: false, error: session };
  // Enrolment and the end of the person's AI connections commit TOGETHER (Seller MCP plan §4.2): a connection made
  // on the password alone must not outlive the switch to 2FA, and a failed revocation rolls the enrolment back
  // instead of leaving 2FA on beside a live password-only grant. Each grant keeps its audit line.
  const r = await db.transaction(async (tx) => {
    const done = await confirmEnrolment(tx, "seller", session.userId, code);
    if (done.ok) await revokeUserGrants(session.userId, "second_factor", tx as unknown as typeof db);
    return done;
  });
  if (r.ok) {
    notify(session.email, "2fa-on");
    // Enrolling ends every session that did not prove the factor (`getSession`) — including this tab,
    // unless it is handed one that did: the code above just proved it.
    // `iat` is KEPT from the session that made this request: a password reset that landed while it ran
    // must still revoke the replacement (`sessionOutlivesPassword`) — a fresh `iat` would outlive it.
    const { imp: _imp, iat, ...base } = session;
    const token = await renewSession({ ...base, mfa: true }, iat ? new Date(iat * 1000) : undefined);
    (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(SESSION_MAX_AGE));
  }
  return r;
}

export async function disable2FA(code: string): Promise<{ ok: boolean; error?: string }> {
  const own = await ownSession();
  if (typeof own === "string") return { ok: false, error: own };
  const r = await disableSecondFactor(db, "seller", own.userId, code);
  if (r.ok) notify(own.email, "2fa-off");
  return r;
}

export async function regenerate2FARecovery(code: string): Promise<{ ok: boolean; recoveryCodes?: string[]; error?: string }> {
  const own = await ownSession();
  if (typeof own === "string") return { ok: false, error: own };
  const r = await regenerateRecoveryCodes(db, "seller", own.userId, code);
  if (r.ok) notify(own.email, "recovery-codes");
  return r;
}
