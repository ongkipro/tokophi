import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@tokophi/db/schema";
import { setProviderConfigLoader, type ProviderRows } from "@tokophi/lib/provider-config";
import type { MgRate } from "@tokophi/lib/mengantar";

// SOM-9 (ADR 0023) — Mengantar-only `quoteShipping` tests.
// Every checkout quote and order re-quote goes through the store's own Mengantar account.
// No fallback shipping provider exists; misconfiguration, unconnected accounts, unbridged areas,
// or provider refusals return `{ ok: false }` cleanly.

const h = vi.hoisted(() => ({
  tables: new Map<unknown, unknown[]>(),
  weightForCart: vi.fn(),
  open: vi.fn(),
}));
vi.mock("@tokophi/db/mengantar-account", () => ({
  openStoreMengantar: h.open,
  openFailureMessage: (r: string) => `Mengantar gagal (${r})`,
  refreshStoreMengantarKey: vi.fn(async () => {}),
}));

vi.mock("@tokophi/db", async () => {
  const schemaMod = await import("@tokophi/db/schema");
  const chain = (rows: unknown[]): unknown => {
    const p = Promise.resolve(rows);
    return {
      where: () => chain(rows),
      limit: () => chain(rows),
      orderBy: () => chain(rows),
      then: p.then.bind(p),
    };
  };
  return { schema: schemaMod, db: { select: () => ({ from: (t: unknown) => chain(h.tables.get(t) ?? []) }) } };
});
vi.mock("@/lib/shipping-weight", () => ({ weightForCart: h.weightForCart }));
vi.mock("@/lib/cod", () => ({
  getCodPolicy: vi.fn(async () => ({
    enabled: true,
    allows: (c?: string | null) => c === "spx",
    allowsCourier: (c?: string | null, ok = true) => ok && c === "spx",
    reason: () => null,
  })),
}));

const { quoteShipping, shippingConfigured, mengantarRates, kaServiceGroups, mgEstimateCacheKey, findRate } = await import("./shipping-quote");
const { pickMengantarLiveArea } = await import("@/lib/data/areas");

const STORE = "00000000-0000-4000-8000-000000000001";
const ORIGIN = "aaaaaaaaaaaaaaaaaaaaaaaa";
const DISTRICT_REP = "bbbbbbbbbbbbbbbbbbbbbbbb";
const KEL_AREA = "cccccccccccccccccccccccc";
const FAKE_KEY = "test-mg-key-not-a-secret-0001";

const WEIGHTS: Record<string, number> = { a: 700, b: 400, c: 250 };
function weigh(_db: unknown, _store: string, cart: { variantId?: string; qty?: number }[]) {
  const grams = cart.reduce((s, l) => s + (WEIGHTS[l.variantId ?? ""] ?? 0) * (l.qty ?? 0), 0);
  return { grams, billableGrams: Math.max(grams, 1000), missing: [], resolved: cart.length };
}
const CART = [
  { variantId: "a", qty: 1 },
  { variantId: "b", qty: 2 },
  { variantId: "c", qty: 2 },
]; // 700 + 800 + 500 = 2000 g → 2 kg

function config(connected = true) {
  const rows: ProviderRows = { autolaris: null, mengantar: null };
  setProviderConfigLoader(async () => rows);
  h.open.mockReset().mockResolvedValue(
    connected
      ? { ok: true, cfg: { env: "sandbox", base: "https://sandbox.mengantar.com", key: FAKE_KEY }, sellerId: "s1", env: "sandbox", pickupAddressId: null }
      : { ok: false, reason: "not_connected" },
  );
}

const current = { rep: "" as string | null };
function seed(over: { platform?: string[]; merchant?: string[] | null; picked?: { courier: string; service: string }[]; origin?: string | null; rep?: string | null; kel?: { name: string; mengantarAreaId: string | null }[] } = {}) {
  h.tables.clear();
  h.tables.set(schema.platformCouriers, (over.platform ?? ["jne", "spx", "jnt", "sap", "sicepat"]).map((courier) => ({ courier, enabled: true })));
  h.tables.set(schema.storeSettings, [
    { kecamatanId: 101, kecamatanName: "Gudang", mengantarAreaId: over.origin === undefined ? ORIGIN : over.origin, couriers: over.merchant ?? null },
  ]);
  h.tables.set(schema.storeShippingMethods, over.picked ?? []);
  current.rep = over.rep === undefined ? uniq() : over.rep;
  h.tables.set(schema.kiriminajaAreas, [{ areaId: current.rep }]);
  h.tables.set(schema.kelurahan, over.kel ?? []);
}

