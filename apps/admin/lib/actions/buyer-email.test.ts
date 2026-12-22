import { beforeEach, describe, expect, it, vi } from "vitest";

// The sample goes to the person at the keyboard. Under impersonation `session.email` is the MERCHANT's.
const h = vi.hoisted(() => ({
  session: { storeId: "s1", email: "pemilik@contoh.test" } as { storeId: string; email: string; imp?: { operatorEmail: string } },
  row: { name: "Toko A", slug: "toko-a", host: null as string | null },
  sent: [] as { to: string; text: string }[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => h.session }));
vi.mock("@/lib/rbac", () => ({ requireCapability: async () => h.session }));
vi.mock("@tokophi/lib/cache", async (orig) => ({ ...(await orig<object>()), rateLimit: () => ({ ok: true }) }));
vi.mock("@tokophi/lib/mail", async (orig) => ({
  ...(await orig<object>()),
  mailConfigured: () => true,
  sendMail: async (m: { to: string; text: string }) => { h.sent.push(m); return { ok: true }; },
}));
vi.mock("@/lib/tenant", () => {
  const q: Record<string, unknown> = {};
  for (const k of ["select", "from", "leftJoin", "where"]) q[k] = () => q;
  q.limit = async () => [h.row];
  return { withTenant: async (_: string, f: (db: unknown) => unknown) => f(q), withCurrentTenant: async (f: (db: unknown) => unknown) => f(q) };
});
import { sendBuyerEmailSample } from "./buyer-email";

describe("sendBuyerEmailSample", () => {
  beforeEach(() => { h.sent.length = 0; h.session.imp = undefined; h.row.host = null; });

  it("goes to the signed-in user, linking the TokoΦ domain when there is no custom one", async () => {
    expect(await sendBuyerEmailSample()).toEqual({ ok: true, to: "pemilik@contoh.test" });
    expect(h.sent[0].to).toBe("pemilik@contoh.test");
    expect(h.sent[0].text).toMatch(/https:\/\/toko-a\.[^/\s]+\/kontak/);
  });

  it("goes to the operator, never the merchant, under impersonation", async () => {
    h.session.imp = { operatorEmail: "operator@contoh.test" };
    expect(await sendBuyerEmailSample()).toEqual({ ok: true, to: "operator@contoh.test" });
    expect(h.sent.map((m) => m.to)).toEqual(["operator@contoh.test"]);
  });

  it("links the active primary domain, like the real emails", async () => {
    h.row.host = "tokoa.test";
    await sendBuyerEmailSample();
    expect(h.sent[0].text).toContain("https://tokoa.test/kontak");
  });
});
