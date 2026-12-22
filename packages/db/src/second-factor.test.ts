import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { totpAt, generateTotpSecret } from "@tokophi/lib/totp";
import { isSealed, openTotpSecret, totpScope } from "@tokophi/lib/second-factor";
import {
  beginEnrolment,
  clearSecondFactor,
  confirmEnrolment,
  consumeSecondFactor,
  disableSecondFactor,
  regenerateRecoveryCodes,
  secondFactorStatus,
  SETTINGS_ATTEMPTS,
  type FactorDb,
} from "./second-factor";

// The 2FA rules against a REAL Postgres (0139 columns), because both rules that matter — no replay,
// single-use recovery codes — live in the WHERE of an UPDATE, which no unit test can see. Every case
// runs inside a transaction that is rolled back.

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: ReturnType<typeof postgres>;
let db: FactorDb;

beforeAll(() => {
  process.env.INTEGRATION_TOKEN_KEY = "test-key-for-second-factor-0139";
  if (!URL) return;
  client = postgres(URL, { max: 1, onnotice: () => {} });
  db = drizzle(client, { schema, casing: "snake_case" }) as unknown as FactorDb;
});
afterAll(async () => {
  await client?.end();
});

class Rollback extends Error {}
async function inTx(fn: (tx: FactorDb) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await fn(tx as unknown as FactorDb);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

const T0 = Date.UTC(2026, 11, 20, 4, 0, 0);
const email = () => `2fa-${Math.random().toString(36).slice(2)}@test.local`;

async function seller(tx: FactorDb): Promise<string> {
  const [u] = await tx.insert(schema.users).values({ email: email() }).returning({ id: schema.users.id });
  return u.id;
}
async function operator(tx: FactorDb): Promise<string> {
  const [a] = await tx.insert(schema.platformAdmins).values({ email: email(), role: "owner" }).returning({ id: schema.platformAdmins.id });
  return a.id;
}
/** Enrol and return the plaintext secret (opened from the row, as a phone would hold it). */
async function enrol(tx: FactorDb, kind: "seller" | "platform", id: string, at = T0) {
  const start = await beginEnrolment(tx, kind, id);
  if (!start.ok) throw new Error(start.error);
  const done = await confirmEnrolment(tx, kind, id, totpAt(start.secret, at), at);
  if (!done.ok) throw new Error(done.error);
  return { secret: start.secret, codes: done.recoveryCodes };
}

suite("second factor (0139)", () => {
  for (const kind of ["seller", "platform"] as const) {
    const make = kind === "seller" ? seller : operator;

    it(`${kind}: support reset removes the factor, its secret and its codes, once, for that row only`, () =>
      inTx(async (tx) => {
        const [id, other] = [await make(tx), await make(tx)];
        const { secret, codes } = await enrol(tx, kind, id);
        await enrol(tx, kind, other);
        expect(await clearSecondFactor(tx, kind, id)).toBe(true);
        expect(await secondFactorStatus(tx, kind, id)).toEqual({ enabled: false, recoveryLeft: 0 });
        expect((await consumeSecondFactor(tx, kind, id, codes[0], T0 + 60_000)).ok).toBe(false);
        expect((await consumeSecondFactor(tx, kind, id, totpAt(secret, T0 + 60_000), T0 + 60_000)).ok).toBe(false);
        expect((await secondFactorStatus(tx, kind, other)).enabled).toBe(true);
        expect(await clearSecondFactor(tx, kind, id)).toBe(false);
      }));

    it(`${kind}: stores the secret sealed, never in plaintext`, () =>
      inTx(async (tx) => {
        const id = await make(tx);
        const { secret } = await enrol(tx, kind, id);
        const t = kind === "seller" ? schema.users : schema.platformAdmins;
        const [row] = await tx.select({ s: t.totpSecret }).from(t).where(eq(t.id, id));
        expect(isSealed(row.s)).toBe(true);
        expect(row.s).not.toContain(secret);
        expect(openTotpSecret(row.s, totpScope(kind, id))).toBe(secret);
      }));

    it(`${kind}: the enrolment code cannot sign in, a newer code can, and only once`, () =>
      inTx(async (tx) => {
        const id = await make(tx);
        const { secret } = await enrol(tx, kind, id, T0);
        expect((await consumeSecondFactor(tx, kind, id, totpAt(secret, T0), T0)).ok).toBe(false);
        const next = T0 + 30000;
        expect(await consumeSecondFactor(tx, kind, id, totpAt(secret, next), next)).toEqual({ ok: true, via: "totp" });
        // Replay of the same code, still inside its ±1 window.
        expect((await consumeSecondFactor(tx, kind, id, totpAt(secret, next), next + 15000)).ok).toBe(false);
        // An OLDER code still inside the window is refused too: the step only moves forward.
        expect((await consumeSecondFactor(tx, kind, id, totpAt(secret, T0), next)).ok).toBe(false);
      }));

    it(`${kind}: a recovery code works once, and the count drops`, () =>
      inTx(async (tx) => {
        const id = await make(tx);
        const { codes } = await enrol(tx, kind, id);
        expect((await secondFactorStatus(tx, kind, id)).recoveryLeft).toBe(10);
        expect(await consumeSecondFactor(tx, kind, id, codes[3].toLowerCase(), T0)).toEqual({ ok: true, via: "recovery" });
        expect((await consumeSecondFactor(tx, kind, id, codes[3], T0)).ok).toBe(false);
        expect((await secondFactorStatus(tx, kind, id)).recoveryLeft).toBe(9);
      }));

    it(`${kind}: regenerating needs a TOTP code and replaces every old recovery code`, () =>
      inTx(async (tx) => {
        const id = await make(tx);
        const { secret, codes } = await enrol(tx, kind, id);
        expect((await regenerateRecoveryCodes(tx, kind, id, codes[0], T0 + 30000)).ok).toBe(false);
        const r = await regenerateRecoveryCodes(tx, kind, id, totpAt(secret, T0 + 30000), T0 + 30000);
        expect(r.ok).toBe(true);
        expect((await consumeSecondFactor(tx, kind, id, codes[1], T0)).ok).toBe(false);
        if (r.ok) expect((await consumeSecondFactor(tx, kind, id, r.recoveryCodes[0], T0)).ok).toBe(true);
      }));

    it(`${kind}: disabling needs a good code and wipes the factor`, () =>
      inTx(async (tx) => {
        const id = await make(tx);
        const { codes } = await enrol(tx, kind, id);
        expect((await disableSecondFactor(tx, kind, id, "000000", T0 + 30000)).ok).toBe(false);
        expect((await disableSecondFactor(tx, kind, id, codes[0], T0 + 30000)).ok).toBe(true);
        expect(await secondFactorStatus(tx, kind, id)).toEqual({ enabled: false, recoveryLeft: 0 });
      }));

    it(`${kind}: enrolment cannot restart while 2FA is on`, () =>
      inTx(async (tx) => {
        const id = await make(tx);
        await enrol(tx, kind, id);
        expect((await beginEnrolment(tx, kind, id)).ok).toBe(false);
      }));
  }

  it("a plaintext secret neither signs in nor confirms an enrolment (review 2026-12-20)", () =>
    inTx(async (tx) => {
      const id = await seller(tx);
      const secret = generateTotpSecret();
      await tx.update(schema.users).set({ totpSecret: secret, totpEnabled: true }).where(eq(schema.users.id, id));
      expect((await consumeSecondFactor(tx, "seller", id, totpAt(secret, T0), T0)).ok).toBe(false);
      const p = await seller(tx);
      await tx.update(schema.users).set({ totpSecret: secret, totpEnabled: false }).where(eq(schema.users.id, p));
      expect((await confirmEnrolment(tx, "seller", p, totpAt(secret, T0), T0)).ok).toBe(false);
    }));

  it("disable and regenerate stop after five code attempts per account", () =>
    inTx(async (tx) => {
      const id = await seller(tx);
      await enrol(tx, "seller", id);
      // `enrol` spent one attempt on its confirming code — the counter covers every code-checking setting.
      for (let i = 1; i < SETTINGS_ATTEMPTS; i++) {
        expect((await disableSecondFactor(tx, "seller", id, "000000", T0 + 60_000)).error).toBe("Kode verifikasi salah.");
      }
      expect((await disableSecondFactor(tx, "seller", id, "000000", T0 + 60_000)).error).toMatch(/Terlalu banyak/);
      expect((await regenerateRecoveryCodes(tx, "seller", id, "000000", T0 + 60_000)).ok).toBe(false);
    }));

  it("a secret sealed for one account does not open on another", () =>
    inTx(async (tx) => {
      const a = await seller(tx);
      const b = await seller(tx);
      const { secret } = await enrol(tx, "seller", a);
      const [row] = await tx.select({ s: schema.users.totpSecret }).from(schema.users).where(eq(schema.users.id, a));
      await tx.update(schema.users).set({ totpSecret: row.s, totpEnabled: true }).where(eq(schema.users.id, b));
      expect((await consumeSecondFactor(tx, "seller", b, totpAt(secret, T0 + 30000), T0 + 30000)).ok).toBe(false);
    }));
});
