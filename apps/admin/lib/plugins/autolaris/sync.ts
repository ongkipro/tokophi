/**
 * Per-seller AutoLaris payment gateway plugin — Postgres & H2H side (SOM-4, PAYMENT_PLUGIN_SPEC.md §5).
 *
 * Security invariants:
 *   1. NEVER reads `getProviderConfig()`, `autolarisConfigured()`, `AUTOLARIS_API_KEY`, or
 *      `AUTOLARIS_CALLBACK_SECRET`. Every API call uses THIS store's own AES-256-GCM sealed key
 *      (`store_plugins.secret_enc`, scope `autolaris:<store_id>:v<secret_v>`).
 *   2. NEVER writes `orders` or calls `applyOrderStatusChange` (ADR 0021 §2.7, pinned by
 *      `no-order-writes.test.ts`). `handleAutolarisCallback` only authenticates and validates,
 *      returning a pure `PluginCallbackOutcome` for the core callback route to settle.
 *   3. Every query on the owner pool (`paymentMethods`, `startPayment`, `retryPayment`,
 *      `handleCallback`, `onCron`) is scoped by an explicit `store_id`.
 *   4. Cross-store callback isolation: an opaque random `callback_handle` resolves strictly one
 *      store, the `?cb=` HMAC is verified under THAT store's own sealed `callback_secret` + storeId,
 *      and payment lookup filters strictly by `store_id = resolved_store AND provider = 'autolaris'`.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@tokophi/db";
import { sql, type SQL } from "drizzle-orm";
import { alAdvice, alCreateOrder, alListPayment } from "@tokophi/lib/autolaris";
import {
  PAY_CALLBACK_PARAM,
  payCallbackAmountMatches,
  payCallbackBodyShape,
  pluginPayCallbackUrl,
  verifyPayCallbackSecret,
  verifyPluginCallbackRef,
} from "@tokophi/lib/pay-callback";
import { decryptSecret, encryptSecret, encryptionAvailable } from "@/lib/crypto";
import { readPublicBody } from "@/lib/public-guard";
import {
  PluginPaymentRefusedError,
  type PaymentMethodOffer,
  type PluginCallbackOutcome,
  type PluginOrderPaymentInput,
  type PluginPaymentInstruction,
} from "../registry";
import {
  AUTOLARIS_PLUGIN_ID,
  autolarisPluginBase,
  classifyPluginAdvice,
  extractAutolarisCallbackFields,
  filterOnlineChannels,
  isValidStoreHandle,
  mapAutolarisPaymentMethod,
  maskAutolarisKey,
  normalizeAutolarisApiKey,
  parseAutolarisCallbackOutcome,
  readAvailableChannels,
  readEnabledChannels,
  reconcileEnabledChannels,
  redactAutolaris,
  sanitizePhoneDigits,
  type PluginAdviceVerdict,
  type StoredAutolarisChannel,
} from "./wire";

type Q = Pick<typeof db, "execute">;
type Fetch = typeof fetch;

/** The ONE definition of the sealed credential's scope — bound to store, plugin and version. */
export const autolarisScope = (storeId: string, v: number) => `${AUTOLARIS_PLUGIN_ID}:${storeId}:v${v}`;

const rows = async <T>(q: Q, query: SQL) => (await q.execute(query)) as unknown as T[];

/** Tests must inject `fetch` so unit/DB tests never fire live AutoLaris calls accidentally. */
function guardedFetch(fetcher: Fetch | undefined): Fetch {
  if (process.env.NODE_ENV === "test" && !fetcher) {
    throw new Error("AutoLaris plugin call refused: tests must inject fetch.");
  }
  return fetcher ?? fetch;
}

type PluginRow = {
  store_id: string;
  enabled: boolean;
  settings: Record<string, unknown> | null;
  secret_enc: string | null;
  secret_v: number;
  connected_at: Date | string | null;
  broken_at: Date | string | null;
};

type SealedAutolarisSecret = {
  apiKey: string;
  callbackSecret: string;
};

