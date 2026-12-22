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

export type MailBody = {
  /** Who the reader deals with, shown at the top: the store for order emails. Default "TokoΦ". */
  brand?: string;
  heading?: string;
  paragraphs: string[];
  /** Label and value, e.g. "Total" / "Rp 125.000". */
  rows?: [label: string, value: string][];
  action?: { label: string; url: string };
  footer?: string;
};

/**
 * One layout for every email. `text` and `html` come from the SAME inputs, so they cannot disagree; every input is
 * escaped. Tables and inline styles on purpose: Outlook and Gmail drop the rest. No images: many clients block them.
 */
export function renderMail(p: MailBody): { text: string; html: string } {
  const brand = p.brand ?? "TokoΦ";
  const foot = p.footer ?? "Email ini dikirim otomatis oleh TokoΦ. Jangan membalas email ini.";
  const rows = p.rows ?? [];
  const text = [
    ...(p.heading ? [p.heading] : []),
    ...p.paragraphs,
    ...(rows.length ? [rows.map(([k, v]) => `${k}: ${v}`).join("\n")] : []),
    ...(p.action ? [`${p.action.label}: ${p.action.url}`] : []),
    `--\n${foot}`,
  ].join("\n\n");
  const e = escapeHtml;
  const html =
    `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${e(p.heading ?? brand)}</title></head>` +
    `<body style="margin:0;padding:0;background:#f4f4f6">` +
    // Inbox preview line: without it a client previews the brand name.
    `<div style="display:none;max-height:0;overflow:hidden">${e(p.paragraphs[p.heading ? 0 : Math.min(1, p.paragraphs.length - 1)] ?? "")}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f6"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;color:#18181b">` +
    `<tr><td style="padding:0 4px 12px;font-size:18px;font-weight:700;word-break:break-word">${e(brand)}</td></tr>` +
    `<tr><td style="background:#ffffff;border-radius:12px;padding:24px">` +
    (p.heading ? `<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;font-weight:700">${e(p.heading)}</h1>` : "") +
    p.paragraphs.map((t) => `<p style="margin:0 0 16px">${e(t)}</p>`).join("") +
    (rows.length
      ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#f4f4f6;border-radius:8px;font-size:15px"><tbody>` +
        rows
          .map(([k, v]) => `<tr><th scope="row" align="left" valign="top" style="padding:8px 12px;font-weight:400;color:#52525b">${e(k)}</th><td align="right" valign="top" style="padding:8px 12px;font-weight:600;word-break:break-word">${e(v)}</td></tr>`)
          .join("") +
        `</tbody></table>`
      : "") +
    (p.action
      ? `<p style="margin:8px 0 16px"><a href="${e(p.action.url)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${e(p.action.label)}</a></p>` +
        `<p style="margin:0;font-size:13px;color:#52525b">Jika tombol tidak bisa dibuka, salin link ini:<br><span style="word-break:break-all">${e(p.action.url)}</span></p>`
      : "") +
    `</td></tr><tr><td style="padding:16px 4px 0;font-size:12px;color:#5f5f68">${e(foot)}</td></tr></table></td></tr></table></body></html>`;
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
    // RFC 3834: tells vacation responders not to answer a mailbox nobody reads.
    headers: { "Auto-Submitted": "auto-generated" },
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
