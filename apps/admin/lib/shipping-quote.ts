import "server-only";
import { db, schema } from "@tokophi/db";
import { and, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { mgEstimate, mgCourierCode, mgPickupModeFromEnv, mgUnbookableInMode, MengantarNotWhitelistedError, type MgPickupMode, type MgRate } from "@tokophi/lib/mengantar";
import { getProviderConfig, type MengantarConfig, type ShippingProvider } from "@tokophi/lib/provider-config";
import { openFailureMessage, openStoreMengantar, refreshStoreMengantarKey } from "@tokophi/db/mengantar-account";
import { cacheGet, cacheSet } from "@tokophi/lib/cache";
import { courierName, isInstantCourier } from "@tokophi/lib/couriers";
import { mengantarDestination, resolveMengantarDestinationFallback } from "@/lib/data/areas";
import { getCodPolicy, type CodPolicy } from "@/lib/cod";
import { courierCodMax } from "@/lib/cod-policy";
import { weightForCart, type CartItemRef } from "@/lib/shipping-weight";

// ─────────────────────────────────────────────────────────────────────────────
// THE ONE PLACE A SHIPPING PRICE IS PRODUCED (Mengantar-only — SOM-9 / ADR 0023).
//
// `/api/public/ongkir` quotes the checkout, and `/api/public/order` RE-QUOTES the order it is about
// to write. They must be the same function, or they are two prices — and the one the order keeps is
// the one that decides what the buyer pays.
//
// Everything a price depends on is read from the SELLER'S data, never from the shopper's browser:
//   · ORIGIN  — store_settings.sender_mengantar_area_id (never a store-city fuzzy guess)
//   · WEIGHT  — Σ product_variants.weight_grams over the cart (lib/shipping-weight.ts, 1 kg floor)
//   · SCOPE   — (platform-enabled couriers) ∩ (the merchant's per-service selection)
//   · COD     — Mengantar's live per-route flag × store/platform COD policy (`lib/cod.ts`)
// The client says WHAT is in the cart and WHERE it goes; the server says what that costs.
// ─────────────────────────────────────────────────────────────────────────────

export type QuotedRate = {
  name: string;
  /** courier code, e.g. "spx" */
  code: string;
  /** Mengantar estimate key within that courier, e.g. "spx" or "JNE" */
  type: string;
  cost: number;
  etd: string;
  /** EFFECTIVE cod flag (provider route capability × store/platform policy) */
  cod: boolean;
  /** the most this courier collects on delivery (IDR, the buyer's total); absent = no known limit */
  codMax?: number;
  /** speed class: regular | economy */
  group: string;
};

export type Quote =
  | {
      ok: true;
      rates: QuotedRate[];
      /** Σ weight of the cart, in grams (what it really weighs) */
      grams: number;
      /** what we quoted against: max(grams, 1000) — couriers bill a 1 kg minimum */
      billableGrams: number;
      /** lines whose variant had no weight_grams and fell back to the default (documented, not silent) */
      weightFallback: string[];
      codEnabled: boolean;
      /** Provider that priced this quote (`"mengantar"`). Stamped onto `orders.shipping_provider`. */
      provider: ShippingProvider;
      /** Destination Mengantar area `_id` the booking uses (`orders.ship_mengantar_area_id`). */
      destinationAreaId: string | null;
      origin: number;
      originFrom: "pickup" | "store-city";
      originName: string | null;
    }
  | {
      ok: false;
      error: string;
      /**
       * TRUE when `error` is the courier API's own text, not ours.
       * Public shopper routes substitute their own copy for these and log this one.
       */
      fromProvider?: true;
    };

export type QuoteInput = {
  storeId: string;
  /** stores.city — displayed as label fallback when sender_kecamatan_name is empty */
  storeCity?: string | null;
  destinationId: number;
  /**
   * The kelurahan NAME the shopper picked, when they picked one. Re-matched exactly inside
   * `destinationId` for the booking area id (`orders.ship_mengantar_area_id`).
   */
  kelurahan?: string | null;
  items: CartItemRef[];
  /** declared goods value / COD total. Comes from the SERVER-priced subtotal in the order API. */
  itemValue?: number;
  /**
   * Narrow the returned rates to these courier codes (fast pair vs full list). Policy filtering
   * always applies first, so this narrows and can never widen past platform ∩ store scope.
   */
  couriers?: string[];
  /** The order is COD — forwards `COD_AMOUNT` to Mengantar's estimate endpoint. */
  cod?: boolean;
};

/** The couriers the checkout displays up front; everything else is behind "Pilih ekspedisi lain". */
export const FAST_COURIERS = ["spx", "jne"] as const;

/** Find the rate the shopper picked inside a fresh quote. Courier + service_type — a label cannot. */
export function findRate(rates: QuotedRate[], code?: string | null, type?: string | null): QuotedRate | null {
  if (!code || !type) return null;
  const c = String(code).trim().toLowerCase();
  const t = String(type).trim();
  return rates.find((r) => r.code.toLowerCase() === c && String(r.type) === t) ?? null;
}

/**
 * Can ANY store quote right now? Public ongkir asks before resolving a store.
 * Requires `MENGANTAR_ENV` explicitly named in this process so an unset env never quietly prices
 * real checkouts against sandbox.
 */
export async function shippingConfigured(): Promise<boolean> {
  return (await getProviderConfig()).mengantar.envSource === "env";
}

/**
 * THE DISPATCH (SOM-9: Mengantar-only). Quote and re-quote both come through here so the checkout
 * price and the order's stored price always agree.
 */
export async function quoteShipping(input: QuoteInput): Promise<Quote> {
  const cfg = await getProviderConfig();
  if (cfg.mengantar.envSource !== "env") {
    console.warn("[shipping/quote] MENGANTAR_ENV is not set in this process — refusing to quote");
    return { ok: false, error: "Shipping belum dikonfigurasi." };
  }
  const acc = await openStoreMengantar(input.storeId);
  if (!acc.ok) {
    return { ok: false, error: openFailureMessage(acc.reason) };
  }
  return quoteMengantar(input, acc.cfg);
}

// ─────────────────────────────────────────────────────────────────────────────
// MENGANTAR QUOTING (prepaid & COD)
// ─────────────────────────────────────────────────────────────────────────────

const MG_PRICE_TTL = 10 * 60 * 1000;

/**
 * The cache key of a Mengantar estimate: one-way fingerprint of host + store key (each store's
 * account has its own volume discount), origin, destination, kg, and optional COD amount.
 */
export function mgEstimateCacheKey(
  cfg: Pick<MengantarConfig, "base" | "key">,
  originId: string,
  destinationId: string,
  kg: number,
  codAmount?: number,
): string {
  const fp = createHash("sha256").update(`${cfg.base}\n${cfg.key}`).digest("hex").slice(0, 12);
  const codSuffix = codAmount && codAmount > 0 ? `:cod=${Math.round(codAmount)}` : "";
  return `mengantar:estimate:${fp}:${originId}:${destinationId}:${kg}${codSuffix}`;
}

export type MgScope = {
  /** platform_couriers enabled (instant excluded). EMPTY = NOTHING is quotable. */
  platformOn: string[];
  /** store_settings.couriers — null = the merchant never narrowed it. */
  merchant: string[] | null;
  /** the store's ENABLED store_shipping_methods rows (legacy service keys and/or Mengantar keys). */
  picked: { courier: string; service: string }[];
  /**
   * `courier:service` → speed class (`platform_couriers.services[].group`), from `kaServiceGroups`.
   * Lets rule 3 count a courier only for the classes Mengantar actually sells (regular / economy).
   */
  kaGroups?: ReadonlyMap<string, string>;
  /** The booking mode the order will be booked in; couriers it cannot book are not quoted (`mgUnbookableInMode`). */
  pickupMode: MgPickupMode;
  /** SOM-8: COD policy for this store — `rate.cod` is true iff `r.cod` (Mengantar route capability) ∧ `codPolicy.allowsCourier(code, r.cod)`. */
  codPolicy?: Pick<CodPolicy, "allowsCourier" | "enabled"> | null;
};

/** Mengantar sells regular/economy classes; Same Day / Next Day / Kargo have no Mengantar equivalent. */
const MG_SELLABLE_KA_GROUPS = new Set(["regular", "reguler", "economy"]);

/** `platform_couriers` rows → `courier:service` → group, for `MgScope.kaGroups`. Legacy string entries are skipped. */
export function kaServiceGroups(rows: { courier: string; services: unknown }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    for (const s of Array.isArray(r.services) ? r.services : []) {
      if (s && typeof s === "object" && typeof s.type === "string" && typeof s.group === "string") out.set(`${r.courier}:${s.type}`, s.group.toLowerCase());
    }
  }
  return out;
}

