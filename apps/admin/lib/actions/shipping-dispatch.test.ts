import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// SOM-9 (ADR 0023) — shipment actions route Mengantar orders to `mengantar-shipping.ts` /
// `mengantar-tracking.ts`, and cleanly refuse historic pre-cutover orders (`shipping_provider IS NULL`)
// as read-only without ever sending them to Mengantar.
const h = vi.hoisted(() => ({
  storeId: "",
  bookMengantar: vi.fn(),
  cancelMengantar: vi.fn(),
  mengantarOrderRates: vi.fn(),
  trackMengantar: vi.fn(),
}));

vi.mock("@/lib/rbac", () => ({
  requireCapability: async (cap: string) => {
    if (cap !== "orders:write") throw new Error(`unexpected capability ${cap}`);
    return { storeId: h.storeId, userId: "u", role: "owner", email: "x@test.invalid", name: "x" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ storeId: h.storeId }) }));
vi.mock("@/lib/mengantar-shipping", async (orig) => ({
  ...(await orig<typeof import("@/lib/mengantar-shipping")>()),
  bookMengantar: h.bookMengantar,
  cancelMengantar: h.cancelMengantar,
  mengantarOrderRates: h.mengantarOrderRates,
}));
vi.mock("@/lib/mengantar-tracking", async (orig) => ({ ...(await orig<typeof import("@/lib/mengantar-tracking")>()), trackMengantar: h.trackMengantar }));

const URL_ = process.env.TEST_DATABASE_URL;
const suite = URL_ ? describe : describe.skip;
const runId = randomUUID().slice(0, 8);
let client: Sql;
let accountId = "";
let actions: typeof import("./shipping");
let bulk: typeof import("./bulk-shipping");
const MG = `DSP-${runId}-mg`;
const LEGACY = `DSP-${runId}-legacy`;

beforeAll(async () => {
  if (!URL_) return;
  process.env.DATABASE_URL = URL_;
  client = postgres(URL_, { max: 2, onnotice: () => {} });
  const [acc] = await client<{ id: string }[]>`insert into accounts (name) values (${`DSP ${runId}`}) returning id`;
  accountId = acc.id;
  const [st] = await client<{ id: string }[]>`insert into stores (account_id, name, slug, status, approved_at) values (${accountId}, ${`DSP ${runId}`}, ${`dsp-${runId}`}, 'active', now()) returning id`;
  h.storeId = st.id;
  await client`insert into store_settings (store_id, sender_kecamatan_id, sender_kecamatan_name) values (${st.id}, 2099, 'Uji')`;
  for (const [n, provider] of [
    [MG, "mengantar"],
    [LEGACY, null],
  ] as const) {
    const [o] = await client<{ id: string }[]>`
      insert into orders (store_id, number, status, shipping_provider, ka_order_id, courier, service_type, ship_district_id, ship_address, subtotal_idr, total_idr, financial_status)
      values (${st.id}, ${n}, 'diproses'::order_status, ${provider}, ${provider ? null : `5758-${runId}`}, 'jne', 'JNE', 2099, 'Jl. Uji', 100000, 118000, 'dibayar')
      returning id`;
    await client`insert into payments (order_id, store_id, method, amount_idr, status, paid_at) values (${o.id}, ${st.id}, 'transfer'::payment_method, 118000, 'berhasil'::payment_status, now())`;
  }
  actions = await import("./shipping");
  bulk = await import("./bulk-shipping");
});

const tidy = async (q: () => Promise<unknown>) => {
  try {
    await q();
  } catch (e) {
    console.warn("[shipping-dispatch.test] cleanup left a row:", e instanceof Error ? e.message : e);
  }
};

