/**
 * Pure wire helpers for the AutoLaris per-seller payment gateway plugin (SOM-4, ADR 0021 + ADR 0023).
 *
 * No DB, no `server-only`, no `getProviderConfig` — every rule here is directly table-testable.
 * AutoLaris is a PAYMENT GATEWAY ONLY (QRIS / VA / e-wallet / retail); `COD` is explicitly excluded
 * because shipping and COD are exclusively handled by Mengantar (SOM-8 / SOM-9).
 */
import { AUTOLARIS_KNOWN_CHANNELS, type AlChannelConfig } from "@tokophi/lib/autolaris";

export const AUTOLARIS_PLUGIN_ID = "autolaris" as const;
export const AUTOLARIS_PLUGIN_DEFAULT_BASE = "https://api-h2h.autolaris.com";

export type AutolarisChannelKind = "qris" | "va" | "ewallet" | "retail";

export type StoredAutolarisChannel = {
  code: string;
  label: string;
  kind: AutolarisChannelKind;
  providerName: string;
  feeType: "flat" | "pct" | "unknown";
  feeValue: number | null;
  rawAdmin: string;
  rawTipeAdmin: string;
};

export type AutolarisPluginSettings = {
  callback_handle?: string;
  key_last4?: string;
  key_rotated_at?: string;
  available_channels?: StoredAutolarisChannel[];
  enabled_channels?: string[];
  channels_synced_at?: string;
};

const KNOWN_BY_CODE = new Map(AUTOLARIS_KNOWN_CHANNELS.map((c) => [c.code, c]));
const VALID_KINDS = new Set<string>(["qris", "va", "ewallet", "retail"]);

