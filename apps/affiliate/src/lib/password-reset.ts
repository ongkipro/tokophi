// "Lupa kata sandi?" by email (AFFILIATE-PW-RESET, 0136). The DOOR around data/auth.ts:
//   · per-IP and per-address caps BEFORE any lookup (the sign-in limiter, its own buckets);
//   · the SAME answer whether or not the address has an account, and whether or not the mail went out —
//     the page says "if it is registered, we sent a link", so the form is not an account oracle;
//   · the email is sent only when the sender is configured; otherwise the page keeps the support fallback.
import { rateLimit } from "@tokophi/lib/cache";
import { mailConfigured, renderMail, sendMail, type MailMessage, type MailResult } from "@tokophi/lib/mail";
import { normalizeEmail } from "@tokophi/lib/validate";
import { requestPasswordReset, RESET_TTL_MIN, type Db } from "../data/auth";

export const RESET_PER_IP_PER_HOUR = 10;
export const RESET_PER_EMAIL_PER_HOUR = 3;

export type ResetRequestOutcome = { ok: true } | { ok: false; error: string };

/** The page path a link opens; the token rides in the FRAGMENT, which no browser sends to a server or a log. */
export const RESET_PATH = "/atur-sandi";

export function resetEmail(p: { to: string; name: string; link: string }): MailMessage {
  const body = renderMail({
    paragraphs: [
      `Halo ${p.name},`,
      "Kami menerima permintaan untuk mengatur ulang kata sandi akun Affiliate TokoΦ Anda.",
      `Link di bawah berlaku ${RESET_TTL_MIN} menit dan hanya bisa dipakai sekali. Setelah kata sandi diganti, semua perangkat yang sedang masuk akan dikeluarkan.`,
      "Jika Anda tidak meminta ini, abaikan email ini. Kata sandi Anda tidak berubah.",
    ],
    action: { label: "Atur kata sandi baru", url: p.link },
  });
  return { to: p.to, subject: "Atur ulang kata sandi Affiliate TokoΦ", ...body };
}

export async function requestReset(
  db: Db,
  p: { ip: string; email: unknown; origin: string },
  send: (m: MailMessage) => Promise<MailResult> = (m) => sendMail(m),
  /** The lookup and the email run AFTER the answer: waiting for them told a known address from an unknown one by time. */
  later: (work: () => Promise<void>) => void = (work) => void work().catch((e) => console.error("[affiliate] reset request failed", e)),
): Promise<ResetRequestOutcome> {
  if (!mailConfigured()) return { ok: false, error: "Reset lewat email belum tersedia. Hubungi tim TokoΦ." };
  const email = normalizeEmail(p.email);
  if (!email) return { ok: false, error: "Masukkan email akun Anda." };
  if (!rateLimit(`pwreset:ip:${p.ip}`, RESET_PER_IP_PER_HOUR, 3_600_000).ok || !rateLimit(`pwreset:email:${email}`, RESET_PER_EMAIL_PER_HOUR, 3_600_000).ok) {
    return { ok: false, error: "Terlalu banyak permintaan. Coba lagi dalam 1 jam." };
  }
  later(async () => {
    const minted = await requestPasswordReset(db, email);
    if (!minted) return;
    const link = `${p.origin}${RESET_PATH}#t=${minted.token}`;
    const r = await send(resetEmail({ to: minted.email, name: minted.name, link }));
    if (!r.ok) console.error("[affiliate] reset email not sent:", r.reason);
  });
  // Same answer for: no account, disabled account, mail failure, mail sent.
  return { ok: true };
}
