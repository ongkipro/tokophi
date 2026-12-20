import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// RFC 6238 TOTP (SHA1, 6 digits, 30s) + RFC 4648 base32 — no external dependency. Server-only.
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpAt(secret: string, ms: number): string {
  const key = base32Decode(secret);
  const counter = Math.floor(ms / 30000);
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  return (code % 1_000_000).toString().padStart(6, "0");
}

/**
 * The 30-second STEP a 6-digit token matches, within ±1 step for clock drift — or null.
 *
 * Returning the step (not a boolean) is what makes replay refusable: the caller stores the last
 * step it accepted (`totp_last_step`, 0139) and refuses any token whose step is not newer. Without
 * that, one code read over a shoulder or out of a phishing proxy signs in again for ~90 seconds.
 */
export function matchTotpStep(secret: string, token: string, nowMs = Date.now()): number | null {
  const t = token.replace(/\s/g, "");
  if (!/^\d{6}$/.test(t)) return null;
  const now = Math.floor(nowMs / 30000);
  const given = Buffer.from(t);
  // Every step of the window is computed and compared in constant time, so neither the comparison
  // nor the loop's early exit tells a caller which position (if any) matched.
  let hit: number | null = null;
  for (let i = -1; i <= 1; i++) {
    if (timingSafeEqual(Buffer.from(totpAt(secret, (now + i) * 30000)), given) && hit === null) hit = now + i;
  }
  return hit;
}

// Verify a 6-digit token with a ±1 step (30s) window for clock drift. Stateless: it does NOT refuse a
// replay. Sign-in paths use `consumeSecondFactor` (`@tokophi/db/second-factor`), which does.
export function verifyTotp(secret: string, token: string, nowMs = Date.now()): boolean {
  return matchTotpStep(secret, token, nowMs) !== null;
}

export function otpauthURL(secret: string, account: string, issuer = "TokoPhi"): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${label}?${params.toString()}`;
}
