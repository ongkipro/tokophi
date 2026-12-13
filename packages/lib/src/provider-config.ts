// Provider configuration seam (SOM-9 / ADR 0023): resolves AutoLaris (TokoΦ subscription billing)
// and Mengantar Partner credentials from the database first and container env second.
//
// SHAPE: resolver functions are PURE (no env, no DB, no `server-only`) so precedence is table-tested.
// The DB read is injected via `setProviderConfigLoader` (registered by `@tokophi/db` on import).
// NEVER expose plaintext key values outside the resolved config — logs, audit lines and UI receive
// `maskKey()` (last four characters) only.

export type ProviderEnv = "sandbox" | "production";

export const PROVIDER_ENVS: readonly ProviderEnv[] = ["sandbox", "production"];

export const isProviderEnv = (v: unknown): v is ProviderEnv => v === "sandbox" || v === "production";

export const AUTOLARIS_DEFAULT_BASE = "https://api-h2h.autolaris.com";

/**
 * Mengantar origins per environment (PARTNER model). Fixed table — no arbitrary host override
 * because seller keys travel in the URL path.
 */
export const MENGANTAR_ORIGINS: Record<ProviderEnv, { partner: string | null; public: string }> = {
  sandbox: { partner: "https://sandbox.mengantar.com", public: "https://sandbox.mengantar.com" },
  production: { partner: null, public: "https://api-public.mengantar.com" },
};

/**
 * Production Partner origin entered by an OWNER in Super Admin (0127). Accepted only in the
 * narrowest shape Mengantar uses: `https://<host>.mengantar.com`, no port, path, query, credentials
 * or fragment. Returns normalised origin or `null`.
 */
export function normaliseMengantarOrigin(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v || v.length > 200) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash) return null;
  if (u.pathname !== "/" && u.pathname !== "") return null;
  const host = u.hostname.toLowerCase();
  if (!/^([a-z0-9-]+\.)+mengantar\.com$/.test(host)) return null;
  return `https://${host}`;
}

/** SOM-9 (ADR 0023): Mengantar is the sole active shipping provider across TokoΦ. */
export type ShippingProvider = "mengantar";
export const SHIPPING_PROVIDERS: readonly ShippingProvider[] = ["mengantar"];
export const DEFAULT_SHIPPING_PROVIDER = "mengantar" as const satisfies ShippingProvider;

export type AutolarisRow = { key?: string | null };

/** The decrypted Mengantar PARTNER credential per environment (row > env). */
export type MengantarRow = {
  sandboxPartnerId?: string | null;
  sandboxPartnerSecret?: string | null;
  productionPartnerId?: string | null;
  productionPartnerSecret?: string | null;
  /** 0127: production Partner origin entered in Super Admin; used only while `MENGANTAR_ORIGINS.production.partner` is null. */
  productionPartnerOrigin?: string | null;
  /** 0137: partner Webhook Secret per env — verifies what Mengantar SENDS (distinct from the Partner Secret). */
  sandboxWebhookSecret?: string | null;
  productionWebhookSecret?: string | null;
  /** 0137: last VERIFIED partner webhook delivery. */
  webhookLastAt?: Date | null;
  webhookLastKind?: string | null;
};

/** The partner Webhook Secret stored for one env, or null (the webhook route is dormant without it). */
export function mengantarWebhookSecret(row: MengantarRow | null | undefined, env: ProviderEnv): string | null {
  return nonEmpty(env === "production" ? row?.productionWebhookSecret : row?.sandboxWebhookSecret);
}

export type ShippingProviderRow = { activeProvider?: string | null };

/** Env vars honoured by the provider seam, passed in rather than read directly. */
export type ProviderEnvVars = {
  AUTOLARIS_API_KEY?: string;
  AUTOLARIS_BASE?: string;
  /** `sandbox` (default) | `production` — selects Mengantar origins and partner credential slot. */
  MENGANTAR_ENV?: string;
  MENGANTAR_PARTNER_ID?: string;
  MENGANTAR_PARTNER_SECRET?: string;
};

export type ConfigSource = "db" | "env" | "none";

export type AutolarisConfig = {
  base: string;
  key: string | null;
  keySource: ConfigSource;
};

/** ONE seller's Public-API config — opened via `@tokophi/db/mengantar-account` → `openStoreMengantar`. */
export type MengantarConfig = { env: ProviderEnv; base: string; key: string };

/** Platform Mengantar PARTNER credential for the active environment. */
export type MengantarPartnerConfig = {
  env: ProviderEnv;
  envSource: "env" | "default";
  partnerBase: string | null;
  publicBase: string;
  partnerId: string | null;
  partnerSecret: string | null;
  source: ConfigSource;
};

export type ProviderConfig = {
  autolaris: AutolarisConfig;
  mengantar: MengantarPartnerConfig;
  shipping: ShippingProvider;
};

const nonEmpty = (v: string | null | undefined): string | null => (v && v.trim().length > 0 ? v.trim() : null);

export function resolveAutolaris(input: { row: AutolarisRow | null | undefined; env: ProviderEnvVars }): AutolarisConfig {
  const rowKey = nonEmpty(input.row?.key);
  const envKey = nonEmpty(input.env.AUTOLARIS_API_KEY);
  return {
    base: nonEmpty(input.env.AUTOLARIS_BASE) ?? AUTOLARIS_DEFAULT_BASE,
    key: rowKey ?? envKey,
    keySource: rowKey ? "db" : envKey ? "env" : "none",
  };
}