/**
 * MgRate[] → QuotedRate[] under the courier rule. Pure, tested without a database.
 *
 *   1. PLATFORM: the rate's TokoΦ courier (`mgCourierCode`) must be platform-enabled. An empty
 *      platform list means NO rates — never "all allowed".
 *   2. STORE courier column: when set, the courier must be in it.
 *   3. STORE per-service selection (`store_shipping_methods`, keyed courier + service):
 *      · rows whose `service` is a Mengantar estimate key OF THAT courier exist → only those keys;
 *      · otherwise, if the store has legacy service rows → only the COURIERS those rows name,
 *        for classes Mengantar sells (Reguler / Hemat, `kaGroups`);
 *      · no rows at all → no further narrowing (rules 1–2 still apply).
 *   4. Unknown/cargo keys (`mgCourierCode` null) are never quoted.
 *   5. A courier the booking mode cannot book is never quoted (`mgUnbookableInMode`).
 */
export function mengantarRates(rates: MgRate[], scope: MgScope): QuotedRate[] {
  const platform = new Set(scope.platformOn);
  const merchant = scope.merchant ? new Set(scope.merchant) : null;
  const mgPicked = scope.picked.filter((p) => mgCourierCode(p.service) === p.courier);
  const services = mgPicked.length ? new Set(mgPicked.map((p) => `${p.courier}:${p.service.toLowerCase()}`)) : null;
  const sellable = (p: { courier: string; service: string }) => {
    const g = scope.kaGroups?.get(`${p.courier}:${p.service}`);
    return !g || MG_SELLABLE_KA_GROUPS.has(g);
  };
  const kaCouriers = !services && scope.picked.length ? new Set(scope.picked.filter(sellable).map((p) => p.courier)) : null;
  const out: QuotedRate[] = [];
  for (const r of rates) {
    const code = mgCourierCode(r.key);
    if (!code) continue;
    if (mgUnbookableInMode(r.key, scope.pickupMode)) continue;
    if (!platform.has(code)) continue;
    if (merchant && !merchant.has(code)) continue;
    if (services && !services.has(`${code}:${r.key.toLowerCase()}`)) continue;
    if (kaCouriers && !kaCouriers.has(code)) continue;
    out.push({
      name: courierName(code),
      code,
      type: r.key,
      // `price` = the public courier charge, what the SHOPPER pays. `r.cost` (estimatedSpecialPrice,
      // the integrator discount) is never a shopper price.
      cost: r.price,
      etd: r.etd,
      // SOM-8: effective COD flag on Mengantar — Mengantar's live per-route flag (`r.cod`, where
      // `unsupported_cod: true` or `coverage_cod: false` is always false) × store & platform policy.
      cod: Boolean(r.cod && scope.codPolicy?.allowsCourier(code, r.cod)),
      codMax: courierCodMax(code),
      group: r.group,
    });
  }
  return out;
}

