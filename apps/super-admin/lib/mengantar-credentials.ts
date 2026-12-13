import {
  maskKey,
  normaliseMengantarOrigin,
  resolveMengantar,
  SHIPPING_PROVIDERS,
  isProviderEnv,
  type MengantarPartnerConfig,
  type ProviderEnv,
  type ProviderEnvVars,
  type ProviderRows,
  type ShippingProvider,
} from "@tokophi/lib/provider-config";
import { keyError, type CredentialResult } from "./provider-credentials";

// Mengantar Partner Business API (0116 / 0127 / SOM-9) — the DECISIONS behind Super Admin's
// Mengantar card, every side effect injected.
//
// PARTNER MODEL: the platform holds a PARTNER credential (partner id + partner secret, per
// environment) that registers one seller account PER STORE; each store's own key ships its parcels.
//   1. A partner credential is STORED ONLY AFTER A READ-ONLY PROBE PASSED (the seller list, page size 1)
//      — when the env has a known Partner origin. Production's origin is entered by the owner (0127); until
//      then the credential is stored and the reply says it is untested.
//   2. Every audit line names `operatorEmail` and `maskKey()`'s tail; the plaintext secret never leaves.

type Probe = { ok: true } | { ok: false; error: string };

export type MengantarDeps = {
  rows: () => Promise<ProviderRows>;
  env: () => ProviderEnvVars;
  /** Read-only partner probe with THIS config (seller list, size 1). */
  testPartner: (cfg: MengantarPartnerConfig) => Promise<Probe>;
  writePartner: (env: ProviderEnv, partnerId: string, secret: string) => Promise<void>;
  /** 0127: store (or clear with null) the production Partner origin; returns what the row holds AFTER. */
  writeProductionOrigin: (origin: string | null) => Promise<string | null>;
  /** 0137: store (or clear with null) the partner Webhook Secret for one env; returns whether one is stored AFTER. */
  writeWebhookSecret: (env: ProviderEnv, secret: string | null) => Promise<boolean>;
  log: (text: string) => Promise<void>;
};

const PARTNER_ID_RE = /^[A-Za-z0-9_.-]{2,64}$/;

export const isShippingProvider = (v: unknown): v is ShippingProvider => (SHIPPING_PROVIDERS as readonly unknown[]).includes(v);

/** The partner config a probe with THESE values would use (origin from the fixed table, else the stored 0127 origin). */
function configFor(deps: MengantarDeps, rows: ProviderRows, env: ProviderEnv, partnerId: string, secret: string): MengantarPartnerConfig {
  const row = { productionPartnerOrigin: rows.mengantar?.productionPartnerOrigin ?? null };
  return { ...resolveMengantar({ row, env: { ...deps.env(), MENGANTAR_ENV: env } }), partnerId, partnerSecret: secret, source: "db" };
}

/** Store the partner credential for one env (validate → probe when possible → encrypt + write → audit). A failed probe stores NOTHING. */
export async function saveMengantarPartnerWith(deps: MengantarDeps, operatorEmail: string, env: string, partnerId: string, secret: string): Promise<CredentialResult> {
  if (!isProviderEnv(env)) return { ok: false, message: "Lingkungan Mengantar tidak dikenal." };
  const id = String(partnerId ?? "").trim();
  if (!PARTNER_ID_RE.test(id)) return { ok: false, message: "Partner ID tidak valid (2–64 karakter: huruf, angka, . _ -)." };
  const err = keyError(String(secret ?? ""));
  if (err) return { ok: false, message: err.replace("Kunci API", "Partner secret") };
  const s = secret.trim();
  const tail = maskKey(s);
  const cfg = configFor(deps, await deps.rows(), env, id, s);
  let tested = false;
  if (cfg.partnerBase) {
    const t = await deps.testPartner(cfg);
    if (!t.ok) {
      await deps.log(`Kredensial Partner Mengantar ${env} (${id}, ${tail}) DITOLAK saat uji oleh ${operatorEmail} — tidak disimpan: ${t.error}`);
      return { ok: false, message: `Kredensial tidak disimpan — uji Partner API gagal: ${t.error}` };
    }
    tested = true;
  }
  await deps.writePartner(env, id, s);
  await deps.log(`Kredensial Partner Mengantar ${env} diganti oleh ${operatorEmail}: partner ${id}, secret ${tail}${tested ? " — uji OK" : " — BELUM diuji (origin Partner API belum diketahui)"}`);
  return {
    ok: true,
    message: tested
      ? `Kredensial Partner Mengantar ${env} (${id}) tersimpan dan teruji.`
      : `Kredensial Partner Mengantar ${env} (${id}) tersimpan, tapi belum bisa diuji: origin Partner API ${env} belum diketahui.`,
  };
}

/**
 * 0127 — the production Partner API origin, entered by the owner. Only `https://<host>.mengantar.com`
 * (normalised); an empty value clears it. When a production credential is already stored, the new origin
 * is probed with it FIRST (read-only seller list) and a failed probe stores NOTHING.
 */
