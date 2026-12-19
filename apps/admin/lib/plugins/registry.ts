/**
 * First-party plugins (ADR 0021 — the AdsBookCMS ADR-028 contract, ported to one multi-tenant Postgres).
 *
 * A plugin is product code under `lib/plugins/<id>/`, compiled in and written by us — never uploaded,
 * never customer code (PRD: still no marketplace). A store "installs" one by activating it at
 * Toko Online → Plugin (`/plugin`), which writes its `store_plugins` row. Until then the core never calls it for
 * that store: no hook, no rows, no menu entry (dormant = zero effect, AdsBookCMS ADR-027 §2).
 *
 * The core calls plugins through TWO hooks only, each failure isolated and logged, never thrown back:
 *   - `runOrderCreated(storeId, orderId)` — the public order route schedules it with `after()` AFTER
 *     its transaction has committed. It must never fail or delay an order.
 *   - `runPluginCron(now)` — `api/cron/plugins`, every store with an enabled, unbroken plugin row.
 *
 * Differences from AdsBookCMS, forced by Postgres multi-tenancy: a plugin's tables ship in a Drizzle
 * migration (shared, RLS'd) instead of being created on activation, so there is no `schema` in the
 * manifest, and uninstall deletes THIS store's rows instead of dropping tables.
 *
 * ⚠️ OWNER POOL for the hooks (no session in a public route or a cron): every query is scoped by an
 * explicit `store_id`. The settings actions go through `withTenant` like every other Seller write.
 */
import "server-only";
import { db } from "@tokophi/db";
import { sql } from "drizzle-orm";
import { kelolaPlugin } from "./kelola";
import { autolarisPlugin } from "./autolaris";

type Q = Pick<typeof db, "execute">;

export type PluginContext = { storeId: string };

/** Payment method a payment plugin may offer at checkout for an activating store (SOM-3). */
export type PaymentMethodOffer = {
  pluginId: string;
  code: string;
  label: string;
  kind: "qris" | "va" | "ewallet" | "retail";
  feeType?: "flat" | "pct";
  feeValue?: number;
  feeBase?: "payable" | "omset";
};

/** Committed order details passed into a payment plugin's `startPayment` / `retryPayment` hook. */
export type PluginOrderPaymentInput = {
  orderId: string;
  orderNumber: string;
  reffId: string;
  amountIdr: number;
  adminFeeIdr: number;
  totalIdr: number;
  customer: { name: string; phone: string; email?: string | null };
  expiresAt?: Date | null;
};

/** Payment instruction returned by a payment plugin for storage on `payments` and display on `/checkout/sukses`. */
export type PluginPaymentInstruction = {
  provider: string;
  externalId?: string | null;
  method: "qris" | "va" | "ovo" | "gopay" | "dana";
  channelCode: string;
  channelLabel: string;
  channelKind: "qris" | "va" | "ewallet" | "retail";
  amountIdr: number;
  adminFeeIdr: number;
  totalIdr: number;
  virtualAccount?: string | null;
  qr?: string | null;
  qrImage?: string | null;
  paymentCode?: string | null;
  url?: string | null;
  expiresAt?: string | null;
};

/**
 * Outcome returned by a payment plugin's `handleCallback` hook.
 * ADR 0021 §2.7 stands: plugins NEVER write `orders` or call `applyOrderStatusChange` — the core
 * callback route applies the returned outcome inside its own transaction.
 */
export type PluginCallbackOutcome =
  | { kind: "ignored"; reason: string }
  | { kind: "refused"; status: 400 | 401 | 403 | 404; error: string }
  | {
      kind: "settled";
      storeId: string;
      orderNumber: string;
      reffId: string;
      outcome: "paid" | "failed" | "expired";
      externalId?: string | null;
      amountPaidIdr?: number | null;
    };