async function quoteMengantar(input: QuoteInput, mg: MengantarConfig): Promise<Quote> {
  if (!Number.isFinite(input.destinationId) || input.destinationId <= 0) {
    return { ok: false, error: "Tujuan belum dipilih." };
  }

  const [platformRows, settingsRows, codPolicy] = await Promise.all([
    db
      .select({ courier: schema.platformCouriers.courier, enabled: schema.platformCouriers.enabled, services: schema.platformCouriers.services })
      .from(schema.platformCouriers),
    db
      .select({
        kecamatanId: schema.storeSettings.senderKecamatanId,
        kecamatanName: schema.storeSettings.senderKecamatanName,
        mengantarAreaId: schema.storeSettings.senderMengantarAreaId,
        couriers: schema.storeSettings.couriers,
      })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.storeId, input.storeId))
      .limit(1),
    getCodPolicy(input.storeId),
  ]);
  const platformOn = platformRows.filter((p) => p.enabled && !isInstantCourier(p.courier)).map((p) => p.courier);
  const settings = settingsRows[0];

  // ORIGIN — the seller's own Mengantar area id, nothing else. No store-city fuzzy fallback:
  // a quote from a guessed origin would be a price for a pickup we cannot book.
  const origin = settings?.mengantarAreaId?.trim();
  if (!origin) return { ok: false, error: "Alamat pengambilan toko belum diatur." };

  // PRICE vs BOOKING destination: PRICE quotes to the kecamatan's representative area so the
  // storefront's kelurahan-less rate request and /api/public/order's re-quote agree. The picked
  // kelurahan (when bridged) is stamped onto `orders.ship_mengantar_area_id` for booking.
  const priceDest = await resolveMengantarDestinationFallback(input.destinationId, null, { cfg: mg });
  if (!priceDest) return { ok: false, error: "Ongkir belum tersedia untuk kecamatan ini." };
  const dest = (await mengantarDestination(input.destinationId, input.kelurahan)) ?? priceDest;

  const picked = await db
    .select({ courier: schema.storeShippingMethods.courier, service: schema.storeShippingMethods.service })
    .from(schema.storeShippingMethods)
    .where(and(eq(schema.storeShippingMethods.storeId, input.storeId), eq(schema.storeShippingMethods.enabled, true)));

  const cart = (input.items ?? []).filter((i) => (i.qty ?? 0) > 0);
  if (!cart.length) return { ok: false, error: "Keranjang kosong — ongkir tidak bisa dihitung." };
  const pkg = await weightForCart(db, input.storeId, cart);
  const kg = pkg.billableGrams / 1000;
  const codAmount = input.cod ? Math.max(1, Math.round(input.itemValue || 100_000)) : undefined;

  const cacheKey = mgEstimateCacheKey(mg, origin, priceDest.areaId, kg, codAmount);
  let all = cacheGet<MgRate[]>(cacheKey);
  if (!all) {
    let r: Awaited<ReturnType<typeof mgEstimate>>;
    try {
      r = await mgEstimate(
        { originId: origin, destinationId: priceDest.areaId, kg, ...(codAmount ? { codAmount } : {}) },
        { cfg: mg },
      );
    } catch (e) {
      if (e instanceof MengantarNotWhitelistedError) void refreshStoreMengantarKey(input.storeId);
      return { ok: false, error: e instanceof Error ? e.message : "Gagal mengambil tarif.", fromProvider: true };
    }
    if (!r.ok) return { ok: false, error: r.error || "Gagal mengambil tarif.", fromProvider: true };
    all = r.data;
    if (all.length > 0) cacheSet(cacheKey, all, MG_PRICE_TTL);
  }

  let rates = mengantarRates(all, {
    platformOn,
    merchant: settings?.couriers ?? null,
    picked,
    kaGroups: kaServiceGroups(platformRows),
    pickupMode: mgPickupModeFromEnv(),
    codPolicy,
  });
  if (input.couriers?.length) {
    const want = new Set(input.couriers.map((c) => c.toLowerCase()));
    rates = rates.filter((x) => want.has(x.code));
  }

  return {
    ok: true,
    rates,
    grams: pkg.grams,
    billableGrams: pkg.billableGrams,
    weightFallback: pkg.missing,
    codEnabled: codPolicy.enabled,
    provider: "mengantar",
    destinationAreaId: dest.areaId,
    origin: settings?.kecamatanId ?? 0,
    originFrom: "pickup",
    originName: settings?.kecamatanName || input.storeCity || null,
  };
}
