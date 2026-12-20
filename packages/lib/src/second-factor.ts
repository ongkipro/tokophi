import { createHash, randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret, encryptionAvailable } from "./crypto";

/**
 * The pieces of a second factor that are not the TOTP math itself (`./totp`): how the secret is
 * stored, and the single-use recovery codes. Shared by the Seller (`users`) and the Super Admin
 * (`platform_admins`); the DB half that consumes a code is `@tokophi/db/second-factor`.
 *
 * ── THE SECRET AT REST ──────────────────────────────────────────────────────────────────────────
 * Until 0139 `totp_secret` was plaintext base32, while every other credential the platform holds
 * (CAPI tokens, Mengantar keys, gateway credentials) was AES-256-GCM through `./crypto`. A database
 * dump therefore handed over every operator's and seller's second factor along with the password
 * hashes it is meant to back up. It is sealed now with the same cipher, bound to its row through
 * the AAD scope, so a blob copied onto another account fails to open instead of authenticating.
 *
 * 🔴 A PLAINTEXT SECRET IS NOT A SECRET ANY MORE (2026-12-20 review). The first cut kept legacy base32
 * rows readable and re-sealed them on first use, which left them unbound by the AAD and exposed in
 * every dump until their owner happened to sign in. Production held ZERO enabled plaintext rows when
 * this changed (measured), so `openTotpSecret` now refuses anything that is not sealed: such a row
 * cannot sign in, cannot be confirmed, and is simply replaced by the next `beginEnrolment`.
 */

export type FactorKind = "seller" | "platform";

/** The AAD scope of a sealed TOTP secret — the account it belongs to, by surface. */
export const totpScope = (kind: FactorKind, id: string): string => `totp:${kind}:${id}`;

/** True when a new secret can be sealed. Enrolment refuses without it rather than store plaintext. */
export const canSealTotpSecret = (): boolean => encryptionAvailable();

export function sealTotpSecret(secret: string, scope: string): string {
  return encryptSecret(secret, scope);
}

/** The base32 secret, or null when the stored value is absent or will not open under this scope. */
export function openTotpSecret(stored: string | null | undefined, scope: string): string | null {
  if (!isSealed(stored)) return null;
  return decryptSecret(stored!, scope);
}

export const isSealed = (stored: string | null | undefined): boolean => !!stored && stored.startsWith("v1:");

// ── RECOVERY CODES ───────────────────────────────────────────────────────────────────────────────
// Ten codes, each 10 symbols of Crockford base32 (50 bits), shown ONCE as `XXXXX-XXXXX`. Only the
// sha256 of the normalised code is stored. A fast hash is enough here, unlike a password: 50 random
// bits cannot be guessed offline in any useful time, and the sign-in limiter caps online guessing.
export const RECOVERY_CODE_COUNT = 10;
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(10);
    let s = "";
    for (const b of bytes) s += CROCKFORD[b & 31];
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}

/**
 * Upper-case, drop spaces/dashes, and read the Crockford look-alikes (`O`→0, `I`/`L`→1) the way a
 * person copying from paper writes them. Returns null when what is left is not a code at all.
 */
export function normaliseRecoveryCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(s) ? s : null;
}

export function hashRecoveryCode(input: string): string | null {
  const n = normaliseRecoveryCode(input);
  return n ? createHash("sha256").update(`tokophi:recovery:${n}`).digest("hex") : null;
}

/** A 6-digit string is a TOTP attempt; anything else is read as a recovery code. */
export const looksLikeTotp = (input: string): boolean => /^\d{6}$/.test(input.replace(/\s/g, ""));

/**
 * Does this SESSION carry proof of the second factor its account now requires?
 *
 * `mfa: true` is written into the signed session only by a sign-in that verified a code, or by the
 * enrolment that just proved one. Without this check the gate read only the ACCOUNT's
 * `totp_enabled`, so a cookie minted on a password alone BEFORE enrolment became a full session the
 * moment the real owner enrolled from another browser (review finding, 2026-12-20). Now enrolling
 * ends every session that did not prove the factor. An impersonated Seller session is exempt: it
 * was minted by an operator's single-use grant, which is its own proof (and bounded to 30 minutes).
 */
export function sessionHoldsSecondFactor(claims: { mfa?: unknown; imp?: unknown }, totpEnabled: boolean | null | undefined): boolean {
  if (!totpEnabled) return true;
  return claims.mfa === true || !!claims.imp;
}
