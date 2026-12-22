import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import type { Db } from "./auth";
import * as auth from "./auth";
import { requestReset, resetEmail } from "../lib/password-reset";

// AFFILIATE-PW-RESET (0136) against real Postgres, every case rolled back. The claims: a link works ONCE,
// expires, dies when a newer one is asked for, revokes every session, never exists for a disabled account,
// and the request door answers the same whether or not the address has an account.
const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: Db;
beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 1, onnotice: () => {} });
  db = drizzle(client, { casing: "snake_case" }) as unknown as Db;
});
afterAll(async () => {
  await client?.end();
});
const ROLLBACK = Symbol("rollback");
async function inTxn(fn: (tx: Db) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await fn(tx as unknown as Db);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
}
const rows = async (tx: Db, q: SQL) => (await tx.execute(q)) as unknown as Record<string, unknown>[];
let seq = 0;
async function account(tx: Db) {
  const email = `reset-${Date.now()}-${++seq}@demo.local`;
  const r = await auth.signUp(tx, { name: "Rina", email, phone: `0813${String(++seq).padStart(8, "0")}`, password: "lama-123456" });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return { id: r.accountId, email };
}

suite("affiliate password reset by email", () => {
  it("a link sets the password ONCE and signs out every device", async () => {
    await inTxn(async (tx) => {
      const a = await account(tx);
      await auth.createSession(tx, a.id, "ua1");
      await auth.createSession(tx, a.id, "ua2");
      const m = await auth.requestPasswordReset(tx, a.email.toUpperCase());
      expect(m).not.toBeNull();
      const [stored] = await rows(tx, sql`select token_hash from affiliate_password_resets where account_id = ${a.id}`);
      expect(stored.token_hash).not.toBe(m!.token); // only the hash is stored
      expect(await auth.resetTokenLive(tx, m!.token)).toBe(true);
      expect(await auth.resetPassword(tx, m!.token, "pendek")).toMatchObject({ ok: false, field: "next" });
      expect(await auth.resetTokenLive(tx, m!.token)).toBe(true); // a bad password does not spend the link
      expect(await auth.resetPassword(tx, m!.token, "baru-123456")).toMatchObject({ ok: true });
      expect(await auth.checkCredentials(tx, a.email, "baru-123456")).toBe(a.id);
      expect(await auth.checkCredentials(tx, a.email, "lama-123456")).toBeNull();
      const [live] = await rows(tx, sql`select count(*)::int n from affiliate_sessions where account_id = ${a.id} and revoked_at is null`);
      expect(live.n).toBe(0);
      expect(await auth.resetPassword(tx, m!.token, "lagi-123456")).toMatchObject({ ok: false, field: "link" });
    });
  });

  it("an expired link, a superseded link and junk are all refused", async () => {
    await inTxn(async (tx) => {
      const a = await account(tx);
      const first = await auth.requestPasswordReset(tx, a.email);
      const second = await auth.requestPasswordReset(tx, a.email);
      expect(await auth.resetPassword(tx, first!.token, "baru-123456")).toMatchObject({ ok: false, field: "link" });
      await tx.execute(sql`update affiliate_password_resets set expires_at = now() - interval '1 minute' where account_id = ${a.id} and used_at is null`);
      expect(await auth.resetTokenLive(tx, second!.token)).toBe(false);
      expect(await auth.resetPassword(tx, second!.token, "baru-123456")).toMatchObject({ ok: false, field: "link" });
      expect(await auth.resetPassword(tx, "x".repeat(43), "baru-123456")).toMatchObject({ ok: false, field: "link" });
      expect(await auth.resetPassword(tx, "' or 1=1 --", "baru-123456")).toMatchObject({ ok: false, field: "link" });
    });
  });

  it("no link for an unknown or disabled account; a link dies if the account is disabled before use", async () => {
    await inTxn(async (tx) => {
      expect(await auth.requestPasswordReset(tx, "tidak-ada@demo.local")).toBeNull();
      const a = await account(tx);
      const m = await auth.requestPasswordReset(tx, a.email);
      await tx.execute(sql`update affiliate_accounts set disabled_at = now() where id = ${a.id}`);
      expect(await auth.requestPasswordReset(tx, a.email)).toBeNull();
      expect(await auth.resetTokenLive(tx, m!.token)).toBe(false);
      expect(await auth.resetPassword(tx, m!.token, "baru-123456")).toMatchObject({ ok: false, field: "link" });
      expect(await auth.checkCredentials(tx, a.email, "baru-123456")).toBeNull();
    });
  });

  it("the request door answers the same for a known and an unknown address, and mails only the known one", async () => {
    const env = { ...process.env };
    process.env.CF_EMAIL_ACCOUNT_ID = "ca58f2ac62b7c66e46e6ce654f585034";
    process.env.CF_EMAIL_TOKEN = "test";
    try {
      await inTxn(async (tx) => {
        const a = await account(tx);
        const sent: string[] = [];
        const send = async (m: { to: string; text: string }) => {
          sent.push(m.to);
          expect(m.text).toContain("https://affiliate.example/atur-sandi#t=");
          return { ok: true as const };
        };
        const jobs: (() => Promise<void>)[] = [];
        const later = (w: () => Promise<void>) => void jobs.push(w);
        const known = await requestReset(tx, { ip: `ip-${seq}`, email: a.email, origin: "https://affiliate.example" }, send, later);
        const unknown = await requestReset(tx, { ip: `ip-${seq}`, email: "nobody-x@demo.local", origin: "https://affiliate.example" }, send, later);
        expect(sent).toEqual([]); // answered before any lookup
        for (const w of jobs) await w();
        expect(known).toEqual({ ok: true });
        expect(unknown).toEqual(known);
        expect(sent).toEqual([a.email]);
      });
    } finally {
      process.env = env;
    }
  });
});

describe("reset email content", () => {
  it("names the expiry, carries the link in both halves, and escapes the name", () => {
    const m = resetEmail({ to: "a@b.co", name: "<Rina>", link: "https://affiliate.tokophi.com/atur-sandi#t=abc" });
    expect(m.text).toContain("30 menit");
    expect(m.text).toContain("https://affiliate.tokophi.com/atur-sandi#t=abc");
    expect(m.html).toContain("https://affiliate.tokophi.com/atur-sandi#t=abc");
    expect(m.html).not.toContain("<Rina>");
  });
});
