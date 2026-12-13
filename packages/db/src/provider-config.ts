import { eq } from "drizzle-orm";
import { db } from "./client";
import { platformPaymentGateways, shippingProviderConfig } from "./schema";
import { decryptSecret, encryptSecret } from "@tokophi/lib/crypto";
import {
  invalidateProviderConfig,
  isProviderEnv,
  setProviderConfigLoader,
  type ProviderEnv,
  type ProviderRows,
} from "@tokophi/lib/provider-config";

// DB half of the provider-config seam (SOM-9: AutoLaris for TokoΦ subscription billing + Mengantar Partner).
// OWNER pool deliberately: platform-wide rows have no tenant to scope by.

export const AUTOLARIS_SECRET_SCOPE = "provider:autolaris:key";
/** 0116: Mengantar PARTNER secret, one blob per environment (a sandbox blob does not decrypt as production). */
export const mengantarPartnerScope = (env: ProviderEnv): string => `provider:mengantar:partner:${env}`;
/** 0137: Mengantar partner WEBHOOK secret — its own scope, so a partner-secret blob never decrypts as it. */
export const mengantarWebhookScope = (env: ProviderEnv): string => `provider:mengantar:webhook:${env}`;

export async function autolarisRow() {
  const [row] = await db.select().from(platformPaymentGateways).where(eq(platformPaymentGateways.provider, "autolaris")).limit(1);
  return row ?? null;
}

/** Platform shipping config row (0116, singleton id = 1), or null before migration ran. */
export async function shippingConfigRow() {
  const [row] = await db.select().from(shippingProviderConfig).where(eq(shippingProviderConfig.id, 1)).limit(1);
  return row ?? null;
}

/** Decrypts stored keys; a blob that fails to decrypt reads as absent. */
export async function loadProviderRows(): Promise<ProviderRows> {
  const [al, sp] = await Promise.all([autolarisRow(), shippingConfigRow()]);
  return {
    autolaris: al ? { key: decryptSecret(al.credentialsEnc, AUTOLARIS_SECRET_SCOPE) } : null,
    mengantar: sp
      ? {
          sandboxPartnerId: sp.mengantarSandboxPartnerId,
          sandboxPartnerSecret: decryptSecret(sp.mengantarSandboxPartnerSecretEnc, mengantarPartnerScope("sandbox")),
          productionPartnerId: sp.mengantarProductionPartnerId,
          productionPartnerSecret: decryptSecret(sp.mengantarProductionPartnerSecretEnc, mengantarPartnerScope("production")),
          productionPartnerOrigin: sp.mengantarProductionPartnerOrigin,
          sandboxWebhookSecret: decryptSecret(sp.mengantarSandboxWebhookSecretEnc, mengantarWebhookScope("sandbox")),
          productionWebhookSecret: decryptSecret(sp.mengantarProductionWebhookSecretEnc, mengantarWebhookScope("production")),
          webhookLastAt: sp.mengantarWebhookLastAt,
          webhookLastKind: sp.mengantarWebhookLastKind,
        }
      : null,
    shipping: sp ? { activeProvider: sp.activeProvider } : null,
  };
}

/** Wire loader into the shared seam. Idempotent; called once from index.ts. */
export function registerProviderConfigLoader(): void {
  setProviderConfigLoader(loadProviderRows);
}

export async function writeAutolarisKey(plaintext: string): Promise<void> {
  const blob = encryptSecret(plaintext, AUTOLARIS_SECRET_SCOPE);
  const existing = await autolarisRow();
  if (existing) await db.update(platformPaymentGateways).set({ credentialsEnc: blob, testedAt: null }).where(eq(platformPaymentGateways.id, existing.id));
  else await db.insert(platformPaymentGateways).values({ provider: "autolaris", enabled: true, isCod: false, credentialsEnc: blob });
  invalidateProviderConfig();
}

export async function markAutolarisTested(at = new Date()): Promise<void> {
  await db.update(platformPaymentGateways).set({ testedAt: at }).where(eq(platformPaymentGateways.provider, "autolaris"));
  invalidateProviderConfig();
}

async function ensureShippingRow() {
  await db.insert(shippingProviderConfig).values({ id: 1, activeProvider: "mengantar" }).onConflictDoNothing();
}

export async function writeMengantarPartner(env: ProviderEnv, partnerId: string, secret: string): Promise<void> {
  if (!isProviderEnv(env)) throw new Error(`unknown provider env: ${String(env)}`);
  await ensureShippingRow();
  const blob = encryptSecret(secret, mengantarPartnerScope(env));
  const set =
    env === "production"
      ? { mengantarProductionPartnerId: partnerId, mengantarProductionPartnerSecretEnc: blob, updatedAt: new Date() }
      : { mengantarSandboxPartnerId: partnerId, mengantarSandboxPartnerSecretEnc: blob, updatedAt: new Date() };
  await db.update(shippingProviderConfig).set(set).where(eq(shippingProviderConfig.id, 1));
  invalidateProviderConfig();
}

export async function writeMengantarProductionOrigin(origin: string | null): Promise<string | null> {
  await ensureShippingRow();
  const [row] = await db
    .update(shippingProviderConfig)
    .set({ mengantarProductionPartnerOrigin: origin, updatedAt: new Date() })
    .where(eq(shippingProviderConfig.id, 1))
    .returning({ origin: shippingProviderConfig.mengantarProductionPartnerOrigin });
  invalidateProviderConfig();
  return row?.origin ?? null;
}

/** 0137: store (or clear with null) the partner Webhook Secret for one env. Returns whether a secret is stored AFTER. */
export async function writeMengantarWebhookSecret(env: ProviderEnv, secret: string | null): Promise<boolean> {
  if (!isProviderEnv(env)) throw new Error(`unknown provider env: ${String(env)}`);
  await ensureShippingRow();
  const blob = secret ? encryptSecret(secret, mengantarWebhookScope(env)) : null;
  const set =
    env === "production"
      ? { mengantarProductionWebhookSecretEnc: blob, updatedAt: new Date() }
      : { mengantarSandboxWebhookSecretEnc: blob, updatedAt: new Date() };
  const [row] = await db
    .update(shippingProviderConfig)
    .set(set)
    .where(eq(shippingProviderConfig.id, 1))
    .returning({ s: shippingProviderConfig.mengantarSandboxWebhookSecretEnc, p: shippingProviderConfig.mengantarProductionWebhookSecretEnc });
  invalidateProviderConfig();
  return !!(env === "production" ? row?.p : row?.s);
}

/** 0137: stamp the last VERIFIED partner webhook delivery (test | update | unmatched). Not cached-config relevant. */
export async function markMengantarWebhook(kind: "test" | "update" | "unmatched", at = new Date()): Promise<void> {
  await db.update(shippingProviderConfig).set({ mengantarWebhookLastAt: at, mengantarWebhookLastKind: kind }).where(eq(shippingProviderConfig.id, 1));
}
