import { db, schema } from "@tokophi/db";
import { DEFAULT_SHIPPING_PROVIDER, getProviderConfig, type ShippingProvider } from "@tokophi/lib/provider-config";
import { eq } from "drizzle-orm";
import { buildCodPolicy } from "./cod-policy";
import type { CodPolicy } from "./cod-policy";

// COD policy — the DB-LOADING half. The decision logic lives in the PURE `cod-policy.ts`
// (`buildCodPolicy`), which is unit-tested with fixtures. This file only reads the rows and hands
// them over. See cod-policy.ts for the full contract.
//
// This is the ONE place that answers "may this order be paid on delivery?" — do not re-implement the
// check elsewhere. On Mengantar (SOM-8), per-courier COD is a store setting (`store_settings.cod_couriers`,
// defaulting to `['spx']`), bounded by `platform_cod`, enabled `platform_couriers`, and Mengantar's
// live per-route COD capability (`!unsupported_cod && coverage_cod !== false`).

export { normProvince, buildCodPolicy, DEFAULT_MENGANTAR_COD_COURIERS } from "./cod-policy";
export type { CodRequest, CodPolicy, StoredService, CodPolicyInput } from "./cod-policy";

export async function getCodPolicy(storeId: string, opts?: { provider?: ShippingProvider }): Promise<CodPolicy> {
  const [[ss], [st], [pc], couriers, cfg] = await Promise.all([
    db
      .select({ cod: schema.storeSettings.codEnabled, codCouriers: schema.storeSettings.codCouriers })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.storeId, storeId))
      .limit(1),
    db
      .select({ shippingProvider: schema.stores.shippingProvider })
      .from(schema.stores)
      .where(eq(schema.stores.id, storeId))
      .limit(1),
    db
      .select({
        enabled: schema.platformCod.enabled,
        maxAmountIdr: schema.platformCod.maxAmountIdr,
        allowedProvinces: schema.platformCod.allowedProvinces,
      })
      .from(schema.platformCod)
      .limit(1),
    db
      .select({
        courier: schema.platformCouriers.courier,
        services: schema.platformCouriers.services,
        enabled: schema.platformCouriers.enabled,
      })
      .from(schema.platformCouriers),
    getProviderConfig(),
  ]);

  const shippingProvider: ShippingProvider =
    opts?.provider ??
    (cfg.shipping === "mengantar" && st?.shippingProvider === "mengantar" ? "mengantar" : DEFAULT_SHIPPING_PROVIDER);

  return buildCodPolicy({
    storeCodEnabled: ss?.cod,
    storeCodCouriers: ss?.codCouriers ?? null,
    shippingProvider,
    platformCod: pc ?? null,
    couriers,
  });
}