let n = 0;
function uniq(): string {
  return (++n).toString(16).padStart(24, "d");
}

const ESTIMATE = {
  JNE: { price: 18000, estimatedSpecialPrice: 15300, unsupported_cod: false, estimate_delivery: "2-3 hari" },
  JT: { price: 17000, estimatedSpecialPrice: 14000, unsupported_cod: false },
  SAPLite: { price: 11000, estimatedSpecialPrice: 9000, unsupported_cod: true },
  spx: { price: 12000, estimatedSpecialPrice: 10000, unsupported_cod: false },
  JNECargo: { price: 50000, unsupported_cod: false },
  SiCepat: { price: 16000, unsupported: true },
};

let fetchMock: ReturnType<typeof vi.fn>;
function answer(body: unknown, status = 200) {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

beforeEach(() => {
  process.env.MENGANTAR_ENV = "sandbox";
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  answer({ success: true, data: ESTIMATE });
  h.weightForCart.mockReset().mockImplementation(weigh);
  seed();
});
afterEach(() => {
  delete process.env.MENGANTAR_ENV;
  vi.unstubAllGlobals();
  setProviderConfigLoader(null);
});

describe("quoteShipping — Mengantar-only (SOM-9)", () => {
  it("shippingConfigured checks whether MENGANTAR_ENV is explicitly set", async () => {
    config(true);
    expect(await shippingConfigured()).toBe(true);
    delete process.env.MENGANTAR_ENV;
    expect(await shippingConfigured()).toBe(false);
  });

  it("prices from the SELLER's area to the district representative, by the summed weight in KG", async () => {
    config(true);
    const q = await quoteShipping({ storeId: STORE, destinationId: 321, items: CART });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toMatch(/\/order\/estimate$/);
    expect(url.searchParams.get("origin_id")).toBe(ORIGIN);
    expect(url.searchParams.get("destination_id")).toBe(current.rep);
    expect(url.searchParams.get("courier")).toBe("all");
    expect(url.searchParams.get("weight")).toBe("2");
    expect(url.searchParams.has("COD_AMOUNT")).toBe(false);
    expect(h.weightForCart.mock.calls[0][2]).toHaveLength(3);
    expect(q).toMatchObject({ ok: true, provider: "mengantar", codEnabled: true, billableGrams: 2000, destinationAreaId: current.rep });
    expect(url.pathname.startsWith(`/api/public/${FAKE_KEY}/`)).toBe(true);
    expect(h.open).toHaveBeenCalledWith(STORE);
  });

  it("sends a fractional kg as-is and keeps the 1 kg floor", async () => {
    config(true);
    await quoteShipping({ storeId: STORE, destinationId: 322, items: [{ variantId: "a", qty: 1 }, { variantId: "b", qty: 2 }] });
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("weight")).toBe("1.5");
    fetchMock.mockClear();
    await quoteShipping({ storeId: STORE, destinationId: 323, items: [{ variantId: "c", qty: 1 }] });
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("weight")).toBe("1");
  });

  it("maps MgRate → QuotedRate: normalised courier, estimate key as type, PRICE (never special price), effective COD flag", async () => {
    config(true);
    const q = await quoteShipping({ storeId: STORE, destinationId: 324, items: CART });
    if (!q.ok) throw new Error(q.error);
    expect(q.rates).toEqual([
      { name: "JNE", code: "jne", type: "JNE", cost: 18000, etd: "2-3", cod: false, codMax: 5_000_000, group: "regular" },
      { name: "J&T Express", code: "jnt", type: "JT", cost: 17000, etd: "", cod: false, codMax: 5_000_000, group: "regular" },
      { name: "Shopee Express (SPX)", code: "spx", type: "spx", cost: 12000, etd: "", cod: true, codMax: 5_000_000, group: "regular" },
    ]);
    expect(findRate(q.rates, "jnt", "JT")?.cost).toBe(17000);
    expect(findRate(q.rates, "sicepat", "SiCepat")).toBeNull();
  });

  it("PRICES to the district representative always; BOOKS to the picked kelurahan when it has one", async () => {
    config(true);
    seed({ kel: [{ name: "Dago", mengantarAreaId: KEL_AREA }, { name: "Lebakgede", mengantarAreaId: null }] });
    const a = await quoteShipping({ storeId: STORE, destinationId: 325, kelurahan: "  dago ", items: CART });
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("destination_id")).toBe(current.rep);
    expect(a).toMatchObject({ ok: true, destinationAreaId: KEL_AREA });
    fetchMock.mockClear();
    const b = await quoteShipping({ storeId: STORE, destinationId: 326, kelurahan: "Lebakgede", items: CART });
    expect(b).toMatchObject({ ok: true, destinationAreaId: current.rep });
  });

  it("district with no Mengantar area → clean refusal, no network call", async () => {
    config(true);
    seed({ rep: null });
    const q = await quoteShipping({ storeId: STORE, destinationId: 327, items: CART });
    expect(q).toEqual({ ok: false, error: "Ongkir belum tersedia untuk kecamatan ini." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no seller Mengantar origin → clean refusal, never a store-city guess", async () => {
    config(true);
    seed({ origin: null });
    const q = await quoteShipping({ storeId: STORE, destinationId: 328, items: CART, storeCity: "Yogyakarta" });
    expect(q).toEqual({ ok: false, error: "Alamat pengambilan toko belum diatur." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an EMPTY platform courier list prices NOTHING on Mengantar", async () => {
    config(true);
    seed({ platform: [] });
    const q = await quoteShipping({ storeId: STORE, destinationId: 329, items: CART });
    expect(q).toMatchObject({ ok: true, provider: "mengantar", rates: [] });
  });

  it("a provider refusal or outage flags fromProvider so public routes substitute generic copy", async () => {
    config(true);
    answer({ success: false, message: "Origin tidak valid untuk akun ini" }, 400);
    const q = await quoteShipping({ storeId: STORE, destinationId: 330, items: CART });
    expect(q).toEqual({ ok: false, error: "Origin tidak valid untuk akun ini", fromProvider: true });
    seed();
    fetchMock.mockImplementation(async () => new Response("<html>502</html>", { status: 502 }));
    const q2 = await quoteShipping({ storeId: STORE, destinationId: 331, items: CART });
    expect(q2).toMatchObject({ ok: false, fromProvider: true });
  });

  it("an unconnected Mengantar store returns clean refusal without calling Mengantar", async () => {
    config(false);
    const q = await quoteShipping({ storeId: STORE, destinationId: 332, items: CART });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(q).toMatchObject({ ok: false, error: expect.stringContaining("not_connected") });
  });

  it("an UNSET MENGANTAR_ENV refuses without opening the store account", async () => {
    config(true);
    delete process.env.MENGANTAR_ENV;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const q = await quoteShipping({ storeId: STORE, destinationId: 337, items: CART });
    expect(warn.mock.calls.flat().join(" ")).toMatch(/MENGANTAR_ENV is not set/);
    warn.mockRestore();
    expect(h.open).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(q).toEqual({ ok: false, error: "Shipping belum dikonfigurasi." });
  });

  it("SOM-8: a COD quote forwards COD_AMOUNT and honors policy × unsupported_cod", async () => {
    config(true);
    answer({
      success: true,
      data: {
        JNE: { price: 18000, estimatedSpecialPrice: 15300, unsupported_cod: false },
        spx: { price: 12000, estimatedSpecialPrice: 10000, unsupported_cod: false },
        SiCepat: { price: 14000, estimatedSpecialPrice: 12000, unsupported_cod: true },
      },
    });
    const q = await quoteShipping({ storeId: STORE, destinationId: 336, items: CART, itemValue: 150000, cod: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(h.open).toHaveBeenCalledWith(STORE);
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("COD_AMOUNT")).toBe("150000");
    expect(q).toMatchObject({ ok: true, provider: "mengantar", codEnabled: true });
    if (q.ok) {
      expect(q.rates.find((r) => r.code === "spx")?.cod).toBe(true);
      expect(q.rates.find((r) => r.code === "jne")?.cod).toBe(false);
      expect(q.rates.find((r) => r.code === "sicepat")?.cod).toBe(false);
    }
  });

  it("caches per (account, origin, destination, kg) — and never caches an empty answer", async () => {
    config(true);
    const dest = 333;
    await quoteShipping({ storeId: STORE, destinationId: dest, items: CART });
    await quoteShipping({ storeId: STORE, destinationId: dest, items: CART });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await quoteShipping({ storeId: STORE, destinationId: dest, items: [{ variantId: "a", qty: 3 }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const key = mgEstimateCacheKey({ base: "https://x", key: FAKE_KEY }, ORIGIN, DISTRICT_REP, 2);
    expect(key.startsWith("mengantar:")).toBe(true);
    expect(key).not.toContain(FAKE_KEY);
    expect(key).toContain(`:${ORIGIN}:${DISTRICT_REP}:2`);
    expect(mgEstimateCacheKey({ base: "https://x", key: "other-account" }, ORIGIN, DISTRICT_REP, 2)).not.toBe(key);

    seed();
    answer({ success: true, data: {} });
    await quoteShipping({ storeId: STORE, destinationId: 334, items: CART });
    await quoteShipping({ storeId: STORE, destinationId: 334, items: CART });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("`couriers` narrows the answer (fast pair) but can never widen past policy", async () => {
    config(true);
    seed({ platform: ["jne"] });
    const q = await quoteShipping({ storeId: STORE, destinationId: 335, items: CART, couriers: ["spx", "jne", "jnt"] });
    if (!q.ok) throw new Error(q.error);
    expect(q.rates.map((r) => r.code)).toEqual(["jne"]);
  });

  it("an EMPTY fast scope stays ok with empty rates while full scope returns remaining couriers", async () => {
    config(true);
    seed({ platform: ["jnt"] });
    const fast = await quoteShipping({ storeId: STORE, destinationId: 338, items: CART, couriers: ["spx", "jne"] });
    expect(fast).toMatchObject({ ok: true, provider: "mengantar", rates: [] });
    const all = await quoteShipping({ storeId: STORE, destinationId: 338, items: CART });
    expect(all).toMatchObject({ ok: true, provider: "mengantar" });
    if (all.ok) expect(all.rates.map((r) => r.code)).toEqual(["jnt"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("mengantarRates — the courier rule (pure)", () => {
  const rate = (key: string, price = 10000): MgRate => ({
    key, shipment: { courier: key, cargo: false }, group: "regular", price, cost: price - 1000, cod: true, codFee: null, etd: "",
  });
  const all = [rate("JNE"), rate("JT"), rate("spx"), rate("SAP"), rate("SAPLite")];
  const codes = (rs: { code: string; type: string }[]) => rs.map((r) => `${r.code}:${r.type}`);

  it("platform ∩ merchant column when the store selected nothing per service", () => {
    expect(codes(mengantarRates(all, { pickupMode: "dropOff", platformOn: ["jne", "spx", "sap"], merchant: ["spx", "sap", "jnt"], picked: [] }))).toEqual([
      "spx:spx", "sap:SAP",
    ]);
  });

  it("a store with legacy service rows keeps ITS couriers, at every Mengantar service for them", () => {
    const picked = [{ courier: "jne", service: "REG" }, { courier: "spx", service: "1" }];
    expect(codes(mengantarRates(all, { pickupMode: "dropOff", platformOn: ["jne", "spx", "jnt"], merchant: null, picked }))).toEqual(["jne:JNE", "spx:spx"]);
  });

  it("a saved Mengantar selection is exact: only those estimate keys", () => {
    const picked = [{ courier: "sap", service: "SAP" }, { courier: "jne", service: "REG" }];
    expect(codes(mengantarRates(all, { pickupMode: "dropOff", platformOn: ["jne", "sap"], merchant: null, picked }))).toEqual(["sap:SAP"]);
  });

  it("empty platform list = no rates, whatever the store says", () => {
    expect(mengantarRates(all, { pickupMode: "dropOff", platformOn: [], merchant: null, picked: [] })).toEqual([]);
    expect(mengantarRates(all, { pickupMode: "dropOff", platformOn: [], merchant: ["jne"], picked: [{ courier: "jne", service: "JNE" }] })).toEqual([]);
  });

  it("without codPolicy every rate is non-COD and priced at `price`", () => {
    const out = mengantarRates([rate("JNE", 18000)], { pickupMode: "dropOff", platformOn: ["jne"], merchant: null, picked: [] });
    expect(out).toEqual([{ name: "JNE", code: "jne", type: "JNE", cost: 18000, etd: "", cod: false, codMax: 5_000_000, group: "regular" }]);
  });

  it("a legacy service row counts only for a class Mengantar sells — JNE YES alone does not open JNE Reguler", () => {
    const kaGroups = kaServiceGroups([
      { courier: "jne", services: [{ type: "REG23", group: "regular" }, { type: "YES23", group: "next_day" }] },
      { courier: "spx", services: [{ type: "1", group: "regular" }] },
      { courier: "jnt", services: [{ type: "EZ", group: "regular" }, { type: "JTCARGO", group: "cargo" }, "LEGACY"] },
    ]);
    const picked = [{ courier: "jne", service: "YES23" }, { courier: "spx", service: "1" }, { courier: "jnt", service: "JTCARGO" }];
    expect(codes(mengantarRates(all, { pickupMode: "dropOff", platformOn: ["jne", "spx", "jnt"], merchant: null, picked, kaGroups }))).toEqual(["spx:spx"]);
    expect(mengantarRates(all, { pickupMode: "dropOff", platformOn: ["jne", "spx", "jnt"], merchant: null, picked: [{ courier: "jne", service: "YES23" }], kaGroups })).toEqual([]);
    expect(codes(mengantarRates(all, { pickupMode: "dropOff", platformOn: ["jne"], merchant: null, picked: [{ courier: "jne", service: "OLD" }], kaGroups }))).toEqual(["jne:JNE"]);
  });

  it("never quotes a courier the booking mode cannot book", () => {
    const keys = [rate("JNE"), rate("pos"), rate("anteraja"), rate("spx")];
    const scope = { platformOn: ["jne", "pos", "anteraja", "spx"], merchant: null, picked: [] };
    expect(codes(mengantarRates(keys, { ...scope, pickupMode: "scheduledPickup" }))).toEqual(["jne:JNE", "anteraja:anteraja", "spx:spx"]);
    expect(codes(mengantarRates(keys, { ...scope, pickupMode: "dropOff" }))).toEqual(["jne:JNE", "pos:pos", "spx:spx"]);
  });

  it("never quotes a key with no TokoΦ courier", () => {
    expect(mengantarRates([rate("Ninja"), rate("JNECargo")], { pickupMode: "dropOff", platformOn: ["ninja", "jne"], merchant: null, picked: [] })).toEqual([]);
  });
});

describe("SOM Step C2 — deterministic live Mengantar destination fallback", () => {
  it("pickMengantarLiveArea matches exact (district, province) alias and refuses ambiguous multi-city hits", () => {
    const hits = [
      { id: "a1", province: "KALIMANTAN BARAT", city: "KAB. MEMPAWAH", district: "SUNGAI KUNYIT", subdistrict: "DESA B", postalCode: "78372", originCode: null, destinationCode: null },
      { id: "a2", province: "KALIMANTAN BARAT", city: "KAB. MEMPAWAH", district: "SUNGAI KUNYIT", subdistrict: "DESA A", postalCode: "78371", originCode: null, destinationCode: null },
    ];
    expect(pickMengantarLiveArea({ district: "Sei/Sungai Kunyit", city: "Kabupaten Pontianak (Mempawah)", province: "Kalimantan Barat" }, hits, null)).toBe("a2");
    expect(pickMengantarLiveArea({ district: "Sei/Sungai Kunyit", city: "Kabupaten Pontianak (Mempawah)", province: "Kalimantan Barat" }, hits, "Desa B")).toBe("a1");

    const ambig = [
      { id: "b1", province: "JAWA TENGAH", city: "KOTA SATU", district: "KEMBAR", subdistrict: "X", postalCode: "50001", originCode: null, destinationCode: null },
      { id: "b2", province: "JAWA TENGAH", city: "KOTA DUA", district: "KEMBAR", subdistrict: "Y", postalCode: "50002", originCode: null, destinationCode: null },
    ];
    expect(pickMengantarLiveArea({ district: "Kembar", city: "Kabupaten Lama", province: "Jawa Tengah" }, ambig, null)).toBeNull();
  });

  it("quoteShipping resolves an unbridged district via mgSearchArea once and caches it deterministically", async () => {
    config(true);
    seed({ rep: null });
    const liveAreaId = uniq();
    h.tables.set(schema.kiriminajaAreas, [
      { id: 9001, areaId: null, districtName: "Sei/Sungai Kunyit", cityType: "Kabupaten", cityName: "Pontianak (Mempawah)", provinceName: "Kalimantan Barat" },
    ]);
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/address/search")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              { _id: liveAreaId, PROVINCE_NAME: "KALIMANTAN BARAT", CITY_NAME: "KAB. MEMPAWAH", DISTRICT_NAME: "SUNGAI KUNYIT", SUBDISTRICT_NAME: "KUNYIT", ZIP_CODE: "78371" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: ESTIMATE }), { status: 200, headers: { "content-type": "application/json" } });
    });

    const q1 = await quoteShipping({ storeId: STORE, destinationId: 9001, items: CART });
    expect(q1).toMatchObject({ ok: true, provider: "mengantar", destinationAreaId: liveAreaId });
    const searchCalls1 = fetchMock.mock.calls.filter(([u]) => String(u).includes("/address/search"));
    expect(searchCalls1).toHaveLength(1);

    const q2 = await quoteShipping({ storeId: STORE, destinationId: 9001, items: CART });
    expect(q2).toMatchObject({ ok: true, provider: "mengantar", destinationAreaId: liveAreaId });
    const searchCalls2 = fetchMock.mock.calls.filter(([u]) => String(u).includes("/address/search"));
    expect(searchCalls2).toHaveLength(1);
  });
});
