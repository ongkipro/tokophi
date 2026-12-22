import type * as DbModule from "@tokophi/db";
import { signPayCallbackRef } from "@tokophi/lib/pay-callback";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

process.env.DATABASE_URL ??=
  process.env.TEST_DATABASE_URL ?? "postgresql://none:none@127.0.0.1:1/none";

/**
 * Task 4.13 / SEC-16 + SOM-5 — subscription callback authentication and identity binding.
 *
 * 1. EXACTLY ONE IDENTITY on subscription invoices (`invoices.kind = 'subscription'`).
 * 2. A REUSABLE CREDENTIAL ONLY VIA A HEADER — plus a per-invoice SIGNATURE (`?cb=`), bound to
 *    the invoice row it names. The legacy `?token=` door stays open on purpose and is pinned here.
 */
const SECRET = "the-platform-callback-secret";

type Row = Record<string, unknown>;

const h = vi.hoisted(() => {
  const state = { selects: [] as Row[][], updates: [] as Row[][], selectCalls: 0 };

  const thenable = (rows: Row[]) => {
    const chain: Record<string, unknown> = {};
    for (const k of ["from", "where", "set", "limit", "returning", "values", "orderBy"]) {
      chain[k] = () => chain;
    }
    chain.then = (resolve: (v: Row[]) => unknown, reject: (r: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject);
    return chain;
  };

  const db: Record<string, ReturnType<typeof vi.fn>> = {
    select: vi.fn(() => {
      state.selectCalls += 1;
      return thenable(state.selects.shift() ?? []);
    }),
    update: vi.fn(() => thenable(state.updates.shift() ?? [])),
    insert: vi.fn(() => thenable([])),
    transaction: vi.fn((run: (tx: unknown) => Promise<unknown>) => run(db)),
  };
  return { state, db };
});

vi.mock("@tokophi/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return { ...actual, db: h.db };
});
vi.mock("@tokophi/lib/cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tokophi/lib/cache")>();
  return { ...actual, rateLimit: () => ({ ok: true, remaining: 60 }) };
});

/** `?cb=` as `payCallbackUrl()` mints it. */
const signed = (ref: string) => `${ref}.${signPayCallbackRef(ref, SECRET)}`;

function callback(
  body: Record<string, unknown>,
  init: { header?: string; query?: string } = {},
): Request {
  return new Request(`https://app.tokophi.test/api/public/pay/callback${init.query ?? ""}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(init.header ? { "x-callback-token": init.header } : {}),
    },
    body: JSON.stringify(body),
  });
}

/** An EXPIRED callback is the shortest complete path (no store extension transaction). */
const expired = (ref = "INV-4711") => ({ trx_id: "TRX-1", reff_id: ref, status: "EXPIRED" });

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("AUTOLARIS_CALLBACK_SECRET", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.state.selects = [];
  h.state.updates = [];
  h.state.selectCalls = 0;
  h.db.select.mockClear();
  h.db.update.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/public/pay/callback — authentication", () => {
  it("accepts the shared secret in the x-callback-token header", async () => {
    h.state.selects = [[{ id: "inv1", amountIdr: 178_500, reffId: "INV-4711" }]];
    h.state.updates = [[{ storeId: "s1", periodMonths: 1 }]];
    const res = await POST(callback(expired(), { header: SECRET }));
    expect(res.status).toBe(200);
  });

  it("accepts the per-invoice signature we mint, and binds it to the row it names", async () => {
    h.state.selects = [[{ id: "inv1", amountIdr: 178_500, reffId: "INV-4711" }]];
    h.state.updates = [[{ storeId: "s1", periodMonths: 1 }]];
    const res = await POST(callback(expired(), { query: `?cb=${encodeURIComponent(signed("INV-4711"))}` }));
    expect(res.status).toBe(200);
  });

  it("🔴 a valid signature may NOT act on a subscription invoice it does not name", async () => {
    h.state.selects = [[{ id: "inv9", amountIdr: 305_250, reffId: "SUB-otherstore-77" }]];
    const res = await POST(callback(expired(), { query: `?cb=${encodeURIComponent(signed("INV-4711"))}` }));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ ok: false });
    expect(h.db.update).not.toHaveBeenCalled();
  });

  it("rejects a tampered signature, a foreign secret, and the raw secret pasted into ?cb=", async () => {
    for (const query of [
      `?cb=${encodeURIComponent(`INV-4711.${"0".repeat(32)}`)}`,
      `?cb=${encodeURIComponent(`INV-4711.${signPayCallbackRef("INV-4711", "another-secret")}`)}`,
      `?cb=${encodeURIComponent(SECRET)}`,
      "?cb=",
    ]) {
      const res = await POST(callback(expired(), { query }));
      expect(res.status, query).toBe(401);
    }
    expect(h.db.select).not.toHaveBeenCalled();
  });

  it("rejects a callback carrying no credential at all", async () => {
    const res = await POST(callback(expired()));
    expect(res.status).toBe(401);
  });

  it("FAILS CLOSED in production when the secret is unset", async () => {
    vi.stubEnv("AUTOLARIS_CALLBACK_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    const res = await POST(callback(expired(), { header: "anything" }));
    expect(res.status).toBe(401);
  });

  it("the legacy ?token= door still opens, and every use is logged as deprecated", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.state.selects = [[{ id: "inv1", amountIdr: 178_500, reffId: "INV-4711" }]];
    h.state.updates = [[{ storeId: "s1", periodMonths: 1 }]];

    const res = await POST(callback(expired(), { query: `?token=${encodeURIComponent(SECRET)}` }));

    expect(res.status).toBe(200);
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toMatch(/DEPRECATED/);
    expect(logged).not.toContain(SECRET);
  });

  it("a WRONG query token is still a 401 — the door is legacy, not unlocked", async () => {
    const res = await POST(callback(expired(), { query: "?token=not-the-secret" }));
    expect(res.status).toBe(401);
  });
});

describe("POST /api/public/pay/callback — exactly one identity", () => {
  it("refuses a callback that names no invoice, instead of answering ok", async () => {
    const res = await POST(callback({ status: "PAID", amount: 178_500 }, { header: SECRET }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: "missing transaction identifier" });
    expect(h.db.select).not.toHaveBeenCalled();
  });

  it("treats a blank identifier as no identifier", async () => {
    const res = await POST(callback({ trx_id: "", reff_id: "   ", status: "PAID" }, { header: SECRET }));
    expect(res.status).toBe(400);
    expect(h.db.select).not.toHaveBeenCalled();
  });

  it("refuses an ambiguous SUBSCRIPTION INVOICE match rather than updating several rows", async () => {
    h.state.selects = [[
      { id: "inv1", amountIdr: 305_250, reffId: "SUB-a-1" },
      { id: "inv2", amountIdr: 305_250, reffId: "SUB-b-1" },
    ]];
    const res = await POST(callback(expired(), { header: SECRET }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: "ambiguous invoice match" });
    expect(h.db.update).not.toHaveBeenCalled();
  });

  it("a status it does not map is a no-op, not an identity failure", async () => {
    const res = await POST(callback({ trx_id: "TRX-1", status: "PENDING" }, { header: SECRET }));
    expect(res.status).toBe(200);
    expect(h.db.select).not.toHaveBeenCalled();
  });
});