export async function saveMengantarProductionOriginWith(deps: MengantarDeps, operatorEmail: string, raw: string): Promise<CredentialResult> {
  const input = String(raw ?? "").trim();
  if (!input) {
    const after = await deps.writeProductionOrigin(null);
    await deps.log(`Origin Partner API Mengantar production DIKOSONGKAN oleh ${operatorEmail}. Tersimpan: ${after ?? "kosong"}.`);
    return after === null ? { ok: true, message: "Origin production dikosongkan — pendaftaran akun toko di production berhenti." } : { ok: false, message: "Penulisan tidak berlaku." };
  }
  const origin = normaliseMengantarOrigin(input);
  if (!origin) return { ok: false, message: "Origin tidak valid — isi persis seperti dari Mengantar: https://<nama>.mengantar.com (tanpa path, port, atau query)." };
  const rows = await deps.rows();
  const current = resolveMengantar({ row: rows.mengantar, env: { ...deps.env(), MENGANTAR_ENV: "production" } });
  let tested = false;
  if (current.partnerId && current.partnerSecret) {
    const t = await deps.testPartner({ ...current, partnerBase: origin });
    if (!t.ok) {
      await deps.log(`Origin Partner API Mengantar production ${origin} DITOLAK saat uji oleh ${operatorEmail} (partner ${current.partnerId}) — tidak disimpan: ${t.error}`);
      return { ok: false, message: `Origin tidak disimpan — uji Partner API gagal: ${t.error}` };
    }
    tested = true;
  }
  const after = await deps.writeProductionOrigin(origin);
  await deps.log(`Origin Partner API Mengantar production diisi oleh ${operatorEmail}: ${after ?? "kosong"}${tested ? ` — uji OK (partner ${current.partnerId})` : " — BELUM diuji (kredensial Partner production belum disimpan)"}.`);
  if (after !== origin) return { ok: false, message: "Penulisan tidak berlaku — origin tersimpan berbeda." };
  return {
    ok: true,
    message: tested
      ? `Origin production tersimpan dan teruji dengan partner ${current.partnerId}.`
      : "Origin production tersimpan. Simpan kredensial Partner production — keduanya diuji bersama saat itu.",
  };
}

/**
 * 0137 — the partner WEBHOOK secret (Mengantar hands it over once per environment when it registers our
 * Webhook URL). It verifies what Mengantar SENDS; it is not the Partner Secret and nothing here probes it
 * (there is no endpoint to test against): the proof is Mengantar's test delivery, shown as "Terakhir
 * diterima" on the card. Empty input clears it, which puts the webhook route back to dormant (404).
 */
export async function saveMengantarWebhookSecretWith(deps: MengantarDeps, operatorEmail: string, env: string, secret: string): Promise<CredentialResult> {
  if (!isProviderEnv(env)) return { ok: false, message: "Lingkungan Mengantar tidak dikenal." };
  const s = String(secret ?? "").trim();
  if (!s) {
    const stored = await deps.writeWebhookSecret(env, null);
    await deps.log(`Webhook Secret Mengantar ${env} DIKOSONGKAN oleh ${operatorEmail} — webhook partner ${env} nonaktif.`);
    return stored ? { ok: false, message: "Penulisan tidak berlaku." } : { ok: true, message: `Webhook Secret ${env} dikosongkan — webhook partner nonaktif, pelacakan tetap lewat polling.` };
  }
  const err = keyError(s);
  if (err) return { ok: false, message: err.replace("Kunci API", "Webhook Secret") };
  const stored = await deps.writeWebhookSecret(env, s);
  if (!stored) return { ok: false, message: "Penulisan tidak berlaku." };
  await deps.log(`Webhook Secret Mengantar ${env} diganti oleh ${operatorEmail}: ${maskKey(s)}. Minta Mengantar mengirim test delivery untuk membuktikannya.`);
  return { ok: true, message: `Webhook Secret ${env} tersimpan. Minta kontak Mengantar mengirim test delivery — hasilnya muncul sebagai "Terakhir diterima".` };
}

/** Readiness of the ACTIVE env for Mengantar multi-seller registration and checkout quoting. */
export function mengantarReadiness(rows: ProviderRows, env: ProviderEnvVars): { ready: boolean; why: string | null; cfg: MengantarPartnerConfig } {
  const cfg = resolveMengantar({ row: rows.mengantar, env });
  if (cfg.envSource !== "env") return { ready: false, why: "MENGANTAR_ENV belum diset di server (kosong dibaca sandbox) — set eksplisit 'sandbox' atau 'production' dulu.", cfg };
  if (!cfg.partnerBase) return { ready: false, why: `origin Partner API Mengantar untuk ${cfg.env} belum diketahui.`, cfg };
  if (!cfg.partnerId || !cfg.partnerSecret) return { ready: false, why: `kredensial Partner Mengantar (${cfg.env}) belum disimpan.`, cfg };
  return { ready: true, why: null, cfg };
}
