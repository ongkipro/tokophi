import { beforeEach, describe, expect, it, vi } from "vitest";
import { signMengantarWebhook } from "@tokophi/lib/mengantar-webhook";

// The partner webhook route (0137), driven as a handler with its I/O mocked: which deliveries are
// refused, which are acknowledged, and that only a verified real update triggers the tracking pull.

const state = vi.hoisted(() => ({
  rows: { mengantar: { productionWebhookSecret: "prod-webhook-secret-xyz", sandboxWebhookSecret: null as string | null } },
  marks: [] as string[],
  refresh: vi.fn(async () => ({ matched: true, summary: { scanned: 1, advanced: 1, awbFilled: 0, problems: 0, cancelsReconciled: 0, errors: 0, accountMissing: 0 } })),
  afterFns: [] as (() => Promise<void>)[],
}));

vi.mock("@tokophi/db/provider-config", () => ({
  markMengantarWebhook: async (k: string) => void state.marks.push(k),
}));
vi.mock("@tokophi/lib/provider-config", async (orig) => ({
  ...(await orig<typeof import("@tokophi/lib/provider-config")>()),
  // The route reads the secret through the 60 s provider cache; the test serves the rows directly.
  getProviderRows: async () => state.rows,
}));
vi.mock("@/lib/mengantar-tracking", () => ({ refreshMengantarFromWebhook: state.refresh }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => void state.afterFns.push(fn) }));

const { POST } = await import("./route");

const SECRET = "prod-webhook-secret-xyz";
const BODY = '{"cnote_no":"JX9","order_id":"MG-9","courier":"JNE","service_code":"REG","status_category":"DELIVERED","sellerId":"seller-1","externalUserId":"tokophi:store:abc"}';

function req(body: string, headers: Record<string, string> = {}, opts: { secret?: string; ts?: number } = {}) {
  const ts = String(opts.ts ?? Date.now());
  return new Request("https://app.test/api/public/mengantar/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-timestamp": ts, "x-signature": signMengantarWebhook(opts.secret ?? SECRET, ts, body), ...headers },
    body,
  });
}
const drain = async () => {
  for (const f of state.afterFns.splice(0)) await f();
};

beforeEach(() => {
  process.env.MENGANTAR_ENV = "production";
  state.rows.mengantar.productionWebhookSecret = SECRET;
  state.marks.length = 0;
  state.afterFns.length = 0;
  state.refresh.mockClear();
});

describe("POST /api/public/mengantar/webhook", () => {
  it("is dormant (404) while no Webhook Secret is stored for the server's env", async () => {
    state.rows.mengantar.productionWebhookSecret = null as unknown as string;
    expect((await POST(req(BODY))).status).toBe(404);
    expect(state.refresh).not.toHaveBeenCalled();
  });

  it("a verified real update is acknowledged 200 FIRST, then pulls that order through the tracking writer", async () => {
    const res = await POST(req(BODY));
    expect(res.status).toBe(200);
    expect(state.refresh).not.toHaveBeenCalled(); // nothing ran before the answer
    await drain();
    expect(state.refresh).toHaveBeenCalledWith({ env: "production", sellerId: "seller-1", externalUserId: "tokophi:store:abc", orderId: "MG-9", cnoteNo: "JX9" });
    expect(state.marks).toEqual(["update"]);
  });

  it("refuses a forged signature (another secret) and a tampered body — 401, nothing triggered", async () => {
    expect((await POST(req(BODY, {}, { secret: "attacker-guess" }))).status).toBe(401);
    const tampered = req(BODY);
    const forged = new Request(tampered.url, { method: "POST", headers: tampered.headers, body: BODY.replace("DELIVERED", "RTS") });
    expect((await POST(forged)).status).toBe(401);
    await drain();
    expect(state.refresh).not.toHaveBeenCalled();
  });

  it("refuses a replay older than five minutes", async () => {
    expect((await POST(req(BODY, {}, { ts: Date.now() - 6 * 60_000 }))).status).toBe(401);
  });

  it("refuses a sandbox delivery on a production server (and a production one on sandbox)", async () => {
    expect((await POST(req(BODY, { "x-environment": "sandbox" }))).status).toBe(400);
    process.env.MENGANTAR_ENV = "sandbox";
    state.rows.mengantar.sandboxWebhookSecret = SECRET;
    expect((await POST(req(BODY))).status).toBe(400);
    expect((await POST(req(BODY, { "x-environment": "sandbox" }))).status).toBe(200);
    state.rows.mengantar.sandboxWebhookSecret = null;
  });

  it("a test delivery is verified and acknowledged but never acted on", async () => {
    expect((await POST(req(BODY, { "x-webhook-test": "true" }))).status).toBe(200);
    await drain();
    expect(state.refresh).not.toHaveBeenCalled();
    expect(state.marks).toEqual(["test"]);
  });

  it("an oversized body is refused before any secret is read — declared or streamed without a length", async () => {
    expect((await POST(req("x".repeat(17 * 1024)))).status).toBe(413);
    const big = "x".repeat(17 * 1024);
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } });
    const chunked = new Request("https://app.test/api/public/mengantar/webhook", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect((await POST(chunked)).status).toBe(413);
  });

  it("a signed body without a seller or an order reference is 400", async () => {
    expect((await POST(req('{"status_category":"DELIVERED"}'))).status).toBe(400);
  });

  it("an update for an order TokoΦ does not know is recorded as unmatched", async () => {
    state.refresh.mockResolvedValueOnce({ matched: false, reason: "not-found" } as never);
    expect((await POST(req(BODY))).status).toBe(200);
    await drain();
    expect(state.marks).toEqual(["unmatched"]);
  });
});
