import { renderMail, sendMail, type MailMessage, type MailResult } from "./mail";

// "Something changed on your account" emails: the one signal the real owner gets when somebody else holds
// the session or the password. Transactional, never a link that signs anybody in, never the new credential.
// Call it AFTER the change is committed; `sendMail` never throws and is a no-op while email is off.

export type SecurityEvent = "password" | "password-by-support" | "2fa-on" | "2fa-off" | "2fa-by-support" | "recovery-codes" | "email";
export type SecuritySurface = "seller" | "affiliate" | "platform";

const EVENT: Record<SecurityEvent, { subject: string; what: string }> = {
  password: { subject: "Kata sandi Anda diganti", what: "Kata sandi akun Anda baru saja diganti. Perangkat lain sudah dikeluarkan." },
  "password-by-support": { subject: "Kata sandi Anda direset tim TokoΦ", what: "Tim TokoΦ mereset kata sandi akun Anda. Kata sandi lama tidak berlaku lagi." },
  "2fa-on": { subject: "Verifikasi 2 langkah aktif", what: "Verifikasi 2 langkah baru saja diaktifkan di akun Anda." },
  "2fa-off": { subject: "Verifikasi 2 langkah dimatikan", what: "Verifikasi 2 langkah di akun Anda baru saja dimatikan." },
  "2fa-by-support": { subject: "Verifikasi 2 langkah direset tim TokoΦ", what: "Tim TokoΦ mematikan verifikasi 2 langkah di akun Anda. Aktifkan lagi setelah Anda masuk." },
  "recovery-codes": { subject: "Kode pemulihan baru dibuat", what: "Kode pemulihan verifikasi 2 langkah Anda dibuat ulang. Kode yang lama tidak berlaku lagi." },
  email: { subject: "Email masuk Anda diganti", what: "Email untuk masuk ke akun Anda baru saja diganti. Alamat ini tidak bisa dipakai masuk lagi." },
};
const ACCOUNT: Record<SecuritySurface, string> = { seller: "Seller TokoΦ", affiliate: "Affiliate TokoΦ", platform: "Super Admin TokoΦ" };

/** What a reader who did NOT do this should do. The old address after an email change can no longer reset anything. */
function advice(event: SecurityEvent, surface: SecuritySurface): string {
  if (surface === "platform") return "Bukan Anda? Segera hubungi Owner platform.";
  if (event === "email") return "Bukan Anda? Segera hubungi tim TokoΦ.";
  return "Bukan Anda? Segera ganti kata sandi lewat “Lupa kata sandi?” di halaman masuk, lalu hubungi tim TokoΦ.";
}

export function securityNotice(to: string, event: SecurityEvent, surface: SecuritySurface, at: Date): MailMessage {
  const when = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(at);
  return {
    to,
    subject: `${EVENT[event].subject} - ${ACCOUNT[surface]}`,
    ...renderMail({
      heading: EVENT[event].subject,
      paragraphs: [EVENT[event].what, "Jika ini Anda, tidak perlu melakukan apa pun.", advice(event, surface)],
      rows: [["Akun", ACCOUNT[surface]], ["Waktu", `${when} WIB`]],
    }),
  };
}

export const sendSecurityNotice = (to: string, event: SecurityEvent, surface: SecuritySurface, send: (m: MailMessage) => Promise<MailResult> = sendMail): Promise<MailResult> =>
  send(securityNotice(to, event, surface, new Date()));
