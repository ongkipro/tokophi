import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { platformAdmins, users } from "./schema";
import { generateTotpSecret, matchTotpStep } from "@tokophi/lib/totp";
import {
  canSealTotpSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  isSealed,
  looksLikeTotp,
  openTotpSecret,
  sealTotpSecret,
  totpScope,
  type FactorKind,
} from "@tokophi/lib/second-factor";

/**
 * ONE place that decides whether a second-factor code is accepted — for the Seller (`users`) and the
 * Super Admin (`platform_admins`). Every sign-in path calls it: the password form, the Google
 * callback's follow-up step, and disabling / regenerating, which must re-prove the factor too.
 *
 * Two rules, both enforced by the WHERE of a single UPDATE so two concurrent requests cannot both win:
 *   - a TOTP code is accepted only if its step is NEWER than `totp_last_step` (no replay inside the
 *     ±1-step window, and no second use of the code that switched 2FA on);
 *   - a recovery code is accepted only if its hash is still in `totp_recovery_hashes`, and the same
 *     statement removes it.
 *
 * It does not look at `totp_enabled`: the caller decides whether a factor is REQUIRED; this answers
 * only whether the code is good for the secret on the row. It does not count failures either — the
 * sign-in limiter does, so a wrong code and a wrong password share one streak.
 *
 * Not exported from `@tokophi/db`'s index: `@tokophi/lib/totp` carries `server-only`, which `tsx`
 * (seed, verify scripts) cannot load. Import `@tokophi/db/second-factor`.
 */

// The structural type every caller's handle satisfies: the owner `db`, a `withTenant` txn, a test client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FactorDb = PgDatabase<PgQueryResultHKT, any, any>;

// Both tables carry the same four 2FA columns (0139) plus `id`; the cast lets one body serve both,
// and it only ever touches those five columns.
const table = (kind: FactorKind) => (kind === "seller" ? users : platformAdmins) as unknown as typeof users;

export type FactorResult = { ok: true; via: "totp" | "recovery" } | { ok: false };

export async function consumeSecondFactor(
  db: FactorDb,
  kind: FactorKind,
  id: string,
  code: string,
  nowMs = Date.now(),
): Promise<FactorResult> {
  const t = table(kind);
  const input = code.trim();
  if (!input) return { ok: false };

  if (looksLikeTotp(input)) {
    const [row] = await db.select({ secret: t.totpSecret }).from(t).where(eq(t.id, id)).limit(1);
    const secret = openTotpSecret(row?.secret, totpScope(kind, id));
    if (!row?.secret || !secret) return { ok: false };
    const step = matchTotpStep(secret, input, nowMs);
    if (step === null) return { ok: false };
    const won = await db
      .update(t)
      .set({
        totpLastStep: step,
        // A legacy plaintext secret is sealed the first time it proves itself, when a key exists.
        ...(!isSealed(row.secret) && canSealTotpSecret() ? { totpSecret: sealTotpSecret(secret, totpScope(kind, id)) } : {}),
      })
      .where(and(eq(t.id, id), eq(t.totpSecret, row.secret), or(isNull(t.totpLastStep), lt(t.totpLastStep, step))))
      .returning({ id: t.id });
    return won.length ? { ok: true, via: "totp" } : { ok: false };
  }

  const hash = hashRecoveryCode(input);
  if (!hash) return { ok: false };
  const won = await db
    .update(t)
    .set({ totpRecoveryHashes: sql`array_remove(${t.totpRecoveryHashes}, ${hash})` })
    .where(and(eq(t.id, id), sql`${hash} = any(${t.totpRecoveryHashes})`))
    .returning({ id: t.id });
  return won.length ? { ok: true, via: "recovery" } : { ok: false };
}

// ── ENROLMENT ────────────────────────────────────────────────────────────────────────────────────
// The same race rules the Seller's `security.ts` learned (2026-10 review), now for both surfaces:
// every write is ONE conditional statement bound to what was just checked.

export type EnrolStart = { ok: true; secret: string } | { ok: false; error: string };

/** A fresh secret, stored SEALED and not yet enabled. Refused while 2FA is on (re-enrol = disable first). */
export async function beginEnrolment(db: FactorDb, kind: FactorKind, id: string): Promise<EnrolStart> {
  if (!canSealTotpSecret()) return { ok: false, error: "2FA belum bisa diaktifkan: kunci enkripsi server belum diatur." };
  const t = table(kind);
  const secret = generateTotpSecret();
  const wrote = await db
    .update(t)
    .set({ totpSecret: sealTotpSecret(secret, totpScope(kind, id)), totpEnabled: false, totpLastStep: null, totpRecoveryHashes: [] })
    .where(and(eq(t.id, id), eq(t.totpEnabled, false)))
    .returning({ id: t.id });
  if (!wrote.length) return { ok: false, error: "2FA sudah aktif. Nonaktifkan dulu dengan kode dari aplikasi autentikator." };
  return { ok: true, secret };
}

export type EnrolDone = { ok: true; recoveryCodes: string[] } | { ok: false; error: string };

