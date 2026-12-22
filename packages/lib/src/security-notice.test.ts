import { describe, expect, it } from "vitest";
import { securityNotice, sendSecurityNotice, type SecurityEvent } from "./security-notice";

const at = new Date("2026-12-22T17:30:00Z"); // 00:30 WIB the next day
const events: SecurityEvent[] = ["password", "password-by-support", "2fa-on", "2fa-off", "2fa-by-support", "recovery-codes", "email"];

describe("security notice emails", () => {
  it("states the account and the WIB time, in both bodies", () => {
    const m = securityNotice("a@b.co", "password", "seller", at);
    expect(m.subject).toBe("Kata sandi Anda diganti - Seller TokoΦ");
    for (const body of [m.text, m.html]) {
      expect(body).toContain("23 Desember 2026");
      expect(body).toContain("00.30");
      expect(body).toContain("WIB");
      expect(body).toContain("Bukan Anda?");
    }
  });
  it("never carries a link: a security email that asks for a click is what phishing looks like", () => {
    for (const e of events) for (const s of ["seller", "affiliate", "platform"] as const) {
      const m = securityNotice("a@b.co", e, s, at);
      expect(m.html).not.toMatch(/<a |href=/);
      expect(m.text).not.toMatch(/https?:/);
    }
  });
  it("does not tell the OLD address to reset a password it no longer signs in with", () => {
    expect(securityNotice("a@b.co", "email", "seller", at).text).not.toContain("Lupa kata sandi");
  });
  it("sends through the given sender", async () => {
    const sent: string[] = [];
    await sendSecurityNotice("a@b.co", "2fa-off", "platform", async (m) => (sent.push(m.to), { ok: true }));
    expect(sent).toEqual(["a@b.co"]);
  });
});
