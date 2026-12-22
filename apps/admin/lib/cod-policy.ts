import { isInstantCourier } from "@tokophi/lib/couriers";

// ─────────────────────────────────────────────────────────────────────────────
// COD policy — the DECISION half, kept PURE (no DB, no server-only imports) so the gate can be
// exercised with fixtures. `cod.ts` loads the rows and hands them here. Same split as `rbac-policy.ts`.
//
// Since SOM-8/SOM-9 (Mengantar only) and SHIP-CONFIG-1204, COD needs ALL of:
//   1. platform_cod.enabled              — the platform allows COD (Super Admin → Pengiriman → Kurir & COD)
//   2. store_settings.cod_enabled        — this merchant wants COD (default false)
//   3. platform_cod.max_amount_idr       — the TOTAL the buyer pays may not exceed the cap (0 = no cap)
//   4. platform_cod.allowed_provinces    — the buyer's province is listed (empty = anywhere)
//   5. store_settings.cod_couriers       — the picked courier is one this store lets collect cash
//      (default ['spx']), intersected with the platform-enabled, non-instant couriers;
//   6. Mengantar's live per-route flag (`providerRateCod`) — always wins;
//   7. the courier's own COD maximum (`COURIER_COD_MAX_IDR`).
// The per-service `platform_couriers.services[].codAllowed` flag of the KiriminAja era is read by
// nothing any more (stage D of SHIP-CONFIG-1204 removed its last reader and its Super Admin switch).
//
// 3+4 are the platform's RISK limits: an unpaid parcel refused at the door is the loss they bound.
// /api/public/ongkir labels rates with the EFFECTIVE flag; /api/public/order REJECTS a COD order that
// fails any condition — the UI is UX, that endpoint is the boundary.
// ─────────────────────────────────────────────────────────────────────────────

/** What the shopper actually asked for, checked against the policy. */
export type CodRequest = {
  courier?: string | null;
  /** the order TOTAL in IDR the buyer pays (goods + ongkir + COD fee) — what the driver collects */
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
  /** platform_cod.allowed_provinces, as stored ([] = every province) */
  allowedProvinces: string[];
  /** canonical courier codes allowed for COD (store allow-list ∩ platform-enabled couriers). */
  allowedCouriers: string[];
  /** Per-courier COD gate; `rateCodSupported` (Mengantar's live answer) always wins. */
  allowsCourier(courier?: string | null, rateCodSupported?: boolean): boolean;
  /** why COD is unavailable for THIS request (Bahasa Indonesia) — null = allowed. */
  reason(req: CodRequest): string | null;
};

/** The rows `cod.ts` loads from the DB — passed here as plain data. */
export type CodPolicyInput = {
  /** store_settings.cod_enabled for this store */
  storeCodEnabled: boolean | null | undefined;
  /** store_settings.cod_couriers (defaults to ['spx'] when null/omitted). */
  storeCodCouriers?: string[] | null;
  /** the single platform_cod row (or null if none) */
  platformCod: { enabled: boolean | null; maxAmountIdr: number | string | null; allowedProvinces: unknown } | null | undefined;
  /** every platform_couriers row (only `courier` + `enabled` are read) */
  couriers: { courier: string; enabled: boolean | null }[];
};

export const DEFAULT_MENGANTAR_COD_COURIERS = ["spx"] as const;

/**
 * The most each courier collects on delivery (Mengantar docs, Check Shipping Fee → Courier limits). The
 * estimate does not enforce it (except SPX), but booking refuses the order, so it is refused here first.
 */
/** What a quote tells the checkout, so it stops offering what the order API will refuse. undefined = no known limit. */
export const courierCodMax = (courier: string): number | undefined => COURIER_COD_MAX_IDR[courier.trim().toLowerCase()];

const COURIER_COD_MAX_IDR: Record<string, number> = {
  jne: 5_000_000,
  sicepat: 5_000_000,
  sap: 2_000_000,
  idx: 5_000_000,
  jnt: 5_000_000,
  lion: 5_000_000,
  anteraja: 2_000_000,
  pos: 2_000_000,
  spx: 5_000_000,
};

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

  const platformEnabledCouriers = new Set<string>();
  for (const row of input.couriers) {
    if (!row.enabled) continue;
    // Instant couriers are out of scope (@tokophi/lib/couriers) — a stale row cannot grant COD.
    if (isInstantCourier(row.courier)) continue;
    platformEnabledCouriers.add(row.courier.trim().toLowerCase());
  }

  // COD is per-store per-courier (SPX on by default for new stores; the seller toggles others in
  // Pengaturan → Pengiriman), bounded by the platform-enabled courier pool.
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
    return allowedCourierSet.has(courier.trim().toLowerCase());
  };

  const idr = (n: number) => "Rp" + n.toLocaleString("id-ID");

  return {
    storeEnabled,
    platformEnabled,
    enabled,
    maxAmountIdr,
    allowedProvinces,
    allowedCouriers,
    allowsCourier,
    reason({ courier, total, province, providerRateCod }: CodRequest) {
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

      // 5+6 — Mengantar's live route answer, then the store's courier list.
      if (providerRateCod === false) {
        return "Layanan pengiriman yang dipilih tidak mendukung COD untuk rute ini.";
      }
      if (!courier) return "COD memerlukan layanan pengiriman yang mendukung COD.";
      if (!allowedCourierSet.has(courier.trim().toLowerCase())) {
        return "Kurir yang dipilih belum diaktifkan untuk COD oleh toko ini.";
      }
      const courierMax = courierCodMax(courier);
      if (courierMax && typeof total === "number" && total > courierMax) {
        return `Kurir yang dipilih hanya menerima COD sampai ${idr(courierMax)}. Pilih kurir atau metode pembayaran lain.`;
      }
      return null;
    },
  };
}