export function resolveMengantar(input: { row: MengantarRow | null | undefined; env: ProviderEnvVars }): MengantarPartnerConfig {
  const { row, env } = input;
  const envName: ProviderEnv = isProviderEnv(env.MENGANTAR_ENV?.trim()) ? (env.MENGANTAR_ENV!.trim() as ProviderEnv) : "sandbox";
  const prod = envName === "production";
  const rowId = nonEmpty(prod ? row?.productionPartnerId : row?.sandboxPartnerId);
  const rowSecret = nonEmpty(prod ? row?.productionPartnerSecret : row?.sandboxPartnerSecret);
  const envId = nonEmpty(env.MENGANTAR_PARTNER_ID);
  const envSecret = nonEmpty(env.MENGANTAR_PARTNER_SECRET);
  const useRow = !!(rowId && rowSecret);
  return {
    env: envName,
    envSource: isProviderEnv(env.MENGANTAR_ENV?.trim()) ? "env" : "default",
    partnerBase: MENGANTAR_ORIGINS[envName].partner ?? (prod ? normaliseMengantarOrigin(row?.productionPartnerOrigin) : null),
    publicBase: MENGANTAR_ORIGINS[envName].public,
    partnerId: useRow ? rowId : envId && envSecret ? envId : null,
    partnerSecret: useRow ? rowSecret : envId && envSecret ? envSecret : null,
    source: useRow ? "db" : envId && envSecret ? "env" : "none",
  };
}

export function resolveShippingProvider(_input?: { row?: ShippingProviderRow | null; env?: ProviderEnvVars }): ShippingProvider {
  void _input;
  return "mengantar";
}

export type ProviderRows = {
  autolaris: AutolarisRow | null;
  mengantar?: MengantarRow | null;
  shipping?: ShippingProviderRow | null;
};

export function resolveProviderConfig(rows: ProviderRows | null, env: ProviderEnvVars): ProviderConfig {
  return {
    autolaris: resolveAutolaris({ row: rows?.autolaris, env }),
    mengantar: resolveMengantar({ row: rows?.mengantar, env }),
    shipping: "mengantar",
  };
}

export function maskKey(key: string | null | undefined): string {
  const k = nonEmpty(key);
  if (!k) return "—";
  if (k.length < 8) return "…";
  return `…${k.slice(-4)}`;
}

// ---------------------------------------------------------------------------------------------
// Injectable loader + 60 s cache.

export type ProviderConfigLoader = () => Promise<ProviderRows>;

export const PROVIDER_CONFIG_TTL_MS = 60_000;

let loader: ProviderConfigLoader | null = null;
let cache: { rows: ProviderRows | null; at: number } | null = null;
let inFlight: Promise<ProviderConfig> | null = null;

export function setProviderConfigLoader(fn: ProviderConfigLoader | null): void {
  loader = fn;
  cache = null;
  inFlight = null;
}

export function invalidateProviderConfig(): void {
  cache = null;
  inFlight = null;
}

const envVars = (): ProviderEnvVars => ({
  AUTOLARIS_API_KEY: process.env.AUTOLARIS_API_KEY,
  AUTOLARIS_BASE: process.env.AUTOLARIS_BASE,
  MENGANTAR_ENV: process.env.MENGANTAR_ENV,
  MENGANTAR_PARTNER_ID: process.env.MENGANTAR_PARTNER_ID,
  MENGANTAR_PARTNER_SECRET: process.env.MENGANTAR_PARTNER_SECRET,
});

export async function getProviderConfig(opts?: { now?: number }): Promise<ProviderConfig> {
  const now = opts?.now ?? Date.now();
  if (cache && now - cache.at < PROVIDER_CONFIG_TTL_MS) return resolveProviderConfig(cache.rows, envVars());
  if (!loader) return resolveProviderConfig(null, envVars());
  if (inFlight) return inFlight;
  const load = loader;
  inFlight = (async () => {
    let rows: ProviderRows | null = null;
    try {
      rows = await load();
    } catch (e) {
      console.error("[provider-config] loader failed; falling back to env for this TTL:", e instanceof Error ? e.message : e);
    }
    cache = { rows, at: now };
    return resolveProviderConfig(rows, envVars());
  })();
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

/**
 * The decrypted provider ROWS behind `getProviderConfig`, from the same 60 s cache (one DB read per TTL per
 * process). For values the resolved config does not carry — the partner Webhook Secret (0137). A secret
 * saved in Super Admin reaches another container within one TTL.
 */
export async function getProviderRows(opts?: { now?: number }): Promise<ProviderRows | null> {
  await getProviderConfig(opts);
  return cache?.rows ?? null;
}

export function providerConfigSync(): ProviderConfig {
  if (cache) {
    if (Date.now() - cache.at >= PROVIDER_CONFIG_TTL_MS) void getProviderConfig().catch(() => {});
    return resolveProviderConfig(cache.rows, envVars());
  }
  if (loader) void getProviderConfig().catch(() => {});
  return resolveProviderConfig(null, envVars());
}

/** For `api/health/env`: which side each key resolves from — never a value, never a tail. */
export async function providerHealthSummary(): Promise<{
  autolaris: { key: ConfigSource };
  mengantar: { env: ProviderEnv; partner: ConfigSource; partnerOrigin: boolean };
  shipping: ShippingProvider;
}> {
  const cfg = await getProviderConfig();
  return {
    autolaris: { key: cfg.autolaris.keySource },
    mengantar: { env: cfg.mengantar.env, partner: cfg.mengantar.source, partnerOrigin: !!cfg.mengantar.partnerBase },
    shipping: cfg.shipping,
  };
}

export function _providerConfigCacheForTests(): { cached: boolean; hasLoader: boolean } {
  return { cached: cache !== null, hasLoader: loader !== null };
}
