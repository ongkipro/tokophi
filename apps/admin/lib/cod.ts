import { db, schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import { buildCodPolicy } from "./cod-policy";
import type { CodPolicy } from "./cod-policy";

// COD policy — the DB-LOADING half. The decision logic lives in the PURE `cod-policy.ts`
// (`buildCodPolicy`), which is unit-tested with fixtures. This file only reads the rows and hands
// them over. See cod-policy.ts for the full contract.
//
// This is the ONE place that answers "may this order be paid on delivery?" — do not re-implement the
// check elsewhere. Per-courier COD is a store setting (`store_settings.cod_couriers`, default
// `['spx']`), bounded by `platform_cod`, enabled `platform_couriers`, and Mengantar's live per-route
// COD capability (`!unsupported_cod && coverage_cod !== false`).

export type { CodRequest, CodPolicy } from "./cod-policy";

export async function getCodPolicy(storeId: string): Promise<CodPolicy> {
  const [[ss], [pc], couriers] = await Promise.all([
    db
      .select({ cod: schema.storeSettings.codEnabled, codCouriers: schema.storeSettings.codCouriers })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.storeId, storeId))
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
      .select({ courier: schema.platformCouriers.courier, enabled: schema.platformCouriers.enabled })
      .from(schema.platformCouriers),
  ]);

  return buildCodPolicy({
    storeCodEnabled: ss?.cod,
    storeCodCouriers: ss?.codCouriers ?? null,
    platformCod: pc ?? null,
    couriers,
  });
}
