import { isInstantCourier } from "@tokophi/lib/couriers";
import type { ShippingProvider } from "@tokophi/lib/provider-config";

// ─────────────────────────────────────────────────────────────────────────────
// COD policy — the DECISION half, kept PURE (no DB, no server-only imports) so the five-condition gate
// can be exercised with fixtures. `cod.ts` loads the three rows from the DB and hands them here; this
// module turns them into a CodPolicy whose `allows()` / `reason()` are pure closures. Same split as
// `rbac-policy.ts` (pure matrix) vs `rbac.ts` (server enforcement).
//
// FIVE switches must all agree (migration 0038 + lib/actions/shipping.ts):
//   1. platform_cod.enabled                     — the platform allows COD at all
//   2. store_settings.cod_enabled               — this MERCHANT wants COD (0038, default false)
//   3. platform_cod.max_amount_idr              — the order total may not exceed the cap (0 = no cap)
//   4. platform_cod.allowed_provinces           — the buyer's province must be listed (empty = anywhere)
//   5. platform_couriers.services[].codAllowed  — this SERVICE may carry it (super-admin), and
//      KiriminAja itself reports cod=true for it (services[].cod). The courier row must be enabled.
//
// 3+4 are the platform's RISK limits — the whole point of COD being a money decision: an unpaid Rp8jt
// parcel refused at the door in a province we have no return leg for is the loss this table exists to
// bound. They were stored but never read, so they bounded nothing.
//
// Both public endpoints go through this: /api/public/ongkir labels the rates with the EFFECTIVE
// per-service flag, and /api/public/order REJECTS a COD order that fails ANY of the five — the UI is
// UX, that endpoint is the boundary. A script posting channelCode:"cod" cannot force COD past the cap,
// outside the allowed provinces, or on a store that turned it off.
// ─────────────────────────────────────────────────────────────────────────────

/** What the shopper actually asked for, checked against the policy. */
export type CodRequest = {
  courier?: string | null;
  serviceType?: string | null;
  /** order total in IDR (subtotal + ongkir) — what the driver would collect */
  total?: number | null;
  /** buyer's province, as typed at checkout (free text — normalised below) */
  province?: string | null;
  /** Live provider quote COD capability for this route (`!unsupported_cod && coverage_cod !== false`). */
  providerRateCod?: boolean;
};

export type CodPolicy = {
  /** store_settings.cod_enabled */
  storeEnabled: boolean;
  /** platform_cod.enabled */
  platformEnabled: boolean;
  /** COD is possible for this store at all (both global switches on). Still per-request below. */
  enabled: boolean;
  /** platform_cod.max_amount_idr (0 = no cap) */
  maxAmountIdr: number;
  /** platform_cod.allowed_provinces, normalised ([] = every province) */
  allowedProvinces: string[];
  /** SOM-8: canonical courier codes allowed for COD on Mengantar (store allow-list ∩ platform enabled couriers). */
  allowedCouriers: string[];
  /** …and this courier+service is COD-allowed at the policy level. */
  allows(courier?: string | null, serviceType?: string | null): boolean;
  /** SOM-8: Mengantar per-courier COD gate (`rateCodSupported` from live `mgEstimate` always wins). */
  allowsCourier(courier?: string | null, rateCodSupported?: boolean): boolean;
  /** why COD is unavailable for THIS request (Bahasa Indonesia) — null = allowed. */
  reason(req: CodRequest): string | null;
};

export type StoredService = { type?: string; name?: string; group?: string; cod?: boolean; codAllowed?: boolean };

/** The rows `cod.ts` loads from the DB — passed here as plain data. */
export type CodPolicyInput = {
  /** store_settings.cod_enabled for this store */
  storeCodEnabled: boolean | null | undefined;
  /** SOM-8: store_settings.cod_couriers (defaults to ['spx'] when omitted on Mengantar). */
  storeCodCouriers?: string[] | null;
  /** Active shipping provider for this store (`mengantar` uses per-store courier switches; legacy uses platform service `codAllowed`). */
  shippingProvider?: ShippingProvider;
  /** the single platform_cod row (or null if none) */
  platformCod: { enabled: boolean | null; maxAmountIdr: number | string | null; allowedProvinces: unknown } | null | undefined;
  /** every platform_couriers row */
  couriers: { courier: string; services: unknown; enabled: boolean | null }[];
};

export const DEFAULT_MENGANTAR_COD_COURIERS = ["spx"] as const;

const key = (courier: string, type: string) => `${courier.trim().toLowerCase()}:${type.trim().toLowerCase()}`;

// Province matching is by NORMALISED name, because the buyer TYPES their province into a free-text
// field (the datalist is a suggestion, not a constraint): "DI Yogyakarta", "Daerah Istimewa
// Yogyakarta", "prov. jawa barat" must all match the stored list. We strip honorifics/prefixes and
// all non-alphanumerics. This is a best-effort string match, NOT a verified geography: a determined
// client can type "Jawa Barat" and ship to Papua. Bounding that needs the destination the ongkir
// quote was actually issued for (KiriminAja district id → province), which the order API does not
// currently receive — see the note at the call site in app/api/public/order/route.ts.
export const normProvince = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\b(provinsi|prov\.?|daerah istimewa|daerah khusus ibukota|d\.?k\.?i\.?|d\.?i\.?y?\.?)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");