/**
 * Switches 2FA on once a code proves the pending secret, and returns the recovery codes — the ONLY
 * time they exist in plaintext. The accepted step is stored, so the enrolment code cannot sign in.
 */
export async function confirmEnrolment(db: FactorDb, kind: FactorKind, id: string, code: string, nowMs = Date.now()): Promise<EnrolDone> {
  const t = table(kind);
  const [row] = await db.select({ secret: t.totpSecret, enabled: t.totpEnabled }).from(t).where(eq(t.id, id)).limit(1);
  const secret = openTotpSecret(row?.secret, totpScope(kind, id));
  if (!row?.secret || !secret || row.enabled) return { ok: false, error: "Kode verifikasi salah." };
  const step = matchTotpStep(secret, code, nowMs);
  if (step === null) return { ok: false, error: "Kode verifikasi salah." };
  const codes = generateRecoveryCodes();
  // Bound to the secret the code was checked against: a concurrent `beginEnrolment` that replaced it
  // in between would otherwise switch on a secret this person never proved they hold.
  const on = await db
    .update(t)
    .set({ totpEnabled: true, totpLastStep: step, totpRecoveryHashes: codes.map((c) => hashRecoveryCode(c)!) })
    .where(and(eq(t.id, id), eq(t.totpSecret, row.secret), eq(t.totpEnabled, false)))
    .returning({ id: t.id });
  if (!on.length) return { ok: false, error: "Kode verifikasi salah." };
  return { ok: true, recoveryCodes: codes };
}

/** Turns 2FA off. Needs a good code (TOTP or recovery) while it is on; a pending setup needs its TOTP. */
export async function disableSecondFactor(db: FactorDb, kind: FactorKind, id: string, code: string, nowMs = Date.now()): Promise<{ ok: boolean; error?: string }> {
  const t = table(kind);
  const [row] = await db.select({ secret: t.totpSecret, enabled: t.totpEnabled }).from(t).where(eq(t.id, id)).limit(1);
  if (!row) return { ok: false, error: "Kode verifikasi salah." };
  if (row.secret) {
    const good = row.enabled
      ? (await consumeSecondFactor(db, kind, id, code, nowMs)).ok
      : (() => {
          const s = openTotpSecret(row.secret, totpScope(kind, id));
          return !!s && matchTotpStep(s, code, nowMs) !== null;
        })();
    if (!good) return { ok: false, error: "Kode verifikasi salah." };
  }
  // Bound to what was checked (the secret, or still none), so a stale call cannot wipe a 2FA that a
  // concurrent setup + enable switched on in the meantime. `consumeSecondFactor` may have re-sealed a
  // legacy secret, so the bound is "the row is still this account's 2FA", read fresh.
  const [now] = await db.select({ secret: t.totpSecret }).from(t).where(eq(t.id, id)).limit(1);
  const off = await db
    .update(t)
    .set({ totpEnabled: false, totpSecret: null, totpLastStep: null, totpRecoveryHashes: [] })
    .where(and(eq(t.id, id), now?.secret ? eq(t.totpSecret, now.secret) : and(isNull(t.totpSecret), eq(t.totpEnabled, false))))
    .returning({ id: t.id });
  if (!off.length) return { ok: false, error: "Kode verifikasi salah." };
  return { ok: true };
}

/** A new set of recovery codes, replacing the old ones. Needs a TOTP code (not a recovery code). */
export async function regenerateRecoveryCodes(db: FactorDb, kind: FactorKind, id: string, code: string, nowMs = Date.now()): Promise<EnrolDone> {
  if (!looksLikeTotp(code)) return { ok: false, error: "Masukkan 6 angka dari aplikasi autentikator." };
  const t = table(kind);
  const [row] = await db.select({ enabled: t.totpEnabled }).from(t).where(eq(t.id, id)).limit(1);
  if (!row?.enabled) return { ok: false, error: "2FA belum aktif." };
  if (!(await consumeSecondFactor(db, kind, id, code, nowMs)).ok) return { ok: false, error: "Kode verifikasi salah." };
  const codes = generateRecoveryCodes();
  const wrote = await db
    .update(t)
    .set({ totpRecoveryHashes: codes.map((c) => hashRecoveryCode(c)!) })
    .where(and(eq(t.id, id), eq(t.totpEnabled, true)))
    .returning({ id: t.id });
  if (!wrote.length) return { ok: false, error: "2FA belum aktif." };
  return { ok: true, recoveryCodes: codes };
}

/** What a settings screen shows: on/off and how many recovery codes are left. Never the secret. */
export async function secondFactorStatus(db: FactorDb, kind: FactorKind, id: string): Promise<{ enabled: boolean; recoveryLeft: number }> {
  const t = table(kind);
  const [row] = await db
    .select({ enabled: t.totpEnabled, left: sql<number>`coalesce(cardinality(${t.totpRecoveryHashes}), 0)::int` })
    .from(t)
    .where(eq(t.id, id))
    .limit(1);
  return { enabled: !!row?.enabled, recoveryLeft: row?.left ?? 0 };
}
