"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@tokophi/db";
import { sql, type SQL } from "drizzle-orm";
import { requireCapability } from "@/lib/rbac";
import { withTenant } from "@/lib/tenant";
import { settlePluginPaymentCallback } from "@/lib/plugin-payment-settlement";
import { releasePurchase } from "@/lib/tracking-events";
import {
  activatePlugin,
  deactivatePlugin,
  findPlugin,
  listPlugins,
  runOrderCreated,
  uninstallPlugin,
} from "@/lib/plugins/registry";
import {
  kelolaOrderState,
  kelolaSettingsView,
  kelolaSyncSummary,
  loadKelolaStore,
  pushKelolaOrder,
  saveKelolaConnection,
  setKelolaPushLeads,
} from "@/lib/plugins/kelola/sync";
import {
  autolarisSettingsView,
  checkAutolarisOrderAdvice,
  saveAutolarisConnection,
  setAutolarisChannelEnabled,
  syncAutolarisChannels,
} from "@/lib/plugins/autolaris/sync";

// Toko Online → Plugin (`/plugin`, ADR 0021, KEL-001). Activating a plugin and pasting its credential is
// `plugins:manage` — OWNER ONLY (rbac-policy.ts): Kelola receives every order's shopper name, WhatsApp
// and address. "Kirim ulang" on one order is `orders:write`, the capability that runs the order.
// Every answer is `{ ok, message }` — Next masks a thrown Error in production, and a seller must be
// able to read why a credential was refused. The caller shows the message; it never assumes success.

type Result = { ok: true; message: string } | { ok: false; message: string };

/**
 * One RLS-scoped statement per call, instead of one transaction around the whole action: saving a
 * Kelola credential makes a live test call first (up to 15 s), and a tenant transaction must not stay
 * open across a network round-trip.
 */
const perStatement = (storeId: string) =>
  ({ execute: (q: SQL) => withTenant(storeId, (db) => db.execute(q)) }) as unknown as Parameters<typeof kelolaSettingsView>[0];

export type PluginCardState = {
  plugins: Awaited<ReturnType<typeof listPlugins>>;
  kelola: Awaited<ReturnType<typeof kelolaSettingsView>> & {
    sync: Awaited<ReturnType<typeof kelolaSyncSummary>> | null;
  };
  autolaris: Awaited<ReturnType<typeof autolarisSettingsView>>;
};

export async function getPluginCard(): Promise<PluginCardState> {
  const { storeId } = await requireCapability("plugins:manage", { allowSuspended: true });
  return withTenant(storeId, async (db) => {
    const [plugins, kelola, autolaris] = await Promise.all([
      listPlugins(db, storeId),
      kelolaSettingsView(db, storeId),
      autolarisSettingsView(db, storeId),
    ]);
    const sync = kelola.installed ? await kelolaSyncSummary(db, storeId) : null;
    return { plugins, kelola: { ...kelola, sync }, autolaris };
  });
}

export async function setPluginActive(id: string, on: boolean): Promise<Result> {
  const { storeId } = await requireCapability("plugins:manage");
  const p = findPlugin(id);
  if (!p) return { ok: false, message: "Plugin tidak dikenal." };
  await withTenant(storeId, (db) => (on ? activatePlugin(db, storeId, id) : deactivatePlugin(db, storeId, id)));
  revalidatePath("/plugin", "layout");
  return {
    ok: true,
    message: on
      ? `${p.name} aktif.`
      : `${p.name} nonaktif — tidak ada data yang dikirim. Kredensial & riwayatnya tetap disimpan.`,
  };
}

export async function removePluginData(id: string): Promise<Result> {
  const { storeId } = await requireCapability("plugins:manage");
  const p = findPlugin(id);
  if (!p) return { ok: false, message: "Plugin tidak dikenal." };
  await withTenant(storeId, (db) => uninstallPlugin(db, storeId, id));
  revalidatePath("/plugin", "layout");
  return { ok: true, message: `Koneksi ${p.name} di toko ini dihapus.` };
}

export async function saveKelola(input: { url: string; secret: string }): Promise<Result> {
  const { storeId } = await requireCapability("plugins:manage");
  const r = await saveKelolaConnection(perStatement(storeId), storeId, input);
  revalidatePath("/plugin", "layout");
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.error };
}

export async function setKelolaLeads(on: boolean): Promise<Result> {
  const { storeId } = await requireCapability("plugins:manage");
  await withTenant(storeId, (db) => setKelolaPushLeads(db, storeId, on));
  revalidatePath("/plugin", "layout");
  return { ok: true, message: on ? "Keranjang ditinggal akan dikirim ke Kelola." : "Keranjang ditinggal tidak dikirim lagi." };
}

