import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginCallbackOutcome } from "@/lib/plugins/registry";

const h = vi.hoisted(() => ({
  afterFns: [] as (() => unknown)[],
  runPluginCallback: vi.fn<(...args: unknown[]) => Promise<PluginCallbackOutcome>>(),
  settlePluginPaymentCallback: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  releasePurchase: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  runOrderCreated: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
}));

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return {
    ...actual,
    after: (fn: () => unknown) => {
      h.afterFns.push(fn);
    },
  };
});

vi.mock("@tokophi/db", () => ({ db: {} }));
vi.mock("@tokophi/lib/cache", () => ({ rateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/plugins/registry", () => ({
  runPluginCallback: (...args: unknown[]) => h.runPluginCallback(...args),
  runOrderCreated: (...args: unknown[]) => h.runOrderCreated(...args),
}));
vi.mock("@/lib/plugin-payment-settlement", () => ({
  settlePluginPaymentCallback: (...args: unknown[]) => h.settlePluginPaymentCallback(...args),
}));
vi.mock("@/lib/tracking-events", () => ({
  releasePurchase: (...args: unknown[]) => h.releasePurchase(...args),
}));

import { POST } from "./route";

const VALID_HANDLE = "a1b2c3d4e5f60718293a4b5c";

describe("POST /api/public/pay/callback/[plugin]/[handle] (SOM-4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.afterFns.length = 0;
  });

  it("rejects malformed plugin ids or non-hex store handles with 404 before calling any plugin", async () => {
    const req = new Request("https://app.tokophi.com/api/public/pay/callback/autolaris/batiknusantara", {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ plugin: "autolaris", handle: "batiknusantara" }) });
    expect(res.status).toBe(404);
    expect(h.runPluginCallback).not.toHaveBeenCalled();

    const badPlugin = await POST(req, { params: Promise.resolve({ plugin: "../bad", handle: VALID_HANDLE }) });
    expect(badPlugin.status).toBe(404);
    expect(h.runPluginCallback).not.toHaveBeenCalled();
  });

  it("forwards plugin refusals (e.g. 401/403 cross-store rejection) without calling settlement", async () => {
    h.runPluginCallback.mockResolvedValueOnce({
      kind: "refused",
      status: 403,
      error: "callback signature does not match this payment",
    });
    const req = new Request(`https://app.tokophi.com/api/public/pay/callback/autolaris/${VALID_HANDLE}`, {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ plugin: "autolaris", handle: VALID_HANDLE }) });
    expect(res.status).toBe(403);
    expect(h.settlePluginPaymentCallback).not.toHaveBeenCalled();
  });

  it("settles paid callbacks, releases Purchase conversion, and schedules Kelola order hook", async () => {
    h.runPluginCallback.mockResolvedValueOnce({
      kind: "settled",
      storeId: "11111111-1111-4111-8111-111111111111",
      orderNumber: "PHI-SOM4-001",
      reffId: "PHI-SOM4-001",
      outcome: "paid",
      externalId: "TRX-99",
      amountPaidIdr: 150_000,
    });
    h.settlePluginPaymentCallback.mockResolvedValueOnce({
      settled: true,
      paid: true,
      orderId: "22222222-2222-4222-8222-222222222222",
      orderNumber: "PHI-SOM4-001",
    });

    const req = new Request(`https://app.tokophi.com/api/public/pay/callback/autolaris/${VALID_HANDLE}?cb=x.y`, {
      method: "POST",
      body: JSON.stringify({ trx_id: "TRX-99", status: "PAID", amount: 150_000 }),
    });
    const res = await POST(req, { params: Promise.resolve({ plugin: "autolaris", handle: VALID_HANDLE }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(h.releasePurchase).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    );
    expect(h.afterFns).toHaveLength(1);
    await h.afterFns[0]!();
    expect(h.runOrderCreated).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    );
  });

  it("does not release Purchase or wake plugins on ignored or already-paid outcomes", async () => {
    h.runPluginCallback.mockResolvedValueOnce({ kind: "ignored", reason: "amount mismatch" });
    const req = new Request(`https://app.tokophi.com/api/public/pay/callback/autolaris/${VALID_HANDLE}`, {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req, { params: Promise.resolve({ plugin: "autolaris", handle: VALID_HANDLE }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ignored: true });
    expect(h.releasePurchase).not.toHaveBeenCalled();
    expect(h.afterFns).toHaveLength(0);
  });
});