export type Plugin = {
  id: string;
  name: string;
  description: string;
  /** Short name for the sidebar row under "Plugin" (shown only while the plugin is active). */
  navLabel: string;
  /** Seller page that connects and configures the plugin: `/plugin/<id>`. */
  settingsHref: string;
  /** Statements run by "Hapus koneksi" (uninstall): delete THIS store's plugin rows. */
  uninstall: (q: Q, storeId: string) => Promise<void>;
  /**
   * Switched back ON after being OFF since `offSince`, inside the same transaction as the switch.
   * Marks whatever arrived while it was off as skipped, so the hooks never back-fill it.
   */
  onResume?(q: Q, storeId: string, offSince: Date): Promise<void>;
  /** After the order transaction committed. Runs outside the shopper's response. */
  onOrderCreated?(ctx: PluginContext, orderId: string): Promise<unknown>;
  /** Inside the plugin cron. Returns a count for the cron summary. */
  onCron?(ctx: PluginContext, now: Date): Promise<number>;
  /** SOM-3 (ADR 0021 amendment): checkout payment methods offered for this active, unbroken store. */
  paymentMethods?(ctx: PluginContext): Promise<PaymentMethodOffer[]>;
  /** SOM-3: start payment strictly AFTER the order transaction commits; failures fail only this method. */
  startPayment?(
    ctx: PluginContext,
    order: PluginOrderPaymentInput,
    channelCode: string,
  ): Promise<PluginPaymentInstruction>;
  /** SOM-3: retry an expired/failed payment for an existing order (Bayar ulang). */
  retryPayment?(
    ctx: PluginContext,
    order: PluginOrderPaymentInput,
    channelCode: string,
  ): Promise<PluginPaymentInstruction>;
  /** SOM-3: authenticate and parse a per-store webhook; returns outcome for core to settle. */
  handleCallback?(req: Request, storeHandle: string): Promise<PluginCallbackOutcome>;
  /**
   * SOM-4: scheduled payment-status reconciliation (e.g. AutoLaris `/api/h2h/advice`).
   * Read-only on `orders`/`payments` (ADR 0021 §2.7) — returns verified settled outcomes for the
   * core cron route to apply atomically.
   */
  reconcilePendingPayments?(
    ctx: PluginContext,
    now: Date,
  ): Promise<{ asked: number; outcomes: Extract<PluginCallbackOutcome, { kind: "settled" }>[] }>;
};

export const PLUGINS: readonly Plugin[] = [kelolaPlugin, autolarisPlugin];

export function findPlugin(id: string) {
  return PLUGINS.find((p) => p.id === id) ?? null;
}

type Row = { plugin: string; enabled: boolean; activated_at: Date | null; disabled_at: Date | null };

/** What `/plugin` lists: every compiled-in plugin and this store's state. */
export async function listPlugins(q: Q, storeId: string) {
  const rows = (await q.execute(sql`
    select plugin, enabled, activated_at, disabled_at from store_plugins where store_id = ${storeId}`)) as unknown as Row[];
  const byId = new Map(rows.map((r) => [r.plugin, r]));
  return PLUGINS.map((p) => {
    const r = byId.get(p.id);
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      navLabel: p.navLabel,
      settingsHref: p.settingsHref,
      installed: Boolean(r),
      enabled: Boolean(r?.enabled),
      activatedAt: r?.activated_at ?? null,
      disabledAt: r?.disabled_at ?? null,
    };
  });
}

/*
 * AKTIF / NONAKTIF — the semantics (owner 2026-11-13: "plugins (aktif, non aktif)"):
 *
 *   Aktifkan (first time)  → row written, `enabled`. The plugin still does nothing until it is CONNECTED
 *                            (Kelola: `connected_at`); nothing placed before the connection is ever sent.
 *   Nonaktifkan            → `enabled = false`, `disabled_at = now()`. Both hooks stop at once: the order
 *                            hook and the cron read `enabled` before anything else. The sealed credential,
 *                            the settings and the push history STAY, so switching back on needs no re-typing.
 *   Aktifkan (again)       → `enabled`, `disabled_at = null`, and the plugin's `onResume` marks every order
 *                            / lead that arrived while it was off as SKIPPED. They are NOT back-filled: the
 *                            seller said "off" for them, and PII sent anyway is the one thing that cannot be
 *                            taken back. Work that was pending from BEFORE the switch-off (a retry, a prepaid
 *                            order paid later) resumes normally. A skipped order can still be sent one at a
 *                            time with "Kirim ulang". Nothing here can double-send: every POST still goes
 *                            through the plugin's claim statement.
 *   Hapus koneksi          → uninstall: this store's plugin rows and its `store_plugins` row (credential
 *                            included) are deleted. A later activation starts from nothing.
 *
 * All three run inside the caller's tenant transaction (`withTenant`), so the switch and the skip-marking
 * commit together.
 */
