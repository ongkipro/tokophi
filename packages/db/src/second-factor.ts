import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { platformAdmins, users } from "./schema";
import { generateTotpSecret, matchTotpStep } from "@tokophi/lib/totp";
import { rateLimit } from "@tokophi/lib/cache";
import {
  canSealTotpSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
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

/**
 * A failed query must not carry this module's parameters into a log: drizzle puts the bound values
 * (a sealed secret, recovery hashes) into the error it throws, and Next prints whatever reaches it.
 * Only the operation name and the Postgres error code leave this file.
 */
async function quiet<T>(op: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const err = e as { code?: unknown; cause?: { code?: unknown } };
    console.error(`[second-factor] ${op} failed`, String(err?.cause?.code ?? err?.code ?? "unknown"));
    throw new Error(`second-factor ${op} failed`);
  }
}

/**
 * Settings actions that verify a code (disable, regenerate) are a guessing surface for whoever holds
 * a session — the sign-in limiter never sees them. Five attempts per account per 15 minutes; a
 * person with the phone in hand needs one. In-process, like every limiter here (BACKLOG).
 */
export const SETTINGS_ATTEMPTS = 5;
const SETTINGS_WINDOW_MS = 15 * 60_000;
const TOO_MANY = "Terlalu banyak percobaan kode. Coba lagi dalam 15 menit.";
const settingsAllowed = (kind: FactorKind, id: string) => rateLimit(`2fa-settings:${kind}:${id}`, SETTINGS_ATTEMPTS, SETTINGS_WINDOW_MS).ok;

export async function consumeSecondFactor(
  db: FactorDb,
  kind: FactorKind,
  id: string,
  code: string,
  nowMs = Date.now(),
): Promise<FactorResult> {
  return quiet("consume", () => consume(db, kind, id, code, nowMs));
}

async function consume(db: FactorDb, kind: FactorKind, id: string, code: string, nowMs: number): Promise<FactorResult> {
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
      .set({ totpLastStep: step })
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
  return quiet("begin", () => begin(db, kind, id));
}

async function begin(db: FactorDb, kind: FactorKind, id: string): Promise<EnrolStart> {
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
  if (!settingsAllowed(kind, id)) return { ok: false, error: TOO_MANY };
  return quiet("confirm", () => confirm(db, kind, id, code, nowMs));
}

async function confirm(db: FactorDb, kind: FactorKind, id: string, code: string, nowMs: number): Promise<EnrolDone> {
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

/**
 * Turns 2FA off. Needs a good code (TOTP or recovery) while it is on; a pending setup needs its TOTP.
 *
 * 🔴 ONE transaction, the row locked FOR UPDATE before anything is checked (review 2026-12-20). The
 * first cut verified, then re-read the row and bound the wipe to whatever secret it found — so an
 * enrolment that landed between the two reads was wiped without its code ever being proved. With the
 * lock, the factor that is verified is the factor that is removed; a concurrent enrolment waits.
 */
export async function disableSecondFactor(db: FactorDb, kind: FactorKind, id: string, code: string, nowMs = Date.now()): Promise<{ ok: boolean; error?: string }> {
  if (!settingsAllowed(kind, id)) return { ok: false, error: TOO_MANY };
  const t = table(kind);
  return quiet("disable", () =>
    db.transaction(async (tx) => {
      const [row] = await tx.select({ secret: t.totpSecret, enabled: t.totpEnabled }).from(t).where(eq(t.id, id)).limit(1).for("update");
      if (!row) return { ok: false, error: "Kode verifikasi salah." };
      if (row.secret || row.enabled) {
        const good = row.enabled
          ? (await consume(tx as unknown as FactorDb, kind, id, code, nowMs)).ok
          : (() => {
              const s = openTotpSecret(row.secret, totpScope(kind, id));
              return !!s && matchTotpStep(s, code, nowMs) !== null;
            })();
        if (!good) return { ok: false, error: "Kode verifikasi salah." };
      }
      await tx.update(t).set({ totpEnabled: false, totpSecret: null, totpLastStep: null, totpRecoveryHashes: [] }).where(eq(t.id, id));
      return { ok: true };
    }),
  );
}

/**
 * Support's way out for someone who lost the authenticator AND the recovery codes: removes the factor without a
 * code. The CALLER is the gate (owner-rank operator, never their own row) and must audit it in the same
 * transaction. False = there was nothing to remove.
 */
export async function clearSecondFactor(db: FactorDb, kind: FactorKind, id: string): Promise<boolean> {
  const t = table(kind);
  return quiet("clear", async () => {
    const off = await db
      .update(t)
      .set({ totpEnabled: false, totpSecret: null, totpLastStep: null, totpRecoveryHashes: [] })
      .where(and(eq(t.id, id), eq(t.totpEnabled, true)))
      .returning({ id: t.id });
    return off.length > 0;
  });
}

/** A new set of recovery codes, replacing the old ones. Needs a TOTP code (not a recovery code). Same lock as disable. */
export async function regenerateRecoveryCodes(db: FactorDb, kind: FactorKind, id: string, code: string, nowMs = Date.now()): Promise<EnrolDone> {
  if (!looksLikeTotp(code)) return { ok: false, error: "Masukkan 6 angka dari aplikasi autentikator." };
  if (!settingsAllowed(kind, id)) return { ok: false, error: TOO_MANY };
  const t = table(kind);
  return quiet("regenerate", () =>
    db.transaction(async (tx): Promise<EnrolDone> => {
      const [row] = await tx.select({ enabled: t.totpEnabled }).from(t).where(eq(t.id, id)).limit(1).for("update");
      if (!row?.enabled) return { ok: false, error: "2FA belum aktif." };
      if (!(await consume(tx as unknown as FactorDb, kind, id, code, nowMs)).ok) return { ok: false, error: "Kode verifikasi salah." };
      const codes = generateRecoveryCodes();
      await tx.update(t).set({ totpRecoveryHashes: codes.map((c) => hashRecoveryCode(c)!) }).where(eq(t.id, id));
      return { ok: true, recoveryCodes: codes };
    }),
  );
}

/** What a settings screen shows: on/off and how many recovery codes are left. Never the secret. */
export async function secondFactorStatus(db: FactorDb, kind: FactorKind, id: string): Promise<{ enabled: boolean; recoveryLeft: number }> {
  return quiet("status", () => status(db, kind, id));
}

async function status(db: FactorDb, kind: FactorKind, id: string): Promise<{ enabled: boolean; recoveryLeft: number }> {
  const t = table(kind);
  const [row] = await db
    .select({ enabled: t.totpEnabled, left: sql<number>`coalesce(cardinality(${t.totpRecoveryHashes}), 0)::int` })
    .from(t)
    .where(eq(t.id, id))
    .limit(1);
  return { enabled: !!row?.enabled, recoveryLeft: row?.left ?? 0 };
}
