import { describe, it, expect } from "vitest";
import { buildCodPolicy, normProvince, type CodPolicyInput } from "./cod-policy";

// The COD gate — "the ONE place that answers may this order be paid on delivery?". /api/public/order
// rejects a COD order that fails any condition, so this is a money boundary, not UX. The cap and the
// province list were once stored and read nowhere (they bounded nothing). Since SHIP-CONFIG-1204 the
// per-courier rule is the STORE's list (`cod_couriers`); the KiriminAja-era per-service `codAllowed`
// flag is read by nothing.

// A store where COD is fully available: platform on, store on (SPX by default), Rp2jt cap, 6 provinces.
const base: CodPolicyInput = {
  storeCodEnabled: true,
  platformCod: {
    enabled: true,
    maxAmountIdr: 2_000_000,
    allowedProvinces: ["DI Yogyakarta", "Jawa Tengah", "Jawa Barat", "DKI Jakarta", "Banten", "Jawa Timur"],
  },
  couriers: [
    { courier: "spx", enabled: true },
    { courier: "jne", enabled: true },
    { courier: "sicepat", enabled: false }, // a disabled courier grants nothing
    { courier: "gosend", enabled: true }, // instant: out of scope
  ],
};
const mk = (o: Partial<CodPolicyInput> = {}) => buildCodPolicy({ ...base, ...o });
const okReq = { courier: "spx", total: 250_000, province: "DI Yogyakarta", providerRateCod: true };

describe("COD gate — the happy path and the two global switches", () => {
  it("all conditions agree → allowed (reason null)", () => {
    const p = mk();
    expect(p.enabled).toBe(true);
    expect(p.allowsCourier("spx", true)).toBe(true);
    expect(p.reason(okReq)).toBeNull();
  });

  it("platform OFF → nothing is COD, whatever the request", () => {
    const p = mk({ platformCod: { ...base.platformCod!, enabled: false } });
    expect(p.enabled).toBe(false);
    expect(p.allowsCourier("spx", true)).toBe(false);
    expect(p.reason(okReq)).toMatch(/tidak tersedia/i);
  });

  it("store OFF → this merchant refuses COD", () => {
    const p = mk({ storeCodEnabled: false });
    expect(p.enabled).toBe(false);
    expect(p.reason(okReq)).toMatch(/tidak menerima COD/i);
  });
});

describe("COD gate — condition 3: the cap (a risk limit that must actually bound)", () => {
  it("over the cap → rejected with the cap in the message", () => {
    expect(mk().reason({ ...okReq, total: 2_000_001 })).toMatch(/COD hanya untuk pesanan sampai/i);
  });
  it("exactly at the cap → allowed", () => {
    expect(mk().reason({ ...okReq, total: 2_000_000 })).toBeNull();
  });
  it("a missing or negative total cannot be checked → rejected, never assumed OK", () => {
    expect(mk().reason({ ...okReq, total: null })).toMatch(/tidak dapat diverifikasi/i);
    expect(mk().reason({ ...okReq, total: -1 })).toMatch(/tidak dapat diverifikasi/i);
  });
  it("cap = 0 means no PLATFORM cap → only the courier's own maximum (SPX Rp5jt) still bounds it", () => {
    const p = mk({ platformCod: { ...base.platformCod!, maxAmountIdr: 0 } });
    expect(p.reason({ ...okReq, total: 5_000_000 })).toBeNull();
  });
});

describe("COD gate — condition 4: the province allow-list (free-text, normalised)", () => {
  it("a province not on the list → rejected", () => {
    expect(mk().reason({ ...okReq, province: "Papua" })).toMatch(/belum tersedia untuk provinsi/i);
  });
  it("empty province while a list exists → asks for it (does not silently allow)", () => {
    expect(mk().reason({ ...okReq, province: "" })).toMatch(/Isi provinsi tujuan/i);
  });
  it("an empty allow-list means COD anywhere", () => {
    const p = mk({ platformCod: { ...base.platformCod!, allowedProvinces: [] } });
    expect(p.reason({ ...okReq, province: "Papua" })).toBeNull();
  });
  it("matches despite honorifics/spelling: 'Daerah Istimewa Yogyakarta' and 'prov. jawa barat'", () => {
    expect(mk().reason({ ...okReq, province: "Daerah Istimewa Yogyakarta" })).toBeNull();
    expect(mk().reason({ ...okReq, province: "prov. jawa barat" })).toBeNull();
  });
});