/** HTTPS base URL for AutoLaris H2H calls (defaults to production H2H host). */
export function autolarisPluginBase(rawEnv = process.env.AUTOLARIS_BASE): string {
  const v = (rawEnv ?? "").trim().replace(/\/+$/, "");
  if (!v) return AUTOLARIS_PLUGIN_DEFAULT_BASE;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password) return AUTOLARIS_PLUGIN_DEFAULT_BASE;
    return `${u.origin}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return AUTOLARIS_PLUGIN_DEFAULT_BASE;
  }
}

/** Validate a seller-typed AutoLaris Bearer API key (single non-whitespace token, 8–512 chars). */
export function normalizeAutolarisApiKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length < 8 || trimmed.length > 512) return null;
  if (/[\s\r\n\0]/.test(trimmed)) return null;
  return trimmed;
}

export function maskAutolarisKey(key: string): string {
  const clean = key.trim();
  return clean.length >= 4 ? clean.slice(-4) : "****";
}

/** Strip a seller's API key from any diagnostic or provider error string before logging or storing. */
export function redactAutolaris(message: string, apiKey?: string | null): string {
  if (!apiKey || apiKey.length < 6) return message;
  return message.split(apiKey).join("[REDACTED]");
}

/** Map an AutoLaris channel code to our Postgres `payment_method` enum (`qris|ovo|gopay|dana|va`). */
export function mapAutolarisPaymentMethod(channelCode: string): "qris" | "va" | "ovo" | "gopay" | "dana" {
  const code = channelCode.trim().toUpperCase();
  if (code === "QRIS") return "qris";
  if (code === "OVO") return "ovo";
  if (code === "GOPAY") return "gopay";
  if (code === "DANA") return "dana";
  return "va";
}

function inferChannelKind(code: string): AutolarisChannelKind {
  const known = KNOWN_BY_CODE.get(code);
  if (known) return known.kind;
  if (/^QRIS/i.test(code)) return "qris";
  if (/^VA/i.test(code)) return "va";
  if (/(DANA|OVO|GOPAY|SHOPEE|LINKAJA|EWALLET)/i.test(code)) return "ewallet";
  if (/(ALFA|INDO|RETAIL)/i.test(code)) return "retail";
  return "va";
}

/**
 * Filter `GET /api/h2h/list_payment` rows to online payment gateway channels only.
 * Explicitly excludes `COD` (handled solely by Mengantar) and never hides a real non-COD channel
 * returned by the seller's account just because it is absent from our display label table.
 */
export function filterOnlineChannels(channels: readonly AlChannelConfig[]): StoredAutolarisChannel[] {
  const seen = new Set<string>();
  const out: StoredAutolarisChannel[] = [];
  for (const c of channels) {
    const code = c.code.trim().toUpperCase();
    if (!code || code === "COD" || seen.has(code)) continue;
    seen.add(code);
    const known = KNOWN_BY_CODE.get(code);
    out.push({
      code,
      label: known?.label ?? (c.providerName.trim() || code),
      kind: inferChannelKind(code),
      providerName: c.providerName.trim() || code,
      feeType: c.feeType,
      feeValue: c.feeValue,
      rawAdmin: c.rawAdmin,
      rawTipeAdmin: c.rawTipeAdmin,
    });
  }
  return out;
}

/**
 * First connection (`prevEnabled === undefined`): enable every active online channel on the account.
 * Later syncs / key rotations: preserve the seller's explicit switches, dropping only channels the
 * account no longer offers.
 */
export function reconcileEnabledChannels(
  available: readonly StoredAutolarisChannel[],
  prevEnabled: readonly string[] | undefined,
): string[] {
  const availCodes = new Set(available.map((c) => c.code));
  if (prevEnabled === undefined) return available.map((c) => c.code);
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const raw of prevEnabled) {
    const code = raw.trim().toUpperCase();
    if (!code || seen.has(code) || !availCodes.has(code)) continue;
    seen.add(code);
    kept.push(code);
  }
  return kept;
}

/** Defensive JSONB reader for `store_plugins.settings.available_channels`. */
export function readAvailableChannels(
  settings: Record<string, unknown> | null | undefined,
): StoredAutolarisChannel[] {
  const raw = settings?.available_channels;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: StoredAutolarisChannel[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const code = typeof r.code === "string" ? r.code.trim().toUpperCase() : "";
    if (!code || code === "COD" || seen.has(code)) continue;
    const kindRaw = typeof r.kind === "string" ? r.kind.trim().toLowerCase() : "";
    const kind: AutolarisChannelKind = VALID_KINDS.has(kindRaw)
      ? (kindRaw as AutolarisChannelKind)
      : inferChannelKind(code);
    const label = typeof r.label === "string" && r.label.trim() ? r.label.trim() : (KNOWN_BY_CODE.get(code)?.label ?? code);
    const providerName = typeof r.providerName === "string" && r.providerName.trim() ? r.providerName.trim() : label;
    const feeType = r.feeType === "flat" || r.feeType === "pct" ? r.feeType : "unknown";
    const feeValue = typeof r.feeValue === "number" && Number.isFinite(r.feeValue) ? r.feeValue : null;
    seen.add(code);
    out.push({
      code,
      label,
      kind,
      providerName,
      feeType,
      feeValue,
      rawAdmin: typeof r.rawAdmin === "string" ? r.rawAdmin : "",
      rawTipeAdmin: typeof r.rawTipeAdmin === "string" ? r.rawTipeAdmin : "",
    });
  }
  return out;
}

/** Defensive JSONB reader returning ONLY channels that are both available on the account and enabled by the seller. */
export function readEnabledChannels(
  settings: Record<string, unknown> | null | undefined,
): StoredAutolarisChannel[] {
  const available = readAvailableChannels(settings);
  if (available.length === 0) return [];
  const rawEnabled = settings?.enabled_channels;
  if (!Array.isArray(rawEnabled)) return [];
  const enabledSet = new Set(
    rawEnabled
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.trim().toUpperCase()),
  );
  return available.filter((c) => enabledSet.has(c.code));
}

export function isValidStoreHandle(handle: string): boolean {
  return /^[a-f0-9]{16,64}$/.test(handle);
}

/** Digits-only phone sanitizer for AutoLaris `/submit` schema fields (8–20 digits). */
export function sanitizePhoneDigits(raw: string | null | undefined): string | undefined {
  const digits = (raw ?? "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 20 ? digits : undefined;
}

/**
 * Extract callback identifiers/status/amount from BOTH top-level and nested `{ data: { ... } }`
 * AutoLaris payloads, accepting string or integer values (pattern aligned with `zvarashop` & `99ribu-cf`).
 */
export function extractAutolarisCallbackFields(body: unknown): {
  trx: string;
  reff: string;
  status: unknown;
  amount: unknown;
} {
  const root = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const data =
    root.data && typeof root.data === "object" && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : null;
  const pickId = (...keys: string[]): string => {
    for (const k of keys) {
      for (const src of [root, data]) {
        const v = src?.[k];
        if (typeof v === "string" && v.trim()) return v.trim();
        if (typeof v === "number" && Number.isSafeInteger(v)) return String(v);
      }
    }
    return "";
  };
  const status = root.status !== undefined ? root.status : data?.status;
  const amount =
    root.amount !== undefined
      ? root.amount
      : data?.amount !== undefined
        ? data.amount
        : root.total !== undefined
          ? root.total
          : data?.total;
  return {
    trx: pickId("trx_id", "transaction_id"),
    reff: pickId("reff_id", "reference_id", "ref_id"),
    status,
    amount,
  };
}

/**
 * Map a callback `status` field strictly to a terminal payment outcome.
 * Generic or shipping wording (`SUCCESS`, `DELIVERED`, `PENDING`) returns `null` (ignored).
 */
export function parseAutolarisCallbackOutcome(rawStatus: unknown): "paid" | "failed" | "expired" | null {
  if (typeof rawStatus !== "string") return null;
  const s = rawStatus.trim().toUpperCase();
  if (s === "PAID") return "paid";
  if (s === "EXPIRED") return "expired";
  if (s === "FAILED" || s === "CANCELLED" || s === "CANCELED") return "failed";
  return null;
}

export type PluginAdviceVerdict =
  | { outcome: "paid"; reason: string }
  | { outcome: "needs_manual"; reason: string }
  | { outcome: "pending"; reason: string }
  | { outcome: "unproven"; reason: string };

/**
 * Classify one `POST /api/h2h/advice` answer per our live-observed AutoLaris repo contract
 * (`autolaris-payment-gateway` commits `2d3a937` & `aad4664`):
 *   - ONLY exact `rc === "00"` + `ket === "PAID"` may auto-settle, AND ONLY while the bill is
 *     still within its `expires_at` window (Advice carries no `paid_at` timestamp, so a late
 *     post-expiry `00/PAID` is held for manual seller confirmation).
 *   - `rc === "02"` (including `02/PENDING` and `02/FAILED` observed on live unpaid bills) is
 *     strictly `pending` — never auto-fails and never settles.
 *   - `SUCCESS`, `BERHASIL`, `DELIVERED`, and every unproven shape stay `unproven` (manual fallback).
 */
export function classifyPluginAdvice(
  rc: string | null | undefined,
  ket: string | null | undefined,
  opts: { withinExpiry: boolean },
): PluginAdviceVerdict {
  const code = (rc ?? "").trim();
  const word = (ket ?? "").trim().toUpperCase();
  const tag = `rc=${code || "?"} ket=${word || "?"}`;
  if (code === "00" && word === "PAID") {
    if (!opts.withinExpiry) {
      return {
        outcome: "needs_manual",
        reason: `AutoLaris menjawab ${tag} tetapi batas waktu tagihan sudah lewat — periksa dashboard AutoLaris Anda lalu konfirmasi manual bila dana sudah masuk.`,
      };
    }
    return {
      outcome: "paid",
      reason: `AutoLaris mengonfirmasi pembayaran lunas (${tag}) dalam masa berlaku tagihan.`,
    };
  }
  if (code === "02") {
    return { outcome: "pending", reason: `Belum lunas (${tag}).` };
  }
  if (["SUCCESS", "BERHASIL", "SUKSES", "DELIVERED", "TERKIRIM"].includes(word)) {
    return {
      outcome: "unproven",
      reason: `"${word}" bukan bukti pembayaran lunas (${tag}) — periksa dashboard AutoLaris Anda.`,
    };
  }
  return {
    outcome: "unproven",
    reason: `Status AutoLaris belum terbukti lunas (${tag}) — periksa dashboard AutoLaris Anda.`,
  };
}
