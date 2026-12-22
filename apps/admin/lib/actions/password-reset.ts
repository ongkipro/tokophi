"use server";
// The two signed-out steps of the Seller password reset (lib/password-reset.ts). There is no session here:
// step 1 is limited per IP and per address, step 2 is authorised by the one-time token.
import { headers } from "next/headers";
import { after } from "next/server";
import { db, schema } from "@tokophi/db";
import { clearFailedLogins, rateLimit } from "@tokophi/lib/cache";
import { mailConfigured, sendMail } from "@tokophi/lib/mail";
import { sendSecurityNotice } from "@tokophi/lib/security-notice";
import { emailError, normalizeEmail } from "@tokophi/lib/validate";
import { mintReset, resetMail, resetOrigin, resetTokenLive, spendReset } from "@/lib/password-reset";

export type ResetRequestState = { sentTo?: string; error?: string };
export type ResetSetState = { done?: boolean; error?: string; field?: "next" | "link" };

const HOUR = 3_600_000;

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("cf-connecting-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export async function requestPasswordReset(_prev: ResetRequestState, formData: FormData): Promise<ResetRequestState> {
  const origin = resetOrigin();
  if (!origin || !mailConfigured()) return { error: "Reset lewat email belum tersedia. Hubungi tim TokoΦ." };
  const email = normalizeEmail(String(formData.get("email") ?? "").slice(0, 254));
  if (!email || emailError(email)) return { error: "Masukkan email akun Anda, mis. nama@toko.id." };
  if (!rateLimit(`pwreset:seller:ip:${await clientIp()}`, 10, HOUR).ok || !rateLimit(`pwreset:seller:email:${email}`, 3, HOUR).ok) {
    return { error: "Terlalu banyak permintaan. Coba lagi dalam 1 jam." };
  }
  // 🔴 The lookup itself runs AFTER the response. The answer below is the same sentence for a known and an
  // unknown address, and doing the work first would still tell them apart by how long it took.
  after(async () => {
    try {
      const minted = await mintReset(db, email);
      if (!minted) return;
      const r = await sendMail(resetMail(minted, origin));
      if (!r.ok) console.error("[auth] seller reset email not sent:", r.reason);
    } catch (e) {
      console.error("[auth] seller reset request failed", e);
    }
  });
  return { sentTo: email };
}

/** Is the link still usable? A POST body, so the token stays out of every URL. Never spends the link. */
export async function checkResetLink(token: string): Promise<boolean> {
  if (!rateLimit(`pwreset:seller:check:${await clientIp()}`, 60, HOUR).ok) return true; // the form still decides
  return resetTokenLive(db, token);
}

export async function setNewPassword(_prev: ResetSetState, formData: FormData): Promise<ResetSetState> {
  if (!rateLimit(`pwreset:seller:set:${await clientIp()}`, 20, HOUR).ok) {
    return { field: "link", error: "Terlalu banyak percobaan. Coba lagi dalam 1 jam." };
  }
  const r = await spendReset(db, formData.get("t"), formData.get("next"));
  if (!r.ok) return { field: r.field, error: r.error };
  // Whoever forgot the password has usually just locked the address with wrong guesses.
  clearFailedLogins("seller", r.email);
  try {
    await db.insert(schema.platformActivity).values({ kind: "admin", text: `Kata sandi akun Seller ${r.email} diganti lewat link email`, storeId: null });
  } catch (e) {
    console.error("[auth] password reset audit write failed", e);
  }
  after(() => sendSecurityNotice(r.email, "password", "seller"));
  return { done: true };
}