afterAll(async () => {
  if (!client) return;
  try {
    await tidy(() => client`delete from payments where store_id = ${h.storeId}`);
    await tidy(() => client`delete from orders where store_id = ${h.storeId}`);
    await tidy(() => client`delete from store_settings where store_id = ${h.storeId}`);
    await tidy(() => client`delete from invoices where store_id = ${h.storeId}`);
    await tidy(() => client`delete from platform_activity where store_id = ${h.storeId}`);
    await tidy(() => client`delete from stores where id = ${h.storeId}`);
    await tidy(() => client`delete from accounts where id = ${accountId}`);
  } finally {
    await client.end();
  }
});

beforeEach(() => {
  for (const f of [h.bookMengantar, h.cancelMengantar, h.mengantarOrderRates, h.trackMengantar]) f.mockReset();
  h.bookMengantar.mockResolvedValue({ ok: true, awb: null, kaOrderId: "MGO-1", awbPending: true });
  h.cancelMengantar.mockResolvedValue({ ok: true, pending: true });
  h.trackMengantar.mockResolvedValue({ ok: true, message: "ok", history: [] });
  h.mengantarOrderRates.mockResolvedValue({
    ok: true,
    codEnabled: false,
    rates: [{ service: "JNE", code: "jne", type: "JNE", cost: 18000, etd: "", cod: false, group: "regular", codFee: { amount: null, pct: null, minimum: null }, insurance: 0, forceInsurance: false }],
  });
});

const mgSpies = () => [h.bookMengantar, h.cancelMengantar, h.mengantarOrderRates, h.trackMengantar].reduce((a, f) => a + f.mock.calls.length, 0);

suite("a Mengantar-stamped order routes directly to Mengantar", () => {
  it("createShipment → bookMengantar with the session's store", async () => {
    const r = await actions.createShipment({ orderNumber: MG, service: "jne", serviceType: "JNE", serviceName: "JNE", cost: 18000 });
    expect(r.ok).toBe(true);
    expect(h.bookMengantar).toHaveBeenCalledTimes(1);
    expect(h.bookMengantar.mock.calls[0][0]).toBe(h.storeId);
  });
  it("getShippingRates / cancelShipment / trackShipment", async () => {
    await actions.getShippingRates({ orderNumber: MG });
    await actions.cancelShipment(MG);
    await actions.trackShipment(MG);
    expect(h.mengantarOrderRates).toHaveBeenCalledTimes(1);
    expect(h.cancelMengantar).toHaveBeenCalledTimes(1);
    expect(h.trackMengantar).toHaveBeenCalledTimes(1);
  });
});

suite("a historic (NULL-stamped) order is read-only and never sent to Mengantar", () => {
  it("getShippingRates / trackShipment / cancelShipment / createShipment all return read-only refusals", async () => {
    const q = await actions.getShippingRates({ orderNumber: LEGACY });
    expect(q.ok).toBe(false);
    expect(q.error).toMatch(/baca-saja/i);
    const t = await actions.trackShipment(LEGACY);
    expect(t.ok).toBe(false);
    expect(t.message).toMatch(/baca-saja/i);
    const c = await actions.cancelShipment(LEGACY);
    expect(c.ok).toBe(false);
    expect(c.error).toMatch(/baca-saja/i);
    const b = await actions.createShipment({ orderNumber: LEGACY, service: "jne", serviceType: "REG", serviceName: "JNE", cost: 1 });
    expect(b.ok).toBe(false);
    expect(b.error).toMatch(/baca-saja/i);
    expect(mgSpies()).toBe(0);
  });
});

suite("bulkGenerateResi books Mengantar orders and reports historic orders as failed", () => {
  it("books the Mengantar order and reports the historic order cleanly", async () => {
    const r = await bulk.bulkGenerateResi([MG, LEGACY]);
    expect(h.bookMengantar).toHaveBeenCalledTimes(1);
    expect(h.bookMengantar.mock.calls[0][1]).toMatchObject({ orderNumber: MG, service: "jne", serviceType: "JNE", cost: 18000 });
    expect(r.done).toBe(1);
    expect(r.failed.map((f) => f.number)).toEqual([LEGACY]);
  });
});
