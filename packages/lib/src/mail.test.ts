import { describe, expect, it } from "vitest";
import { escapeHtml, mailConfig, renderMail, sendMail } from "./mail";

const ENV = { CF_EMAIL_ACCOUNT_ID: "ca58f2ac62b7c66e46e6ce654f585034", CF_EMAIL_TOKEN: "t0ken" };
const msg = { to: "a@b.co", subject: "Halo", text: "x", html: "<p>x</p>" };

describe("mail sender (Cloudflare Email Sending)", () => {
  it("is OFF without both variables, and never calls the network then", async () => {
    expect(mailConfig({})).toBeNull();
    expect(mailConfig({ CF_EMAIL_ACCOUNT_ID: ENV.CF_EMAIL_ACCOUNT_ID })).toBeNull();
    expect(mailConfig({ ...ENV, CF_EMAIL_ACCOUNT_ID: "not-an-id" })).toBeNull();
    let called = false;
    const r = await sendMail(msg, {}, (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch);
    expect(r).toEqual({ ok: false, reason: "not-configured" });
    expect(called).toBe(false);
  });

  it("posts the documented shape to the account endpoint with the bearer token", async () => {
    let url = "";
    let init: RequestInit | undefined;
    const r = await sendMail({ ...msg, replyTo: "help@tokophi.com" }, ENV, (async (u: string, i: RequestInit) => {
      url = u;
      init = i;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as unknown as typeof fetch);
    expect(r).toEqual({ ok: true });
    expect(url).toBe(`https://api.cloudflare.com/client/v4/accounts/${ENV.CF_EMAIL_ACCOUNT_ID}/email/sending/send`);
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer t0ken");
    const body = JSON.parse(String(init!.body));
    // REST uses `address` (not `email`) in `from`, and snake_case `reply_to` (Cloudflare skill, "Common Mistakes").
    expect(body.from).toEqual({ address: "noreply@tokophi.com", name: "TokoΦ" });
    expect(body.reply_to).toBe("help@tokophi.com");
    expect(body).not.toHaveProperty("replyTo");
  });

  it("refuses a header-injection subject or a malformed recipient without sending", async () => {
    const never = (async () => {
      throw new Error("must not send");
    }) as unknown as typeof fetch;
    expect(await sendMail({ ...msg, subject: "Hi\r\nBcc: x@y.z" }, ENV, never)).toEqual({ ok: false, reason: "invalid" });
    expect(await sendMail({ ...msg, to: "nobody" }, ENV, never)).toEqual({ ok: false, reason: "invalid" });
  });

  it("a provider refusal or network error is a reason, never a throw", async () => {
    const refused = (async () => new Response(JSON.stringify({ success: false, errors: [{ code: 10102 }] }), { status: 403 })) as unknown as typeof fetch;
    expect(await sendMail(msg, ENV, refused)).toEqual({ ok: false, reason: "provider" });
    const down = (async () => {
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch;
    expect(await sendMail(msg, ENV, down)).toEqual({ ok: false, reason: "provider" });
  });

  it("renders text and html from the same escaped parts", () => {
    const m = renderMail({ paragraphs: ["Halo <b>Rina</b> & co"], action: { label: "Atur ulang", url: "https://x.y/z?a=1&b=2" } });
    expect(m.html).toContain("Halo &lt;b&gt;Rina&lt;/b&gt; &amp; co");
    expect(m.html).not.toContain("<b>Rina");
    expect(m.html).toContain('href="https://x.y/z?a=1&amp;b=2"');
    expect(m.text).toContain("Atur ulang: https://x.y/z?a=1&b=2");
    expect(escapeHtml(`"'`)).toBe("&quot;&#39;");
  });
});