export type AutolarisStore = {
  storeId: string;
  apiKey: string;
  callbackSecret: string;
  callbackHandle: string;
  availableChannels: StoredAutolarisChannel[];
  enabledChannels: StoredAutolarisChannel[];
  connectedAt: Date;
};

async function pluginRow(q: Q, storeId: string): Promise<PluginRow | null> {
  const [r] = await rows<PluginRow>(
    q,
    sql`select store_id, enabled, settings, secret_enc, secret_v, connected_at, broken_at
          from store_plugins
         where store_id = ${storeId} and plugin = ${AUTOLARIS_PLUGIN_ID}`,
  );
  return r ?? null;
}

function openSecret(storeId: string, r: PluginRow): SealedAutolarisSecret | null {
  if (!r.secret_enc || !encryptionAvailable()) return null;
  const plain = decryptSecret(r.secret_enc, autolarisScope(storeId, r.secret_v));
  if (!plain) return null;
  try {
    const parsed = JSON.parse(plain) as { api_key?: unknown; callback_secret?: unknown };
    const apiKey = normalizeAutolarisApiKey(parsed.api_key);
    const callbackSecret =
      typeof parsed.callback_secret === "string" && parsed.callback_secret.length >= 32
        ? parsed.callback_secret
        : null;
    return apiKey && callbackSecret ? { apiKey, callbackSecret } : null;
  } catch {
    return null;
  }
}

function readHandle(settings: Record<string, unknown> | null | undefined): string | null {
  const h = typeof settings?.callback_handle === "string" ? settings.callback_handle.trim() : "";
  return isValidStoreHandle(h) ? h : null;
}

/** Active, connected, unbroken AutoLaris configuration for one store, or `null` = dormant. */
export async function loadAutolarisStore(q: Q, storeId: string): Promise<AutolarisStore | null> {
  const r = await pluginRow(q, storeId);
  if (!r || !r.enabled || r.broken_at || !r.connected_at) return null;
  const secret = openSecret(storeId, r);
  const handle = readHandle(r.settings);
  if (!secret || !handle) return null;
  return {
    storeId,
    apiKey: secret.apiKey,
    callbackSecret: secret.callbackSecret,
    callbackHandle: handle,
    availableChannels: readAvailableChannels(r.settings),
    enabledChannels: readEnabledChannels(r.settings),
    connectedAt: new Date(r.connected_at),
  };
}