describe("COD gate — conditions 5+6: the store's courier list and Mengantar's live route flag", () => {
  it("a courier the store did not enable is refused; Mengantar's 'no COD here' always wins", () => {
    const p = mk();
    expect(p.reason({ ...okReq, courier: "jne" })).toMatch(/belum diaktifkan/i);
    expect(p.reason({ ...okReq, providerRateCod: false })).toMatch(/tidak mendukung COD untuk rute ini/i);
  });
  it("a disabled platform courier or an instant courier never grants COD, even if the store lists it", () => {
    const p = mk({ storeCodCouriers: ["spx", "sicepat", "gosend"] });
    expect(p.allowedCouriers).toEqual(["spx"]);
    expect(p.allowsCourier("sicepat", true)).toBe(false);
    expect(p.allowsCourier("gosend", true)).toBe(false);
  });
  it("no courier picked → COD needs a supporting service", () => {
    expect(mk().reason({ ...okReq, courier: null })).toMatch(/memerlukan layanan/i);
  });
  it("courier matching is case- and whitespace-insensitive", () => {
    expect(mk().allowsCourier(" SPX ", true)).toBe(true);
  });
});

describe("normProvince", () => {
  it("collapses honorifics and punctuation to a bare key", () => {
    expect(normProvince("DI Yogyakarta")).toBe(normProvince("Daerah Istimewa Yogyakarta"));
    expect(normProvince("prov. Jawa Barat")).toBe("jawabarat");
    expect(normProvince("DKI Jakarta")).toBe("jakarta");
  });
});

describe("buildCodPolicy — SOM-8 Mengantar per-store per-courier COD", () => {
  const COURIERS = [
    { courier: "spx", enabled: true },
    { courier: "jne", enabled: true },
    { courier: "jnt", enabled: true },
    { courier: "gosend", enabled: true },
    { courier: "sicepat", enabled: false },
  ];
  const PC = { enabled: true, maxAmountIdr: 2_000_000, allowedProvinces: ["Jawa Barat"] };

  it("defaults new stores to SPX only when storeCodCouriers is omitted", () => {
    const p = buildCodPolicy({ storeCodEnabled: true, platformCod: PC, couriers: COURIERS });
    expect(p.allowedCouriers).toEqual(["spx"]);
    expect(p.allowsCourier("spx", true)).toBe(true);
    expect(p.allowsCourier("jne", true)).toBe(false);
    expect(p.reason({ courier: "spx", total: 100_000, province: "Jawa Barat", providerRateCod: true })).toBeNull();
    expect(p.reason({ courier: "jne", total: 100_000, province: "Jawa Barat", providerRateCod: true })).toMatch(/belum diaktifkan/i);
  });

  it("allows every courier the seller enabled (intersected with enabled non-instant platform couriers) and lets unsupported_cod always win", () => {
    const p = buildCodPolicy({
      storeCodEnabled: true,
      storeCodCouriers: ["spx", "jne", "gosend", "sicepat"],
      platformCod: PC,
      couriers: COURIERS,
    });
    expect(p.allowedCouriers).toEqual(["jne", "spx"]);
    expect(p.allowsCourier("jne", true)).toBe(true);
    expect(p.allowsCourier("jne", false)).toBe(false);
    expect(p.allowsCourier("gosend", true)).toBe(false);
    expect(p.allowsCourier("sicepat", true)).toBe(false);
    expect(p.reason({ courier: "jne", total: 100_000, province: "Jawa Barat", providerRateCod: false })).toMatch(/tidak mendukung COD/);
    expect(p.reason({ courier: "jne", total: 2_500_000, province: "Jawa Barat", providerRateCod: true })).toMatch(/Rp2\.000\.000/);
    expect(p.reason({ courier: "jne", total: 100_000, province: "Papua", providerRateCod: true })).toMatch(/provinsi/);
  });
});

describe("COD gate — the courier's own maximum (Mengantar docs, Courier limits)", () => {
  const p = buildCodPolicy({
    storeCodEnabled: true,
    storeCodCouriers: ["spx", "sap"],
    platformCod: { enabled: true, maxAmountIdr: 0, allowedProvinces: [] }, // no platform cap
    couriers: [{ courier: "spx", enabled: true }, { courier: "sap", enabled: true }],
  });
  it("refuses above it, allows exactly it, and names the amount", () => {
    expect(p.reason({ courier: "sap", total: 2_000_000, providerRateCod: true })).toBeNull();
    expect(p.reason({ courier: "SAP", total: 2_000_001, providerRateCod: true })).toMatch(/Rp2\.000\.000/);
    expect(p.reason({ courier: "spx", total: 5_000_000, providerRateCod: true })).toBeNull();
    expect(p.reason({ courier: "spx", total: 5_000_001, providerRateCod: true })).toMatch(/Rp5\.000\.000/);
  });
});