export async function activatePlugin(q: Q, storeId: string, id: string) {
  const p = findPlugin(id);
  if (!p) return false;
  // Lock the row (if any) so a concurrent toggle cannot read the same `disabled_at` twice.
  const [prev] = (await q.execute(sql`
    select enabled, disabled_at from store_plugins
     where store_id = ${storeId} and plugin = ${id} for update`)) as unknown as { enabled: boolean; disabled_at: Date | string | null }[];
  await q.execute(sql`
    insert into store_plugins (store_id, plugin, enabled, activated_at) values (${storeId}, ${id}, true, now())
    on conflict (store_id, plugin) do update
      set enabled = true, disabled_at = null,
          activated_at = coalesce(store_plugins.activated_at, now()), updated_at = now()`);
  if (prev && !prev.enabled && prev.disabled_at && p.onResume) {
    await p.onResume(q, storeId, new Date(prev.disabled_at));
  }
  return true;
}

/** Hooks stop now; settings, credential and history stay for a re-activation. */
export async function deactivatePlugin(q: Q, storeId: string, id: string) {
  if (!findPlugin(id)) return false;
  await q.execute(sql`
    update store_plugins
       set enabled = false, disabled_at = case when enabled then now() else disabled_at end, updated_at = now()
     where store_id = ${storeId} and plugin = ${id}`);
  return true;
}

/** "Hapus koneksi": this store's plugin rows and its credential, gone. Not reversible. */
export async function uninstallPlugin(q: Q, storeId: string, id: string) {
  const p = findPlugin(id);
  if (!p) return false;
  await p.uninstall(q, storeId);
  await q.execute(sql`delete from store_plugins where store_id = ${storeId} and plugin = ${id}`);
  return true;
}

async function enabledFor(storeId: string, plugins: readonly Plugin[] = PLUGINS) {
  const rows = (await db.execute(sql`
    select plugin from store_plugins where store_id = ${storeId} and enabled and broken_at is null`)) as unknown as { plugin: string }[];
  const lookup = (id: string) => plugins.find((p) => p.id === id) ?? null;
  return rows.map((r) => lookup(r.plugin)).filter((p): p is Plugin => Boolean(p));
}

/**
 * Checkout leg. Call it ONLY from `after()`, and only once the order transaction has returned.
 * Never throws. With no active plugin the cost is one indexed read of `store_plugins`.
 */
export async function runOrderCreated(storeId: string, orderId: string) {
  try {
    for (const p of await enabledFor(storeId)) {
      if (!p.onOrderCreated) continue;
      await p.onOrderCreated({ storeId }, orderId).catch((e) =>
        console.error("[plugins] order hook failed", { plugin: p.id, storeId, orderId, error: e instanceof Error ? e.message : String(e) }),
      );
    }
  } catch (e) {
    console.error("[plugins] order hook failed", { storeId, orderId, error: e instanceof Error ? e.message : String(e) });
  }
}

/**
 * SOM-3 (ADR 0021 amendment): list checkout payment methods offered by active, unbroken plugins
 * for `storeId`. Dormant stores (`store_plugins` absent, `enabled=false`, or `broken_at IS NOT NULL`)
 * return `[]`. One throwing plugin is logged and isolated so other methods still appear.
 */