/** Safe settings view for Toko Online → Plugin. Never exposes the API key or callback secret. */
export async function autolarisSettingsView(q: Q, storeId: string) {
  const r = await pluginRow(q, storeId);
  const secret = r ? openSecret(storeId, r) : null;
  const handle = readHandle(r?.settings);
  const availableChannels = readAvailableChannels(r?.settings);
  const enabledChannelCodes = readEnabledChannels(r?.settings).map((c) => c.code);
  const base = (process.env.PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return {
    installed: Boolean(r),
    enabled: Boolean(r?.enabled),
    configured: Boolean(secret && handle),
    keyLast4:
      typeof r?.settings?.key_last4 === "string" && r.settings.key_last4.trim()
        ? r.settings.key_last4.trim()
        : secret
          ? maskAutolarisKey(secret.apiKey)
          : null,
    keyRotatedAt:
      typeof r?.settings?.key_rotated_at === "string" ? new Date(r.settings.key_rotated_at) : null,
    connectedAt: r?.connected_at ? new Date(r.connected_at) : null,
    brokenAt: r?.broken_at ? new Date(r.broken_at) : null,
    channelsSyncedAt:
      typeof r?.settings?.channels_synced_at === "string"
        ? new Date(r.settings.channels_synced_at)
        : null,
    availableChannels,
    enabledChannelCodes,
    callbackUrlPreview: handle ? `${base}/api/public/pay/callback/${AUTOLARIS_PLUGIN_ID}/${handle}` : null,
    encryptionReady: encryptionAvailable(),
  };
}

export async function markAutolarisBroken(q: Q, storeId: string) {
  await q.execute(
    sql`update store_plugins
           set broken_at = now(), updated_at = now()
         where store_id = ${storeId} and plugin = ${AUTOLARIS_PLUGIN_ID} and broken_at is null`,
  );
}

/**
 * Verify & save a seller's independent AutoLaris API key via one read-only `GET /api/h2h/list_payment`.
 * Stores nothing if AutoLaris refuses the key or reports zero online payment channels.
 * Preserves the store's `callback_handle` and `callback_secret` across key rotations so live 24h
 * payment instructions created before rotation still settle cleanly.
 */
export async function saveAutolarisConnection(
  q: Q,
  storeId: string,
  input: { apiKey: unknown },
  fetcher?: Fetch,
): Promise<{ ok: true; message: string; channelCount: number } | { ok: false; error: string }> {
  if (!encryptionAvailable()) {
    return { ok: false, error: "Kunci enkripsi server belum diset — kredensial tidak bisa disimpan." };
  }
  const r = await pluginRow(q, storeId);
  if (!r?.enabled) return { ok: false, error: "Aktifkan plugin AutoLaris terlebih dahulu." };

  const apiKey = normalizeAutolarisApiKey(input.apiKey);
  if (!apiKey) {
    return {
      ok: false,
      error: "API key AutoLaris wajib diisi (minimal 8 karakter tanpa spasi).",
    };
  }

  const f = guardedFetch(fetcher);
  const cfg = { base: autolarisPluginBase(), key: apiKey, keySource: "db" as const };
  const list = await alListPayment(cfg, f);
  if (!list.ok) {
    return {
      ok: false,
      error: redactAutolaris(list.error ?? "API key ditolak oleh AutoLaris.", apiKey),
    };
  }

  const available = filterOnlineChannels(list.channels);
  if (available.length === 0) {
    return {
      ok: false,
      error:
        "Akun AutoLaris terhubung, tetapi tidak ada channel pembayaran online (QRIS / Virtual Account) yang aktif di akun ini.",
    };
  }

  const prevSecret = openSecret(storeId, r);
  const callbackSecret = prevSecret?.callbackSecret ?? randomBytes(32).toString("hex");
  const callbackHandle = readHandle(r.settings) ?? randomBytes(12).toString("hex");
  const prevEnabled = Array.isArray(r.settings?.enabled_channels)
    ? (r.settings.enabled_channels as unknown[]).filter((x): x is string => typeof x === "string")
    : undefined;
  const enabledChannels = reconcileEnabledChannels(available, prevEnabled);
  const nowIso = new Date().toISOString();

  const nextV = r.secret_v + 1;
  const blob = encryptSecret(
    JSON.stringify({ api_key: apiKey, callback_secret: callbackSecret }),
    autolarisScope(storeId, nextV),
  );
  const nextSettings = {
    callback_handle: callbackHandle,
    key_last4: maskAutolarisKey(apiKey),
    key_rotated_at: nowIso,
    available_channels: available,
    enabled_channels: enabledChannels,
    channels_synced_at: nowIso,
  };

  await q.execute(sql`
    update store_plugins
       set secret_enc = ${blob},
           secret_v = ${nextV},
           settings = settings || ${JSON.stringify(nextSettings)}::jsonb,
           connected_at = coalesce(connected_at, now()),
           broken_at = null,
           updated_at = now()
     where store_id = ${storeId} and plugin = ${AUTOLARIS_PLUGIN_ID}`);

  return {
    ok: true,
    message: `Terhubung ke AutoLaris — ${available.length} channel pembayaran siap dipakai.`,
    channelCount: available.length,
  };
}

/** Re-test the stored API key via `GET /api/h2h/list_payment` and refresh available channels. */
export async function syncAutolarisChannels(
  q: Q,
  storeId: string,
  fetcher?: Fetch,
): Promise<{ ok: true; message: string; channelCount: number } | { ok: false; error: string }> {
  const r = await pluginRow(q, storeId);
  if (!r?.enabled) return { ok: false, error: "Plugin AutoLaris sedang nonaktif." };
  const secret = openSecret(storeId, r);
  if (!secret) return { ok: false, error: "API key AutoLaris belum tersimpan." };

  const f = guardedFetch(fetcher);
  const cfg = { base: autolarisPluginBase(), key: secret.apiKey, keySource: "db" as const };
  const list = await alListPayment(cfg, f);
  if (!list.ok) {
    if (list.authRejected) await markAutolarisBroken(q, storeId);
    return {
      ok: false,
      error: redactAutolaris(list.error ?? "Gagal menghubungi AutoLaris.", secret.apiKey),
    };
  }

  const available = filterOnlineChannels(list.channels);
  const prevEnabled = Array.isArray(r.settings?.enabled_channels)
    ? (r.settings.enabled_channels as unknown[]).filter((x): x is string => typeof x === "string")
    : undefined;
  const enabledChannels = reconcileEnabledChannels(available, prevEnabled);
  const nowIso = new Date().toISOString();

  await q.execute(sql`
    update store_plugins
       set settings = settings || ${JSON.stringify({
         available_channels: available,
         enabled_channels: enabledChannels,
         channels_synced_at: nowIso,
       })}::jsonb,
           broken_at = null,
           updated_at = now()
     where store_id = ${storeId} and plugin = ${AUTOLARIS_PLUGIN_ID}`);

  return {
    ok: true,
    message: `Koneksi AutoLaris aktif — ${available.length} channel tersinkronisasi (${enabledChannels.length} aktif di checkout).`,
    channelCount: available.length,
  };
}

/** Toggle one synced AutoLaris payment channel ON or OFF for this store's checkout. */
export async function setAutolarisChannelEnabled(
  q: Q,
  storeId: string,
  channelCode: string,
  on: boolean,
): Promise<{ ok: true; enabled: boolean } | { ok: false; error: string }> {
  const code = channelCode.trim().toUpperCase();
  const r = await pluginRow(q, storeId);
  if (!r?.enabled) return { ok: false, error: "Plugin AutoLaris sedang nonaktif." };
  const available = readAvailableChannels(r.settings);
  if (!available.some((c) => c.code === code)) {
    return { ok: false, error: "Channel pembayaran tidak ditemukan di akun AutoLaris toko ini." };
  }
  const current = new Set(readEnabledChannels(r.settings).map((c) => c.code));
  if (on) current.add(code);
  else current.delete(code);
  const next = available.map((c) => c.code).filter((c) => current.has(c));

  await q.execute(sql`
    update store_plugins
       set settings = settings || ${JSON.stringify({ enabled_channels: next })}::jsonb,
           updated_at = now()
     where store_id = ${storeId} and plugin = ${AUTOLARIS_PLUGIN_ID}`);

  return { ok: true, enabled: on };
}

/**
 * Payment methods offered by AutoLaris for this store (SOM-3 `paymentMethods` hook).
 * Reads only the store's `store_plugins` row — zero external calls, zero platform fallback.
 * Fee is Rp0 on TokoΦ (AutoLaris nets its own account fee directly on the seller's settlement).
 */
export async function listAutolarisPaymentMethods(
  q: Q,
  storeId: string,
): Promise<PaymentMethodOffer[]> {
  const r = await pluginRow(q, storeId);
  if (!r || !r.enabled || r.broken_at || !r.connected_at) return [];
  if (!r.secret_enc || !readHandle(r.settings)) return [];
  const enabled = readEnabledChannels(r.settings);
  return enabled.map((c) => ({
    pluginId: AUTOLARIS_PLUGIN_ID,
    code: c.code,
    label: c.label,
    kind: c.kind,
    feeType: "flat",
    feeValue: 0,
    feeBase: "payable",
  }));
}

/**
 * Create a QRIS / VA / e-wallet bill through THIS store's own AutoLaris account (`alCreateOrder`,
 * `courir_id: 1`, `cod_value: "0"`). Used by both `startPayment` and `retryPayment`.
 */
export async function createAutolarisStorePayment(
  q: Q,
  storeId: string,
  order: PluginOrderPaymentInput,
  channelCode: string,
  opts?: { fetch?: Fetch; baseUrl?: string },
): Promise<PluginPaymentInstruction> {
  const store = await loadAutolarisStore(q, storeId);
  if (!store) {
    throw new PluginPaymentRefusedError("Plugin AutoLaris tidak aktif atau belum terhubung.");
  }
  const normalizedCode = channelCode.trim().toUpperCase();
  const channel = store.enabledChannels.find((c) => c.code === normalizedCode);
  if (!channel) {
    throw new PluginPaymentRefusedError("Channel pembayaran tidak aktif di plugin AutoLaris toko ini.");
  }

  const [storeMeta] = await rows<{ name: string | null; whatsapp: string | null }>(
    q,
    sql`select name, whatsapp from stores where id = ${storeId} limit 1`,
  );

  const callbackUrl = pluginPayCallbackUrl({
    pluginId: AUTOLARIS_PLUGIN_ID,
    storeHandle: store.callbackHandle,
    storeId,
    reffId: order.reffId,
    secret: store.callbackSecret,
    baseUrl: opts?.baseUrl,
  });

  const f = guardedFetch(opts?.fetch);
  const cfg = { base: autolarisPluginBase(), key: store.apiKey, keySource: "db" as const };
  const amount = order.totalIdr > 0 ? order.totalIdr : order.amountIdr;

  const res = await alCreateOrder(
    {
      reffId: order.reffId,
      channelCode: channel.code,
      amount,
      customerName: order.customer.name,
      customerPhone: sanitizePhoneDigits(order.customer.phone) ?? "081200000000",
      customerEmail: order.customer.email || "order@tokophi.id",
      callbackUrl,
      items: [{ name: `Pesanan ${order.orderNumber}`, qty: 1, unitPrice: amount }],
      shipper: {
        name: storeMeta?.name || "TokoPhi",
        phone: sanitizePhoneDigits(storeMeta?.whatsapp),
      },
    },
    cfg,
    f,
  );

  if (!res.ok) {
    const safeErr = redactAutolaris(res.error ?? "AutoLaris menolak permintaan tagihan.", store.apiKey);
    if (res.authRejected) {
      await markAutolarisBroken(q, storeId);
      throw new PluginPaymentRefusedError(safeErr);
    }
    if (res.transportError) {
      // Unknown transport error — throw non-refusal so core keeps payment `menunggu` (no double bill).
      // Live probe (autolaris-payment-gateway aad4664): AutoLaris does NOT deduplicate repeated reff_id!
      throw new Error(safeErr);
    }
    throw new PluginPaymentRefusedError(safeErr);
  }

  // Fail closed if AutoLaris returned rc="00" without a reconcilable transaction_id or instruction.
  const hasInstruction = Boolean(res.qr || res.virtualAccount || res.url || res.paymentCode);
  if (!res.trxId || !hasInstruction) {
    throw new PluginPaymentRefusedError("AutoLaris mengembalikan data pembayaran yang tidak lengkap.");
  }
  if (res.total != null && Math.round(res.total) !== amount) {
    console.warn(
      `[plugins/autolaris] submit total differs from billed amount store=${storeId} reff=${order.reffId} ours=${amount} theirs=${res.total}`,
    );
  }

  return {
    provider: AUTOLARIS_PLUGIN_ID,
    externalId: res.trxId,
    method: mapAutolarisPaymentMethod(channel.code),
    channelCode: channel.code,
    channelLabel: channel.label,
    channelKind: channel.kind,
    amountIdr: order.amountIdr,
    adminFeeIdr: 0,
    totalIdr: amount,
    virtualAccount: res.virtualAccount ?? null,
    qr: res.qr ?? null,
    paymentCode: res.paymentCode ?? null,
    url: res.url ?? null,
    expiresAt: res.expiresAt ?? null,
  };
}

/**
 * Authenticate, bind, and validate a per-store AutoLaris callback (SOM-4).
 *
 * Read-only on `store_plugins` / `payments` / `orders` — NEVER mutates any row (ADR 0021 §2.7).
 * The core callback route applies the returned `PluginCallbackOutcome` atomically.
 */
export async function handleAutolarisCallback(
  q: Q,
  req: Request,
  storeHandle: string,
): Promise<PluginCallbackOutcome> {
  if (!isValidStoreHandle(storeHandle)) {
    return { kind: "refused", status: 404, error: "not found" };
  }

  const pluginRows = await rows<PluginRow>(
    q,
    sql`select store_id, enabled, settings, secret_enc, secret_v, connected_at, broken_at
          from store_plugins
         where plugin = ${AUTOLARIS_PLUGIN_ID}
           and settings->>'callback_handle' = ${storeHandle}
         limit 2`,
  );
  if (pluginRows.length !== 1) {
    return { kind: "refused", status: 404, error: "not found" };
  }
  const row = pluginRows[0]!;
  const secret = openSecret(row.store_id, row);
  if (!secret) {
    return { kind: "refused", status: 401, error: "unauthorized" };
  }

  // Authenticate strictly with THIS store's sealed callback secret (never platform env secret,
  // never a reusable `?token=` query parameter, never unauthenticated).
  const url = new URL(req.url);
  const signedRef = verifyPluginCallbackRef(
    url.searchParams.get(PAY_CALLBACK_PARAM),
    AUTOLARIS_PLUGIN_ID,
    row.store_id,
    secret.callbackSecret,
  );
  let boundRef: string | null = null;
  if (signedRef) {
    boundRef = signedRef;
  } else if (verifyPayCallbackSecret(req.headers.get("x-callback-token"), secret.callbackSecret)) {
    boundRef = null;
  } else {
    return { kind: "refused", status: 401, error: "unauthorized" };
  }

  const raw = await readPublicBody(req, {});
  if (raw.res) {
    return { kind: "refused", status: 400, error: "invalid body" };
  }

  let parsedBody: unknown = {};
  try {
    parsedBody = JSON.parse(raw.text);
  } catch {
    return { kind: "refused", status: 400, error: "invalid json" };
  }

  const fields = extractAutolarisCallbackFields(parsedBody);
  const { trx, reff } = fields;

  if (!trx && !reff) {
    return { kind: "refused", status: 400, error: "missing transaction identifier" };
  }
  if (boundRef && reff && reff !== boundRef) {
    return { kind: "refused", status: 403, error: "callback signature does not match this payment" };
  }

  const outcome = parseAutolarisCallbackOutcome(fields.status);
  if (!outcome) {
    // Discovery log (shape only, zero PII/values — autolaris-payment-gateway §8).
    console.info(
      `[plugins/autolaris] callback-ignored store=${row.store_id} shape=${payCallbackBodyShape(parsedBody, 0)}`,
    );
    return { kind: "ignored", reason: "non-terminal status" };
  }

  // Tenant-scoped lookup: a callback on Store A's handle can ONLY see Store A's `autolaris` rows.
  const matchPredicate = trx ? sql`p.trx_id = ${trx}` : sql`p.reff_id = ${reff}`;
  const candidates = await rows<{
    id: string;
    order_number: string;
    reff_id: string | null;
    trx_id: string | null;
    amount_idr: string | number;
    total: string | number | null;
  }>(
    q,
    sql`select p.id, o.number as order_number, p.reff_id, p.trx_id, p.amount_idr, p.total
          from payments p
          join orders o on o.id = p.order_id and o.store_id = ${row.store_id}
         where p.store_id = ${row.store_id}
           and p.provider = ${AUTOLARIS_PLUGIN_ID}
           and ${matchPredicate}
         limit 2`,
  );

  if (candidates.length > 1) {
    return { kind: "refused", status: 400, error: "ambiguous payment match" };
  }
  if (candidates.length === 0) {
    // A signed URL from Store A replayed with Store B's trx_id lands here → 403/404, zero cross-store effect.
    return boundRef
      ? { kind: "refused", status: 403, error: "callback signature does not match this store's payment" }
      : { kind: "refused", status: 404, error: "payment not found" };
  }

  const candidate = candidates[0]!;
  if (!candidate.reff_id) {
    return { kind: "refused", status: 400, error: "payment reference missing" };
  }
  if (boundRef && candidate.reff_id !== boundRef) {
    return { kind: "refused", status: 403, error: "callback signature does not match this payment" };
  }

  const expectedAmount =
    Number(candidate.total ?? 0) > 0 ? Number(candidate.total) : Number(candidate.amount_idr);
  if (outcome === "paid" && !payCallbackAmountMatches(fields.amount, expectedAmount)) {
    console.error(
      `[plugins/autolaris] paid-amount-mismatch store=${row.store_id} shape=${payCallbackBodyShape(parsedBody, expectedAmount)}`,
    );
    return { kind: "ignored", reason: "amount mismatch" };
  }

  return {
    kind: "settled",
    storeId: row.store_id,
    orderNumber: candidate.order_number,
    reffId: candidate.reff_id,
    outcome,
    externalId: trx || candidate.trx_id,
    amountPaidIdr: expectedAmount,
  };
}

const ADVICE_BATCH = 15;
type SettledOutcome = Extract<PluginCallbackOutcome, { kind: "settled" }>;

export type AutolarisAdviceCheckResult =
  | {
      ok: true;
      rc: string;
      ket: string;
      verdict: PluginAdviceVerdict;
      settled?: SettledOutcome;
    }
  | { ok: false; error: string };

/**
 * On-demand `POST /api/h2h/advice` check for one pending AutoLaris order of THIS store.
 * Read-only on `orders`/`payments` (ADR 0021 §2.7) — returns a `settled` outcome ONLY on exact
 * `00/PAID` within the payment's `expires_at` window (autolaris-payment-gateway commit `2d3a937`).
 */
export async function checkAutolarisOrderAdvice(
  q: Q,
  storeId: string,
  orderNumber: string,
  opts?: { fetch?: Fetch; now?: Date },
): Promise<AutolarisAdviceCheckResult> {
  const store = await loadAutolarisStore(q, storeId);
  if (!store) {
    return { ok: false, error: "Plugin AutoLaris tidak aktif, belum terhubung, atau API key ditolak." };
  }
  const number = orderNumber.replace(/^#/, "").trim();
  const [p] = await rows<{
    id: string;
    order_number: string;
    reff_id: string | null;
    trx_id: string | null;
    status: string;
    amount_idr: string | number;
    total: string | number | null;
    expires_at: Date | string | null;
  }>(
    q,
    sql`select p.id, o.number as order_number, p.reff_id, p.trx_id, p.status, p.amount_idr, p.total, p.expires_at
          from payments p
          join orders o on o.id = p.order_id and o.store_id = ${storeId}
         where p.store_id = ${storeId}
           and o.number = ${number}
           and p.provider = ${AUTOLARIS_PLUGIN_ID}
           and p.trx_id is not null
         order by p.created_at desc, p.id desc
         limit 1`,
  );
  if (!p || !p.trx_id || !p.reff_id) {
    return { ok: false, error: "Tagihan AutoLaris dengan ID transaksi tidak ditemukan untuk pesanan ini." };
  }
  if (p.status === "berhasil") {
    return {
      ok: true,
      rc: "00",
      ket: "PAID",
      verdict: { outcome: "paid", reason: "Pembayaran pesanan ini sudah tercatat lunas." },
    };
  }

  const f = guardedFetch(opts?.fetch);
  const cfg = { base: autolarisPluginBase(), key: store.apiKey, keySource: "db" as const };
  const a = await alAdvice(p.trx_id, cfg, f);
  if (!a.ok) {
    if (a.authRejected) await markAutolarisBroken(q, storeId);
    return { ok: false, error: redactAutolaris(a.error ?? "Gagal memeriksa status ke AutoLaris.", store.apiKey) };
  }

  const now = opts?.now ?? new Date();
  const withinExpiry = Boolean(p.expires_at && new Date(p.expires_at).getTime() >= now.getTime());
  const verdict = classifyPluginAdvice(a.rc, a.ket, { withinExpiry });
  const expectedAmount = Number(p.total ?? 0) > 0 ? Number(p.total) : Number(p.amount_idr);

  return {
    ok: true,
    rc: a.rc,
    ket: a.ket,
    verdict,
    ...(verdict.outcome === "paid"
      ? {
          settled: {
            kind: "settled",
            storeId,
            orderNumber: p.order_number,
            reffId: p.reff_id,
            outcome: "paid",
            externalId: p.trx_id,
            amountPaidIdr: expectedAmount,
          } satisfies SettledOutcome,
        }
      : {}),
  };
}

/**
 * Bounded `POST /api/h2h/advice` sweep for one store's pending AutoLaris payments using THAT store's
 * own key (autolaris-payment-gateway `2d3a937` pattern).
 *
 * Read-only on `orders`/`payments` (ADR 0021 §2.7) — returns verified `00/PAID` (within expiry)
 * outcomes for the core cron handler to settle via `settlePluginPaymentCallback`.
 * Marks `broken_at` if AutoLaris rejects the store's API key.
 */
export async function sweepAutolarisStoreAdvice(
  q: Q,
  storeId: string,
  opts?: { fetch?: Fetch; now?: Date },
): Promise<{ asked: number; outcomes: SettledOutcome[] }> {
  const store = await loadAutolarisStore(q, storeId);
  if (!store) return { asked: 0, outcomes: [] };

  const pending = await rows<{
    id: string;
    order_number: string;
    reff_id: string | null;
    trx_id: string;
    amount_idr: string | number;
    total: string | number | null;
    expires_at: Date | string | null;
  }>(
    q,
    sql`select p.id, o.number as order_number, p.reff_id, p.trx_id, p.amount_idr, p.total, p.expires_at
          from payments p
          join orders o on o.id = p.order_id and o.store_id = ${storeId}
         where p.store_id = ${storeId}
           and p.provider = ${AUTOLARIS_PLUGIN_ID}
           and p.status = 'menunggu'
           and p.trx_id is not null
           and o.status not in ('batal', 'retur')
         order by p.created_at asc, p.id asc
         limit ${ADVICE_BATCH}`,
  );
  if (pending.length === 0) return { asked: 0, outcomes: [] };

  const f = guardedFetch(opts?.fetch);
  const cfg = { base: autolarisPluginBase(), key: store.apiKey, keySource: "db" as const };
  const now = opts?.now ?? new Date();
  let asked = 0;
  const outcomes: SettledOutcome[] = [];

  for (const p of pending) {
    const a = await alAdvice(p.trx_id, cfg, f);
    if (!a.ok) {
      if (a.authRejected) {
        await markAutolarisBroken(q, storeId);
        break;
      }
      continue;
    }
    asked += 1;
    const withinExpiry = Boolean(p.expires_at && new Date(p.expires_at).getTime() >= now.getTime());
    const verdict = classifyPluginAdvice(a.rc, a.ket, { withinExpiry });
    if (verdict.outcome === "paid" && p.reff_id) {
      const expectedAmount = Number(p.total ?? 0) > 0 ? Number(p.total) : Number(p.amount_idr);
      outcomes.push({
        kind: "settled",
        storeId,
        orderNumber: p.order_number,
        reffId: p.reff_id,
        outcome: "paid",
        externalId: p.trx_id,
        amountPaidIdr: expectedAmount,
      });
    } else if (verdict.outcome === "needs_manual") {
      console.warn(
        `[plugins/autolaris] advice 00/PAID after expiry store=${storeId} order=${p.order_number} trx=${p.trx_id} — held for manual seller confirmation`,
      );
    }
  }
  return { asked, outcomes };
}
