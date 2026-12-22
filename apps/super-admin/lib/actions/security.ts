"use server";
import QRCode from "qrcode";
import { db, schema } from "@tokophi/db";
import { otpauthURL } from "@tokophi/lib/totp";
import { beginEnrolment, confirmEnrolment, disableSecondFactor, regenerateRecoveryCodes, secondFactorStatus } from "@tokophi/db/second-factor";
import { cookies } from "next/headers";
import { after } from "next/server";
import { sendSecurityNotice } from "@tokophi/lib/security-notice";
import { sessionCookieOptions } from "@tokophi/lib/session-cookie";
import { getPlatformSession, signPlatformSession, PLATFORM_COOKIE, PLATFORM_MAX_AGE } from "@/lib/platform-auth";

/**
 * An operator's OWN second factor (0139). The rules — sealed secret, replay step, recovery codes,
 * race-safe writes — are `@tokophi/db/second-factor`, shared with the Seller.
 *
 * ⚠️ The gate is the SESSION, not `platformGate`: an owner without 2FA is refused by `platformGate`
 * by design, and these are exactly the actions that let them out of that state. Each touches the
 * caller's own row only. Every change is audited to `platform_activity`; the secret and the codes
 * never are.
 */
const audit = (text: string) => db.insert(schema.platformActivity).values({ kind: "admin", text });

export async function getPlatformSecurity(): Promise<{ email: string; role: string; enabled: boolean; recoveryLeft: number } | null> {
  const s = await getPlatformSession();
  if (!s) return null;
  const f = await secondFactorStatus(db, "platform", s.adminId);
  return { email: s.email, role: s.role, enabled: f.enabled, recoveryLeft: f.recoveryLeft };
}

export async function setupPlatform2FA(): Promise<{ ok: boolean; qr?: string; secret?: string; error?: string }> {
  const s = await getPlatformSession();
  if (!s) return { ok: false, error: "Sesi berakhir. Masuk lagi lalu ulangi." };
  const r = await beginEnrolment(db, "platform", s.adminId);
  if (!r.ok) return r;
  const qr = await QRCode.toDataURL(otpauthURL(r.secret, s.email, "TokoPhi Super Admin"), { margin: 1, width: 200 });
  return { ok: true, qr, secret: r.secret };
}

export async function enablePlatform2FA(code: string): Promise<{ ok: boolean; recoveryCodes?: string[]; error?: string }> {
  const s = await getPlatformSession();
  if (!s) return { ok: false, error: "Sesi berakhir. Masuk lagi lalu ulangi." };
  const r = await confirmEnrolment(db, "platform", s.adminId, code);
  if (r.ok) {
    after(() => sendSecurityNotice(s.email, "2fa-on", "platform"));
    // Enrolling ends every session that did not prove the factor (`resolvePlatformSession`) — this
    // tab included, unless it is handed one that did: the code above just proved it. `iat` is KEPT
    // from this request's session, so a password reset that landed meanwhile still revokes it.
    const token = await signPlatformSession({ ...s, mfa: true }, s.iat ? new Date(s.iat * 1000) : undefined);
    (await cookies()).set(PLATFORM_COOKIE, token, sessionCookieOptions(PLATFORM_MAX_AGE));
    // The factor is already on: a failed audit write must not cost the operator the cookie above or
    // the only copy of their recovery codes. Logged loudly instead.
    try {
      await audit(`Operator ${s.email} mengaktifkan autentikasi 2 langkah`);
    } catch (e) {
      console.error("[security] 2FA enrolment audit write failed", (e as { code?: unknown })?.code ?? "unknown");
    }
  }
  return r;
}

export async function disablePlatform2FA(code: string): Promise<{ ok: boolean; error?: string }> {
  const s = await getPlatformSession();
  if (!s) return { ok: false, error: "Sesi berakhir. Masuk lagi lalu ulangi." };
  const r = await disableSecondFactor(db, "platform", s.adminId, code);
  if (r.ok) {
    after(() => sendSecurityNotice(s.email, "2fa-off", "platform"));
    await audit(`Operator ${s.email} menonaktifkan autentikasi 2 langkah`);
  }
  return r;
}

export async function regeneratePlatformRecovery(code: string): Promise<{ ok: boolean; recoveryCodes?: string[]; error?: string }> {
  const s = await getPlatformSession();
  if (!s) return { ok: false, error: "Sesi berakhir. Masuk lagi lalu ulangi." };
  const r = await regenerateRecoveryCodes(db, "platform", s.adminId, code);
  if (r.ok) {
    after(() => sendSecurityNotice(s.email, "recovery-codes", "platform"));
    await audit(`Operator ${s.email} membuat ulang kode cadangan 2FA`);
  }
  return r;
}