export async function saveAutolaris(input: { apiKey: string }): Promise<Result> {
  const { storeId } = await requireCapability("plugins:manage");
  const r = await saveAutolarisConnection(perStatement(storeId), storeId, input);
  revalidatePath("/plugin", "layout");
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.error };
}

export async function syncAutolaris(): Promise<Result> {
  const { storeId } = await requireCapability("plugins:manage");
  const r = await syncAutolarisChannels(perStatement(storeId), storeId);
  revalidatePath("/plugin", "layout");
  return r.ok ? { ok: true, message: r.message } : { ok: false, message: r.error };
}

export async function setAutolarisChannel(channelCode: string, on: boolean): Promise<Result> {
  const { storeId } = await requireCapability("plugins:manage");
  const r = await withTenant(storeId, (db) => setAutolarisChannelEnabled(db, storeId, channelCode, on));
  revalidatePath("/plugin", "layout");
  if (!r.ok) return { ok: false, message: r.error };
  return {
    ok: true,
    message: r.enabled
      ? `Channel ${channelCode.toUpperCase()} diaktifkan di checkout.`
      : `Channel ${channelCode.toUpperCase()} dimatikan dari checkout.`,
  };
}

export type KelolaOrderPanel = {
  active: boolean;
  state: Awaited<ReturnType<typeof kelolaOrderState>>;
};

/** Tenant boundary: the order's id, read by NUMBER under RLS (the detail route is keyed on the number). */
async function orderIdByNumber(storeId: string, number: string): Promise<string | null> {
  if (!number || number.length > 64) return null;
  return withTenant(storeId, async (db) => {
    const rows = (await db.execute(
      sql`select id from orders where number = ${number} and store_id = ${storeId} limit 1`,
    )) as unknown as { id: string }[];
    return rows[0]?.id ?? null;
  });
}

/** The order-detail panel. `active: false` = the plugin is off for this store → render nothing. */
export async function getKelolaOrderPanel(orderNumber: string): Promise<KelolaOrderPanel> {
  const { storeId } = await requireCapability("orders:write", { allowSuspended: true });
  const orderId = await orderIdByNumber(storeId, orderNumber);
  if (!orderId) return { active: false, state: null };
  return withTenant(storeId, async (db) => {
    const store = await loadKelolaStore(db, storeId);
    if (!store) return { active: false, state: null };
    return { active: true, state: await kelolaOrderState(db, storeId, orderId) };
  });
}

/** "Kirim ulang": the seller asked for this order — ignores the 7-day window, keeps the lease. */
export async function resendKelolaOrder(orderNumber: string): Promise<Result> {
  const { storeId } = await requireCapability("orders:write");
  const orderId = await orderIdByNumber(storeId, orderNumber);
  if (!orderId) return { ok: false, message: "Pesanan tidak ditemukan." };
  const store = await withTenant(storeId, (db) => loadKelolaStore(db, storeId));
  if (!store) return { ok: false, message: "Plugin Kelola nonaktif, belum terhubung, atau kredensialnya ditolak — periksa menu Plugin." };
  const out = await pushKelolaOrder(store, storeId, orderId, { force: true });
  revalidatePath(`/pesanan/${orderNumber}`);
  if (out === "synced") return { ok: true, message: "Pesanan terkirim ke Kelola." };
  if (out === "skipped") {
    return { ok: false, message: "Belum bisa dikirim: pesanan prabayar yang belum lunas, sudah batal/retur, sudah terkirim, atau sedang dikirim — coba lagi sebentar." };
  }
  const state = await withTenant(storeId, (db) => kelolaOrderState(db, storeId, orderId));
  return { ok: false, message: `Kelola belum menerima pesanan ini: ${state?.last_error ?? "coba lagi nanti"}` };
}

/**
 * SOM-4: On-demand `POST /api/h2h/advice` check for a pending AutoLaris order using THIS store's
 * own sealed API key (autolaris-payment-gateway `2d3a937` pattern). Settles ONLY on exact `00/PAID`
 * within the bill's `expires_at` window; late post-expiry `00/PAID` or unproven shapes are reported
 * honestly for manual seller verification.
 */
