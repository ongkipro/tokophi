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
 * Legacy rows stay readable: a base32 secret never contains `:`, a sealed one always starts `v1:`,
 * so `openTotpSecret` tells them apart without a flag column. A legacy secret is re-sealed the next
 * time its owner signs in with it (`consumeSecondFactor`).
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
  if (!stored) return null;
  if (!stored.startsWith("v1:")) return /^[A-Z2-7]+=*$/i.test(stored) ? stored : null;
  return decryptSecret(stored, scope);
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