/** Turn the loaded rows into a policy. PURE — the returned closures capture plain values only. */
export function buildCodPolicy(input: CodPolicyInput): CodPolicy {
  const storeEnabled = !!input.storeCodEnabled;
  const platformEnabled = !!input.platformCod?.enabled;
  const enabled = storeEnabled && platformEnabled;
  const maxAmountIdr = Number(input.platformCod?.maxAmountIdr ?? 0);
  const provinceList = Array.isArray(input.platformCod?.allowedProvinces) ? (input.platformCod!.allowedProvinces as unknown[]) : [];
  const allowedProvinces = provinceList.filter((p): p is string => typeof p === "string" && !!p.trim());
  const allowedProvinceKeys = new Set(allowedProvinces.map(normProvince));
  const useMengantar = input.shippingProvider === "mengantar";

  const platformEnabledCouriers = new Set<string>();
  const allowedServices = new Set<string>();
  for (const row of input.couriers) {
    if (!row.enabled) continue;
    // Instant couriers are out of scope (@tokophi/lib/couriers) — a stale row cannot grant COD on a
    // service the product no longer ships with.
    if (isInstantCourier(row.courier)) continue;
    platformEnabledCouriers.add(row.courier.trim().toLowerCase());
    const list = (row.services as StoredService[] | null) ?? [];
    for (const s of list) {
      // legacy rows stored plain strings ("REG") — no cod info, so no COD
      if (typeof s !== "object" || !s?.type) continue;
      if (s.cod && s.codAllowed !== false) allowedServices.add(key(row.courier, s.type));
    }
  }

  // SOM-8: on Mengantar, COD is per-store per-courier (SPX on by default for new stores; seller
  // toggles other couriers in Pengaturan → Pengiriman), bounded by the platform-enabled courier pool.
  const storePick = input.storeCodCouriers === undefined || input.storeCodCouriers === null
    ? [...DEFAULT_MENGANTAR_COD_COURIERS]
    : input.storeCodCouriers;
  const allowedCourierSet = new Set(
    storePick
      .map((c) => String(c ?? "").trim().toLowerCase())
      .filter((c) => c && platformEnabledCouriers.has(c)),
  );
  const allowedCouriers = [...allowedCourierSet].sort();

  const allowsCourier = (courier?: string | null, rateCodSupported = true) => {
    if (!enabled || !rateCodSupported || !courier) return false;
    const c = courier.trim().toLowerCase();
    return allowedCourierSet.has(c);
  };

  const allows = (courier?: string | null, serviceType?: string | null) => {
    if (!enabled || !courier) return false;
    if (useMengantar) return allowsCourier(courier, true);
    return !!serviceType && allowedServices.has(key(courier, serviceType));
  };

  const idr = (n: number) => "Rp" + n.toLocaleString("id-ID");

  return {
    storeEnabled,
    platformEnabled,
    enabled,
    maxAmountIdr,
    allowedProvinces,
    allowedCouriers,
    allows,
    allowsCourier,
    reason({ courier, serviceType, total, province, providerRateCod }: CodRequest) {
      if (!platformEnabled) return "COD sedang tidak tersedia.";
      if (!storeEnabled) return "Toko ini tidak menerima COD (bayar di tempat).";

      // 3 — the cap. A missing/negative total cannot be checked against a cap → reject, don't assume.
      if (maxAmountIdr > 0) {
        if (typeof total !== "number" || !Number.isFinite(total) || total < 0) {
          return "Total pesanan tidak dapat diverifikasi untuk COD.";
        }
        if (total > maxAmountIdr) {
          return `COD hanya untuk pesanan sampai ${idr(maxAmountIdr)}. Silakan pilih metode pembayaran lain.`;
        }
      }

      // 4 — the province allow-list (empty list = COD anywhere).
      if (allowedProvinceKeys.size > 0) {
        const p = province ? normProvince(province) : "";
        if (!p) return "Isi provinsi tujuan terlebih dahulu untuk memakai COD.";
        if (!allowedProvinceKeys.has(p)) return "COD belum tersedia untuk provinsi tujuanmu.";
      }

      // 5 — the service/courier actually picked (and live provider route capability).
      if (providerRateCod === false) {
        return "Layanan pengiriman yang dipilih tidak mendukung COD untuk rute ini.";
      }
      if (!courier || (!useMengantar && !serviceType)) {
        return "COD memerlukan layanan pengiriman yang mendukung COD.";
      }
      if (useMengantar) {
        if (!allowedCourierSet.has(courier.trim().toLowerCase())) {
          return "Kurir yang dipilih belum diaktifkan untuk COD oleh toko ini.";
        }
      } else if (!allowedServices.has(key(courier, serviceType!))) {
        return "Layanan pengiriman yang dipilih tidak mendukung COD.";
      }
      return null;
    },
  };
}
