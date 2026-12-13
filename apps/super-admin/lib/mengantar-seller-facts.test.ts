import { beforeEach, describe, expect, it, vi } from "vitest";

// /pengiriman → Akun toko shows Mengantar's verification facts per seller (partner docs 2.1). The page
// renders on every visit, so the live partner read is cached for a minute — and a failure is not.
const s = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock("@tokophi/lib/mengantar-partner", async (orig) => ({ ...(await orig<typeof import("@tokophi/lib/mengantar-partner")>()), partnerListSellers: s.list }));
vi.mock("@tokophi/db/provider-config", async (orig) => ({ ...(await orig<typeof import("@tokophi/db/provider-config")>()), loadProviderRows: async () => ({ autolaris: null, mengantar: { sandboxPartnerId: "p-1", sandboxPartnerSecret: "partner-secret-abcdefghijk" } }) }));

const { mengantarSellerFacts } = await import("./mengantar-ops");
const ok = (sellers: unknown[]) => ({ ok: true, httpStatus: 200, data: { sellers, total: sellers.length } });

beforeEach(() => {
  process.env.MENGANTAR_ENV = "sandbox";
  s.list.mockReset();
});

describe("mengantarSellerFacts", () => {
  it("maps the live list by sellerId and serves it from cache for a minute", async () => {
    s.list.mockResolvedValue(ok([{ sellerId: "a", active: true, kycStatus: "verified", emailVerified: true, phoneVerified: false }]));
    const t = 10_000_000;
    expect(await mengantarSellerFacts(t)).toEqual({ a: { active: true, kycStatus: "verified", emailVerified: true, phoneVerified: false } });
    await mengantarSellerFacts(t + 59_000);
    expect(s.list).toHaveBeenCalledTimes(1);
    await mengantarSellerFacts(t + 61_000);
    expect(s.list).toHaveBeenCalledTimes(2);
  });

  it("a failed read is null and is NOT cached", async () => {
    const t = 20_000_000;
    s.list.mockResolvedValueOnce({ ok: false, httpStatus: 500, code: "X", message: "down", unknown: true });
    expect(await mengantarSellerFacts(t)).toBeNull();
    s.list.mockResolvedValueOnce(ok([{ sellerId: "b", active: false, kycStatus: null, emailVerified: null, phoneVerified: null }]));
    expect(await mengantarSellerFacts(t + 1000)).toEqual({ b: { active: false, kycStatus: null, emailVerified: null, phoneVerified: null } });
  });
});