export async function listPluginPaymentMethods(
  storeId: string,
  opts?: { plugins?: readonly Plugin[] },
): Promise<PaymentMethodOffer[]> {
  try {
    const active = await enabledFor(storeId, opts?.plugins);
    const out: PaymentMethodOffer[] = [];
    for (const p of active) {
      if (!p.paymentMethods) continue;
      try {
        const offered = await p.paymentMethods({ storeId });
        if (Array.isArray(offered)) {
          for (const item of offered) out.push({ ...item, pluginId: p.id });
        }
      } catch (e) {
        console.error("[plugins] paymentMethods failed", {
          plugin: p.id,
          storeId,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    return out;
  } catch (e) {
    console.error("[plugins] paymentMethods query failed", {
      storeId,
      error: e instanceof Error ? e.message : String(e),
    });
    return [];
  }
}

/**
 * Thrown by a payment plugin's `startPayment` or `retryPayment` when the payment provider
 * explicitly refused to create a bill (so nothing remote exists and the attempt may be marked
 * `gagal` and retried). Unexpected throws (e.g. network timeouts) have an unknown outcome.
 */
export class PluginPaymentRefusedError extends Error {
  readonly sellerReason: string;
  constructor(sellerReason: string) {
    super(sellerReason);
    this.name = "PluginPaymentRefusedError";
    this.sellerReason = sellerReason;
  }
}

export type StartPluginPaymentResult =
  | { handled: false }
  | { handled: true; ok: true; pluginId: string; instruction: PluginPaymentInstruction }
  | {
      handled: true;
      ok: false;
      pluginId: string;
      outcome: "refused" | "unknown";
      error: string;
      sellerReason?: string;
    };

/**
 * SOM-3: start payment through the active, unbroken plugin that owns `channelCode`.
 * Must be called strictly AFTER `db.transaction(...)` commits (pinned by `payment-hook-position.test.ts`).
 * Never throws: a plugin error fails only this payment method, keeping the committed order intact.
 */
export async function runPluginStartPayment(
  storeId: string,
  channelCode: string,
  order: PluginOrderPaymentInput,
  opts?: { plugins?: readonly Plugin[] },
): Promise<StartPluginPaymentResult> {
  const plugins = opts?.plugins ?? PLUGINS;
  const offers = await listPluginPaymentMethods(storeId, { plugins });
  const match = offers.find((o) => o.code === channelCode);
  if (!match) return { handled: false };
  const plugin = plugins.find((p) => p.id === match.pluginId);
  if (!plugin?.startPayment) return { handled: false };
  try {
    const instruction = await plugin.startPayment({ storeId }, order, channelCode);
    return { handled: true, ok: true, pluginId: plugin.id, instruction };
  } catch (e) {
    const refused = e instanceof PluginPaymentRefusedError;
    console.error("[plugins] startPayment failed", {
      plugin: plugin.id,
      storeId,
      orderNumber: order.orderNumber,
      channelCode,
      outcome: refused ? "refused" : "unknown",
      error: e instanceof Error ? e.message : String(e),
    });
    return {
      handled: true,
      ok: false,
      pluginId: plugin.id,
      outcome: refused ? "refused" : "unknown",
      error: "Metode ini sedang tidak tersedia.",
      sellerReason: refused ? e.sellerReason : undefined,
    };
  }
}

export type RetryPluginPaymentResult =
  | { ok: true; instruction: PluginPaymentInstruction }
  | { ok: false; outcome: "refused" | "unknown"; error: string; sellerReason?: string };

/**
 * SOM-3: retry an expired/failed plugin payment (Bayar ulang) for an active, unbroken store plugin.
 * Never throws; returns a shopper-safe refusal when dormant, broken, or errored.
 */
export async function runPluginRetryPayment(
  storeId: string,
  pluginId: string,
  channelCode: string,
  order: PluginOrderPaymentInput,
  opts?: { plugins?: readonly Plugin[] },
): Promise<RetryPluginPaymentResult> {
  const active = await enabledFor(storeId, opts?.plugins);
  const plugin = active.find((p) => p.id === pluginId);
  if (!plugin?.retryPayment) {
    return { ok: false, outcome: "refused", error: "Metode ini sedang tidak tersedia." };
  }
  try {
    const instruction = await plugin.retryPayment({ storeId }, order, channelCode);
    return { ok: true, instruction };
  } catch (e) {
    const refused = e instanceof PluginPaymentRefusedError;
    console.error("[plugins] retryPayment failed", {
      plugin: plugin.id,
      storeId,
      orderNumber: order.orderNumber,
      channelCode,
      outcome: refused ? "refused" : "unknown",
      error: e instanceof Error ? e.message : String(e),
    });
    return {
      ok: false,
      outcome: refused ? "refused" : "unknown",
      error: "Metode ini sedang tidak tersedia.",
      sellerReason: refused ? e.sellerReason : undefined,
    };
  }
}

/**
 * SOM-3: dispatch a per-store payment webhook to the named plugin's `handleCallback`.
 * Returns a pure `PluginCallbackOutcome` — the core callback route performs the DB settlement.
 */
export async function runPluginCallback(
  pluginId: string,
  req: Request,
  storeHandle: string,
  opts?: { plugins?: readonly Plugin[] },
): Promise<PluginCallbackOutcome> {
  const plugins = opts?.plugins ?? PLUGINS;
  const plugin = plugins.find((p) => p.id === pluginId);
  if (!plugin?.handleCallback) {
    return { kind: "refused", status: 404, error: "Plugin pembayaran tidak ditemukan." };
  }
  try {
    return await plugin.handleCallback(req, storeHandle);
  } catch (e) {
    console.error("[plugins] handleCallback failed", {
      plugin: plugin.id,
      error: e instanceof Error ? e.message : String(e),
    });
    return { kind: "refused", status: 400, error: "Callback tidak dapat diproses." };
  }
}

/** Cron leg: every store's enabled, unbroken plugins; one failure never stops the rest. */
export async function runPluginCron(now: Date) {
  const rows = (await db.execute(sql`
    select store_id, plugin from store_plugins where enabled and broken_at is null order by store_id, plugin`)) as unknown as {
    store_id: string;
    plugin: string;
  }[];
  const counts: Record<string, number> = {};
  const failures: string[] = [];
  for (const r of rows) {
    const p = findPlugin(r.plugin);
    if (!p?.onCron) continue;
    try {
      counts[p.id] = (counts[p.id] ?? 0) + (await p.onCron({ storeId: r.store_id }, now));
    } catch (e) {
      failures.push(`${p.id}:${r.store_id}`);
      console.error("[plugins] cron failed", { plugin: p.id, storeId: r.store_id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { stores: new Set(rows.map((r) => r.store_id)).size, counts, failures };
}

/**
 * SOM-4: run scheduled payment reconciliation across every store's enabled, unbroken payment plugins.
 * Returns verified settled outcomes so the core cron route (`api/cron/plugins`) settles them via
 * `settlePluginPaymentCallback` without any plugin ever writing `orders`.
 */
export async function runPluginPaymentReconcile(now: Date) {
  const rows = (await db.execute(sql`
    select store_id, plugin from store_plugins where enabled and broken_at is null order by store_id, plugin`)) as unknown as {
    store_id: string;
    plugin: string;
  }[];
  const asked: Record<string, number> = {};
  const outcomes: { pluginId: string; outcome: Extract<PluginCallbackOutcome, { kind: "settled" }> }[] = [];
  const failures: string[] = [];
  for (const r of rows) {
    const p = findPlugin(r.plugin);
    if (!p?.reconcilePendingPayments) continue;
    try {
      const res = await p.reconcilePendingPayments({ storeId: r.store_id }, now);
      asked[p.id] = (asked[p.id] ?? 0) + res.asked;
      for (const o of res.outcomes) outcomes.push({ pluginId: p.id, outcome: o });
    } catch (e) {
      failures.push(`${p.id}:${r.store_id}`);
      console.error("[plugins] payment reconcile failed", {
        plugin: p.id,
        storeId: r.store_id,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return { asked, outcomes, failures };
}
