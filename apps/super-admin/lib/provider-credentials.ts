import {
  maskKey,
  type AutolarisConfig,
  type ProviderEnv,
  type ProviderEnvVars,
  type ProviderRows,
} from "@tokophi/lib/provider-config";

// The DECISIONS behind Super Admin's provider-credential actions (Task 8.33), with every side
// effect injected — AutoLaris (TokoΦ subscription billing) only since SOM-9 removed KiriminAja.
//
//   1. A key is STORED ONLY AFTER IT PASSED A LIVE TEST. The DB row wins over the env var, so
//      storing an untested key would replace a working credential with a broken one.
//   2. Every audit line names the OPERATOR'S E-MAIL and the key's MASKED TAIL.

export type ProviderId = "autolaris";

export type CredentialResult = { ok: boolean; message: string };

export type CredentialDeps = {
  /** The decrypted rows, exactly as the runtime loader reads them (`loadProviderRows`). */
  rows: () => Promise<ProviderRows>;
  /** The container env — the fallback half of the precedence rule. */
  env: () => ProviderEnvVars;
  testAutolaris: (cfg: AutolarisConfig) => Promise<{ ok: boolean; message: string }>;
  writeAutolarisKey: (key: string) => Promise<void>;
  markAutolarisTested: () => Promise<void>;
  /** `logPlatform` — one `platform_activity` row, platform-wide. */
  log: (text: string) => Promise<void>;
};

const KEY_MIN = 16;

/** A key is a single opaque token: trimmed, no inner whitespace, long enough to be one at all. */
export function keyError(key: string): string | null {
  const k = key.trim();
  if (!k) return "Kunci API kosong.";
  if (/\s/.test(k)) return "Kunci API tidak boleh mengandung spasi.";
  if (k.length < KEY_MIN) return `Kunci API terlalu pendek (minimal ${KEY_MIN} karakter).`;
  return null;
}

/**
 * Store a provider key: validate → LIVE TEST → encrypt + write → stamp `tested_at` → audit.
 * A failed test stores NOTHING and returns the provider's own sentence.
 */
export async function saveCredentials(
  deps: CredentialDeps,
  operatorEmail: string,
  _provider: ProviderId,
  _env: ProviderEnv,
  key: string,
): Promise<CredentialResult> {
  const err = keyError(key);
  if (err) return { ok: false, message: err };
  const k = key.trim();
  const tail = maskKey(k);

  const base = deps.env().AUTOLARIS_BASE?.trim() || "https://api-h2h.autolaris.com";
  const t = await deps.testAutolaris({ base, key: k, keySource: "db" });
  if (!t.ok) {
    await deps.log(`Kunci AutoLaris ${tail} DITOLAK saat uji oleh ${operatorEmail} — tidak disimpan: ${t.message}`);
    return { ok: false, message: `Kunci tidak disimpan — uji koneksi gagal: ${t.message}` };
  }
  await deps.writeAutolarisKey(k);
  await deps.markAutolarisTested();
  await deps.log(`Kunci AutoLaris diganti oleh ${operatorEmail}: ${tail} — uji koneksi OK`);
  return { ok: true, message: `Kunci AutoLaris ${tail} tersimpan dan teruji. ${t.message}` };
}

/**
 * Re-test the key a slot currently resolves to (stored, or the env fallback) and re-stamp
 * `tested_at` when it is a stored one. Read-only apart from the stamp.
 */
export async function testStoredKey(deps: CredentialDeps, _provider: ProviderId, _env: ProviderEnv): Promise<CredentialResult> {
  const rows = await deps.rows();
  const envVars = deps.env();
  const key = rows.autolaris?.key?.trim() || envVars.AUTOLARIS_API_KEY?.trim() || null;
  if (!key) return { ok: false, message: "Belum ada kunci AutoLaris — simpan dulu." };
  const t = await deps.testAutolaris({
    base: envVars.AUTOLARIS_BASE?.trim() || "https://api-h2h.autolaris.com",
    key,
    keySource: rows.autolaris?.key ? "db" : "env",
  });
  if (t.ok && rows.autolaris?.key) await deps.markAutolarisTested();
  return { ok: t.ok, message: t.message };
}
