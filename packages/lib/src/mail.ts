// Transactional email through Cloudflare Email Sending (REST, `POST /accounts/{id}/email/sending/send`).
//
// ONE sender for the product. Dormant by default: with `CF_EMAIL_ACCOUNT_ID` or `CF_EMAIL_TOKEN` unset,
// `mailConfigured()` is false and `sendMail()` returns `{ ok: false, reason: "not-configured" }` without a
// network call — callers then keep their non-email fallback (e.g. the affiliate "Lupa kata sandi?" box
// pointing at support). The token is a SEND-ONLY account token (permission "Email Sending Write").
//
// Rules:
//   · transactional only (reset links, status notices) — never marketing; Cloudflare forbids bulk.
//   · the sender domain `tokophi.com` is onboarded on Cloudflare (records on `cf-bounce.tokophi.com`; the
//     apex MX/SPF stay Google Workspace). Any `@tokophi.com` address is a valid `from`.
//   · a provider error never reaches an end user (ADR 0004): `sendMail` returns a reason, logs the detail.
//   · always send BOTH `text` and `html` (deliverability), built from the same escaped parts.

type Env = Record<string, string | undefined>;

export const MAIL_FROM = { address: "noreply@tokophi.com", name: "TokoΦ" } as const;

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Shown as the sender name; the address is always noreply@tokophi.com, so nobody reads a reply. */
  fromName?: string;
};

/** `retry`: the refusal is temporary (quota, outage, token), so a queue may try the same message again. */
export type MailResult = { ok: true } | { ok: false; reason: "not-configured" | "invalid" } | { ok: false; reason: "provider"; retry: boolean };

/** The account id + token, or null when either is missing (the sender is OFF). */
export function mailConfig(env: Env = process.env): { accountId: string; token: string } | null {
  const accountId = env.CF_EMAIL_ACCOUNT_ID?.trim();
  const token = env.CF_EMAIL_TOKEN?.trim();
  if (!accountId || !token || !/^[0-9a-f]{32}$/.test(accountId)) return null;
  return { accountId, token };
}

export const mailConfigured = (env: Env = process.env): boolean => mailConfig(env) !== null;

/** Minimal HTML escape for text placed into the email body. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * A plain, readable email: a greeting line, paragraphs, an optional button link and a footer. Returns the
 * `text` and `html` halves from the SAME inputs, so they can never disagree. Every input is escaped.
 */
export function renderMail(p: { paragraphs: string[]; action?: { label: string; url: string }; footer?: string }): { text: string; html: string } {
  const foot = p.footer ?? "Email ini dikirim otomatis oleh TokoΦ. Jangan membalas email ini.";
  const text = [...p.paragraphs, ...(p.action ? [`${p.action.label}: ${p.action.url}`] : []), "", foot].join("\n\n");
  const para = (t: string) => `<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(t)}</p>`;
  const button = p.action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(p.action.url)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${escapeHtml(p.action.label)}</a></p>` +
      `<p style="margin:0 0 16px;line-height:1.5;font-size:13px;color:#555">Jika tombol tidak bisa dibuka, salin link ini:<br><span style="word-break:break-all">${escapeHtml(p.action.url)}</span></p>`
    : "";
  const html =
    `<!doctype html><html lang="id"><body style="margin:0;padding:24px;background:#f6f6f7;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111">` +
    `<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px">` +
    p.paragraphs.map(para).join("") +
    button +
    `<p style="margin:24px 0 0;font-size:12px;color:#777;line-height:1.5">${escapeHtml(foot)}</p>` +
    `</div></body></html>`;
  return { text, html };
}

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** Send one email. Never throws; never puts the provider's words in front of a user. */
export async function sendMail(msg: MailMessage, env: Env = process.env, fetcher: typeof fetch = fetch): Promise<MailResult> {
  const cfg = mailConfig(env);
  if (!cfg) return { ok: false, reason: "not-configured" };
  if (!EMAIL.test(msg.to) || msg.to.length > 254 || !msg.subject.trim() || /[\r\n]/.test(msg.subject)) {
    return { ok: false, reason: "invalid" };
  }
  const body = {
    to: msg.to,
    from: { address: MAIL_FROM.address, name: msg.fromName?.replace(/[\p{C}"<>@]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || MAIL_FROM.name },
    subject: msg.subject.slice(0, 200),
    text: msg.text,
    html: msg.html,
  };
  try {
    const res = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${cfg.accountId}/email/sending/send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => null)) as { success?: boolean; errors?: { code?: number; message?: string }[] } | null;
    if (res.ok && data?.success) return { ok: true };
    console.error("[mail] send refused", res.status, JSON.stringify(data?.errors ?? []).slice(0, 300));
    // 400 / 422 = this message or recipient (invalid, suppressed); the same request can never succeed.
    return { ok: false, reason: "provider", retry: res.status !== 400 && res.status !== 422 };
  } catch (e) {
    console.error("[mail] send failed", e instanceof Error ? e.message : e);
    return { ok: false, reason: "provider", retry: true };
  }
}
