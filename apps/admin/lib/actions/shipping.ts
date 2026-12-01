"use server";
import { db, schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { normalizePhone } from "@tokophi/lib/validate";
import { requireCapability } from "@/lib/rbac";
import { withCurrentTenant, withTenant } from "@/lib/tenant";
import { isInstantCourier, isInstantService } from "@tokophi/lib/couriers";
import { resolveArea, kelurahanWithKaIdForDistrict, mengantarDestination } from "@/lib/data/areas";
import { bookMengantar, cancelMengantar, mengantarOrderRates, orderShippingProvider } from "@/lib/mengantar-shipping";
import { trackMengantar } from "@/lib/mengantar-tracking";

// SOM-9 (ADR 0023): TokoΦ ships exclusively through each store's own Mengantar account.
// Every shipment action keeps its RBAC capability gate here, verifies `orders.shipping_provider`,
// and delegates Mengantar orders to `lib/mengantar-shipping.ts` / `lib/mengantar-tracking.ts`.
// Historic pre-cutover orders (`shipping_provider IS NULL`) are read-only and cleanly refused
// before any courier call is attempted.

const LEGACY_READONLY_MSG = "Pesanan pengiriman lama bersifat baca-saja — penyedia pengiriman sebelumnya sudah dipensiunkan.";

const finishMengantar = <T>(orderNumber: string, result: T): T => {
  revalidatePath(`/pesanan/${orderNumber}`);
  return result;
};

/** Provider-neutral COD collection fee summary shown next to COD-capable rates. */
export type CodFeeInfo = {
  amount: number | null;
  pct: number | null;
  minimum: number | null;
};

export type Rate = {
  service: string;
  code: string;
  type: string;
  cost: number;
  etd: string;
  cod: boolean;
  group: string;
  codFee: CodFeeInfo;
  insurance: number;
  forceInsurance: boolean;
};

export async function getShippingRates(input: { orderNumber: string }): Promise<{
  ok: boolean;
  rates: Rate[];
  origin?: string;
  destination?: string;
  codEnabled?: boolean;
  error?: string;
}> {
  const session = await requireCapability("orders:write");
  const provider = await orderShippingProvider(session.storeId, input.orderNumber);
  if (provider === null) return { ok: false, rates: [], error: "Pesanan tidak ditemukan." };
  if (provider !== "mengantar") return { ok: false, rates: [], error: LEGACY_READONLY_MSG };
  return mengantarOrderRates(session.storeId, input.orderNumber);
}

// ---- Area autocomplete (sender-address picker, reads local reference tables) ----
export async function searchArea(q: string): Promise<{ id: number; text: string }[]> {
  if (!(await getSession())) return [];
  if (!q.trim()) return [];
  return resolveArea(q.trim());
}

/**
 * Kelurahan of a district, for the pickup-address form.
 * Districts with no kelurahan rows (~4% unmatched against Kemendagri) return []; the caller
 * lets the seller save without one rather than blocking them on missing reference data.
 */
export async function kelurahanOptions(
  districtId: number,
): Promise<{ name: string; postcode: string; kaKelurahanId: number | null }[]> {
  if (!(await getSession())) return [];
  if (!Number.isFinite(districtId) || districtId <= 0) return [];
  return kelurahanWithKaIdForDistrict(districtId);
}

export type SenderAddress = {
  name: string;
  phone: string;
  address: string;
  kecamatanId: number | null;
  kecamatanName: string;
  kelurahanId: number | null;
  kelurahanName: string;
  postcode: string;
};

export async function getSenderAddress(): Promise<SenderAddress | null> {
  if (!(await getSession())) return null;
  return withCurrentTenant(async (db) => {
    const [s] = await db.select().from(schema.storeSettings).limit(1);
    if (!s) return null;
    return {
      name: s.senderName ?? "",
      phone: s.senderPhone ?? "",
      address: s.senderAddress ?? "",
      kecamatanId: s.senderKecamatanId ?? null,
      kecamatanName: s.senderKecamatanName ?? "",
      kelurahanId: s.senderKelurahanId ?? null,
      kelurahanName: s.senderKelurahanName ?? "",
      postcode: s.senderPostcode ?? "",
    };
  });
}

export async function saveSenderAddress(input: {
  name: string;
  phone: string;
  address: string;
  kecamatanId: number | null;
  kecamatanName: string;
  kelurahanId?: number | null;
  kelurahanName?: string;
  postcode?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { storeId } = await requireCapability("settings:write");
  const postcode = (input.postcode ?? "").replace(/\D/g, "");
  const kelurahanId =
    input.kecamatanId && input.kelurahanId
      ? ((await kelurahanWithKaIdForDistrict(input.kecamatanId)).some((k) => k.kaKelurahanId === input.kelurahanId)
          ? input.kelurahanId
          : null)
      : null;
  const values = {
    senderPostcode: /^\d{5}$/.test(postcode) ? postcode : null,
    senderName: input.name,
    senderPhone: normalizePhone(input.phone) ?? input.phone,
    senderAddress: input.address,
    senderKecamatanId: input.kecamatanId,
    senderKecamatanName: input.kecamatanName,
    senderKelurahanId: kelurahanId,
    senderKelurahanName: input.kelurahanName ?? "",
    senderMengantarAreaId: input.kecamatanId ? ((await mengantarDestination(input.kecamatanId, input.kelurahanName ?? null))?.areaId ?? null) : null,
  };
  await withTenant(storeId, async (db) => {
    const [cur] = await db
      .select({
        name: schema.storeSettings.senderName,
        phone: schema.storeSettings.senderPhone,
        address: schema.storeSettings.senderAddress,
        kel: schema.storeSettings.senderKelurahanName,
        postcode: schema.storeSettings.senderPostcode,
        area: schema.storeSettings.senderMengantarAreaId,
      })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.storeId, storeId))
      .limit(1);
    const moved =
      !cur ||
      cur.name !== values.senderName ||
      cur.phone !== values.senderPhone ||
      cur.address !== values.senderAddress ||
      (cur.kel ?? "") !== values.senderKelurahanName ||
      (cur.postcode ?? null) !== values.senderPostcode ||
      (cur.area ?? null) !== values.senderMengantarAreaId;
    if (moved) {
      await db.update(schema.storeMengantarAccounts).set({ pickupAddressId: null, updatedAt: new Date() }).where(eq(schema.storeMengantarAccounts.storeId, storeId));
    }
    await db
      .insert(schema.storeSettings)
      .values({ storeId, ...values })
      .onConflictDoUpdate({
        target: schema.storeSettings.storeId,
        set: values,
      });
  });
  revalidatePath("/pengaturan");
  return { ok: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// Jasa Kirim — platform_couriers (enabled pool) ∩ store_shipping_methods (per-store selection)
// + store_settings.cod_enabled & store_settings.cod_couriers (SOM-8).
// ─────────────────────────────────────────────────────────────────────────────

export type PlatformService = {
  courier: string;
  type: string;
  name: string;
  group: string;
  cod: boolean;
  codAllowed: boolean;
};

type StoredService = {
  type: string;
  name: string;
  group: string;
  cod: boolean;
  codAllowed?: boolean;
};

/** Services the PLATFORM has enabled — the pool a merchant may offer. Global table → owner conn. */
export async function getPlatformServices(): Promise<PlatformService[]> {
  if (!(await getSession())) return [];
  const rows = await db
    .select({
      courier: schema.platformCouriers.courier,
      services: schema.platformCouriers.services,
      enabled: schema.platformCouriers.enabled,
    })
    .from(schema.platformCouriers);

  const out: PlatformService[] = [];
  for (const r of rows) {
    if (!r.enabled) continue;
    if (isInstantCourier(r.courier)) continue;
    const list = (r.services as StoredService[] | null) ?? [];
    for (const s of list) {
      if (typeof s !== "object" || !s.type) continue;
      if (isInstantService({ courier: r.courier, group: s.group })) continue;
      out.push({
        courier: r.courier,
        type: s.type,
        name: s.name,
        group: s.group,
        cod: !!s.cod,
        codAllowed: !!s.cod && s.codAllowed !== false,
      });
    }
  }
  return out;
}

/** The services THIS store offers. Empty = none picked yet (the UI then offers to enable all). */
export async function getStoreServices(): Promise<{ courier: string; type: string }[]> {
  if (!(await getSession())) return [];
  return withCurrentTenant(async (db) => {
    const rows = await db
      .select({
        courier: schema.storeShippingMethods.courier,
        service: schema.storeShippingMethods.service,
        enabled: schema.storeShippingMethods.enabled,
      })
      .from(schema.storeShippingMethods);
    return rows
      .filter((r) => r.enabled && !isInstantCourier(r.courier))
      .map((r) => ({ courier: r.courier, type: r.service }));
  });
}

export async function saveStoreServices(services: { courier: string; type: string }[]): Promise<{ ok: boolean; error?: string }> {
  const { storeId } = await requireCapability("settings:write");
  const clean = services.filter((s) => !isInstantCourier(s.courier));
  await withTenant(storeId, async (db) => {
    await db.delete(schema.storeShippingMethods);
    if (clean.length) {
      await db.insert(schema.storeShippingMethods).values(
        clean.map((s) => ({
          storeId,
          courier: s.courier,
          service: s.type,
          enabled: true,
        })),
      );
    }
  });
  revalidatePath("/pengaturan");
  return { ok: true };
}

/** The merchant's COD switch (store_settings.cod_enabled, migration 0038). */
export async function getCodEnabled(): Promise<boolean> {
  if (!(await getSession())) return false;
  return withCurrentTenant(async (db) => {
    const [s] = await db.select({ cod: schema.storeSettings.codEnabled }).from(schema.storeSettings).limit(1);
    return !!s?.cod;
  });
}

export async function setCodEnabled(on: boolean): Promise<{ ok: boolean; error?: string }> {
  const { storeId } = await requireCapability("settings:write");
  await withTenant(storeId, (db) =>
    db
      .insert(schema.storeSettings)
      .values({ storeId, codEnabled: on })
      .onConflictDoUpdate({
        target: schema.storeSettings.storeId,
        set: { codEnabled: on },
      }),
  );
  revalidatePath("/pengaturan");
  return { ok: true };
}

/** SOM-8: per-store Mengantar COD courier allow-list (`store_settings.cod_couriers`, defaults to `['spx']`). */
export async function getStoreCodCouriers(): Promise<string[]> {
  if (!(await getSession())) return ["spx"];
  return withCurrentTenant(async (db) => {
    const [s] = await db.select({ codCouriers: schema.storeSettings.codCouriers }).from(schema.storeSettings).limit(1);
    return Array.isArray(s?.codCouriers) ? s.codCouriers : ["spx"];
  });
}

export async function saveStoreCodCouriers(couriers: string[]): Promise<{ ok: boolean; error?: string }> {
  const { storeId } = await requireCapability("settings:write");
  const platformRows = await db
    .select({ courier: schema.platformCouriers.courier, enabled: schema.platformCouriers.enabled })
    .from(schema.platformCouriers);
  const valid = new Set(
    platformRows
      .filter((r) => r.enabled && !isInstantCourier(r.courier))
      .map((r) => r.courier.trim().toLowerCase()),
  );
  const clean = [
    ...new Set(
      (Array.isArray(couriers) ? couriers : [])
        .map((c) => String(c ?? "").trim().toLowerCase())
        .filter((c) => c && (valid.size === 0 || valid.has(c))),
    ),
  ];
  await withTenant(storeId, (tx) =>
    tx
      .insert(schema.storeSettings)
      .values({ storeId, codCouriers: clean })
      .onConflictDoUpdate({
        target: schema.storeSettings.storeId,
        set: { codCouriers: clean },
      }),
  );
  revalidatePath("/pengaturan");
  return { ok: true };
}

/** Automatic free shipping (PROMO P1, store_settings.free_ship_*). subtotal ≥ minIdr ⇒ ongkir gratis. */
export async function getFreeShip(): Promise<{
  enabled: boolean;
  minIdr: number;
}> {
  if (!(await getSession())) return { enabled: false, minIdr: 0 };
  return withCurrentTenant(async (db) => {
    const [s] = await db
      .select({
        enabled: schema.storeSettings.freeShipEnabled,
        minIdr: schema.storeSettings.freeShipMinIdr,
      })
      .from(schema.storeSettings)
      .limit(1);
    return { enabled: !!s?.enabled, minIdr: s?.minIdr ?? 0 };
  });
}

export async function setFreeShip(input: { enabled: boolean; minIdr: number }): Promise<{ ok: boolean }> {
  const { storeId } = await requireCapability("settings:write");
  const minIdr = Math.max(0, Math.round(input.minIdr || 0));
  await withTenant(storeId, (db) =>
    db
      .insert(schema.storeSettings)
      .values({
        storeId,
        freeShipEnabled: input.enabled,
        freeShipMinIdr: minIdr,
      })
      .onConflictDoUpdate({
        target: schema.storeSettings.storeId,
        set: { freeShipEnabled: input.enabled, freeShipMinIdr: minIdr },
      }),
  );
  revalidatePath("/pengaturan");
  return { ok: true };
}

// ---- Create, cancel, and track shipments (Mengantar-only; historic orders read-only) ----

export type CreateShipmentResult = {
  ok: boolean;
  /** Real courier waybill — null when not issued yet. NEVER back-filled with a booking ref. */
  awb?: string | null;
  /** Provider booking reference (`mg_order_code` / `mg_order_id`) — real, but NOT a waybill. */
  kaOrderId?: string;
  pickupNumber?: string;
  /** Booked, but no waybill yet → the label cannot be printed. */
  awbPending?: boolean;
  error?: string;
  /** The sender address is unusable → the UI links the merchant to Pengaturan → Alamat. */
  senderIncomplete?: boolean;
  /** Exactly which sender fields are missing. */
  missing?: string[];
  destinationGuessed?: string;
  /** When the courier will come — the provider's own pickup slot. Seller-facing text. */
  pickupAt?: string;
};

export async function createShipment(input: {
  orderNumber: string;
  service: string;
  serviceType: string;
  serviceName: string;
  cost: number;
  insurance?: boolean;
  cod?: boolean;
}): Promise<CreateShipmentResult> {
  const { storeId } = await requireCapability("orders:write");
  const provider = await orderShippingProvider(storeId, input.orderNumber);
  if (provider === null) return { ok: false, error: "Pesanan tidak ditemukan." };
  if (provider !== "mengantar") return { ok: false, error: LEGACY_READONLY_MSG };
  return finishMengantar(input.orderNumber, await bookMengantar(storeId, input));
}

export async function cancelShipment(
  orderNumber: string,
  _reason = "Dibatalkan oleh penjual",
): Promise<{ ok: boolean; error?: string; pending?: boolean }> {
  const { storeId } = await requireCapability("orders:write");
  const provider = await orderShippingProvider(storeId, orderNumber);
  if (provider === null) return { ok: false, error: "Pesanan tidak ditemukan." };
  if (provider !== "mengantar") return { ok: false, error: LEGACY_READONLY_MSG };
  return finishMengantar(orderNumber, await cancelMengantar(storeId, orderNumber));
}

export type TrackResult = {
  ok: boolean;
  message: string;
  /** Real courier waybill, once issued. */
  awb?: string | null;
  /** Provider booking reference the tracking was requested with. */
  kaOrderId?: string | null;
  status?: string | null;
  history: { date: string; desc: string }[];
  pending?: boolean;
};

export async function trackShipment(orderNumber: string): Promise<TrackResult> {
  const { storeId } = await requireCapability("orders:write");
  const provider = await orderShippingProvider(storeId, orderNumber);
  if (provider === null) return { ok: false, message: "Pesanan tidak ditemukan.", history: [] };
  if (provider !== "mengantar") {
    return { ok: false, message: LEGACY_READONLY_MSG, history: [] };
  }
  return finishMengantar(orderNumber, await trackMengantar(storeId, orderNumber));
}