export async function checkAutolarisOrderPayment(
  orderNumber: string,
): Promise<{ ok: boolean; paid?: boolean; message: string }> {
  const { storeId } = await requireCapability("orders:write");
  const number = orderNumber.replace(/^#/, "").trim();
  const res = await checkAutolarisOrderAdvice(perStatement(storeId), storeId, number);
  if (!res.ok) return { ok: false, message: res.error };

  if (res.settled) {
    const settled = await settlePluginPaymentCallback(db, "autolaris", res.settled, {
      sourceLabel: "Advice (00/PAID)",
    });
    if (settled.settled && settled.paid) {
      await releasePurchase(storeId, settled.orderId).catch((err) =>
        console.error("[plugins/autolaris] releasePurchase failed for", settled.orderNumber, err),
      );
      try {
        after(() => runOrderCreated(storeId, settled.orderId));
      } catch (err) {
        console.error("[plugins/autolaris] order hook not scheduled for", settled.orderNumber, err);
      }
      revalidatePath("/");
      revalidatePath("/pesanan");
      revalidatePath(`/pesanan/${settled.orderNumber}`);
      return {
        ok: true,
        paid: true,
        message: "AutoLaris mengonfirmasi pembayaran lunas (00/PAID). Pesanan diperbarui ke Diproses.",
      };
    }
  }

  return {
    ok: res.verdict.outcome === "paid",
    paid: res.verdict.outcome === "paid",
    message: res.verdict.reason,
  };
}

/**
 * SOM-4 manual reconciliation fallback (`autolaris-payment-gateway` §6): when AutoLaris Advice is
 * past expiry or returns an unproven status, the seller verifies receipt in their own AutoLaris
 * dashboard and confirms manually. Zero platform ledger entries (seller-owned money).
 */
export async function confirmAutolarisPaymentManual(
  orderNumber: string,
): Promise<{ ok: boolean; message: string }> {
  const session = await requireCapability("orders:write");
  const number = orderNumber.replace(/^#/, "").trim();
  if (!number) return { ok: false, message: "Pesanan tidak ditemukan." };

  const target = await withTenant(session.storeId, async (tx) => {
    const [row] = (await tx.execute(sql`
      select o.id as order_id, o.number as order_number, o.status as order_status,
             p.reff_id, p.trx_id, p.status as pay_status, p.amount_idr, p.total
        from payments p
        join orders o on o.id = p.order_id and o.store_id = ${session.storeId}
       where p.store_id = ${session.storeId}
         and o.number = ${number}
         and p.provider = 'autolaris'
       order by p.created_at desc, p.id desc
       limit 1
    `)) as unknown as {
      order_id: string;
      order_number: string;
      order_status: string;
      reff_id: string | null;
      trx_id: string | null;
      pay_status: string;
      amount_idr: string | number;
      total: string | number | null;
    }[];
    return row ?? null;
  });

  if (!target || !target.reff_id) {
    return { ok: false, message: "Tagihan AutoLaris untuk pesanan ini tidak ditemukan." };
  }
  if (target.order_status === "batal" || target.order_status === "retur") {
    return { ok: false, message: "Pesanan sudah dibatalkan atau diretur." };
  }
  if (target.pay_status === "berhasil") {
    return { ok: false, message: "Pembayaran pesanan ini sudah ditandai lunas." };
  }

  const expectedAmount =
    Number(target.total ?? 0) > 0 ? Number(target.total) : Number(target.amount_idr);
  const settled = await settlePluginPaymentCallback(
    db,
    "autolaris",
    {
      kind: "settled",
      storeId: session.storeId,
      orderNumber: target.order_number,
      reffId: target.reff_id,
      outcome: "paid",
      externalId: target.trx_id,
      amountPaidIdr: expectedAmount,
    },
    { sourceLabel: `konfirmasi manual oleh ${session.email}` },
  );

  if (!settled.settled || !settled.paid) {
    return { ok: false, message: "Pembayaran pesanan ini sudah diproses sebelumnya." };
  }

  await releasePurchase(session.storeId, settled.orderId).catch((err) =>
    console.error("[plugins/autolaris] releasePurchase failed for", settled.orderNumber, err),
  );
  try {
    after(() => runOrderCreated(session.storeId, settled.orderId));
  } catch (err) {
    console.error("[plugins/autolaris] order hook not scheduled for", settled.orderNumber, err);
  }

  revalidatePath("/");
  revalidatePath("/pesanan");
  revalidatePath(`/pesanan/${settled.orderNumber}`);
  return { ok: true, message: "Pembayaran AutoLaris dikonfirmasi lunas. Pesanan dipindahkan ke Diproses." };
}
