// Super Admin → Akun Pembeli (G-06, ADR 0016) — real Postgres, every case rolled back. The claims are about what
// the BUYER experiences, so they are proven with apps/account's own sign-in and session code.
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAccount, createSession, loadSession, upsertAccountBySub } from "../../account/src/data/account";
import { listBuyerAccounts, setBuyerSuspended, type Db } from "./buyer-accounts";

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
async function buyer(tx: Db, name = "Sari") {
  const email = `buyer-sa-${Date.now()}-${++seq}@demo.local`;
  const signIn = () => upsertAccountBySub(tx, { sub: `dev:${email}`, email, name });
  return { id: (await signIn())!, email, signIn };
}
async function linkedStore(tx: Db, buyerId: string, status = "active") {
  const n = `${Date.now()}-${++seq}`;
  const [a] = await rows(tx, sql`insert into accounts (name) values ('SA buyer') returning id`);
  const [s] = await rows(tx, sql`insert into stores (account_id, name, slug) values (${a.id}, ${"Toko " + n}, ${"sa-buyer-" + n}) returning id, name, slug`);
  await tx.execute(sql`insert into buyer_store_links (buyer_id, store_id, status, consent_version) values (${buyerId}, ${s.id}, ${status}, 'test')`);
  return s as { id: string; name: string; slug: string };
}
const audit = async (tx: Db, id: string) => (await rows(tx, sql`select text from platform_activity where text like ${`Akun pembeli ${id.slice(0, 8)}%`}`)).map((r) => String(r.text));
const OP = "op@tokophi.test";

suite("setBuyerSuspended", () => {
  it("suspends: sign-in refused, every session dead, reason logged by id and never by email; restore lets them in again", async () => {
    await inTxn(async (tx) => {
      const a = await buyer(tx);
      const other = await buyer(tx);
      const sessions = [await createSession(tx, a.id, "hp"), await createSession(tx, a.id, "laptop")];
      const theirs = await createSession(tx, other.id, null);

      expect(await setBuyerSuspended(tx, a.id, true, "akun  dibajak", OP)).toEqual({ ok: true, suspended: true, revokedSessions: 2 });
      expect(await a.signIn()).toBeNull();
      for (const s of sessions) expect(await loadSession(tx, s)).toBeNull();
      expect(await loadSession(tx, theirs)).not.toBeNull(); // only the named account
      expect(await setBuyerSuspended(tx, a.id, true, "sekali lagi", OP)).toEqual({ ok: false, error: "Akun ini sudah dinonaktifkan." });
      expect(await audit(tx, a.id)).toEqual([`Akun pembeli ${a.id.slice(0, 8)} dinonaktifkan oleh ${OP}. Alasan: akun dibajak. 2 sesi dicabut`]);

      expect(await setBuyerSuspended(tx, a.id, false, undefined, OP)).toEqual({ ok: true, suspended: false, revokedSessions: 0 });
      expect(await a.signIn()).toBe(a.id);
      for (const s of sessions) expect(await loadSession(tx, s)).toBeNull(); // revoked stays revoked
      const lines = await audit(tx, a.id);
      expect(lines).toHaveLength(2);
      expect(lines.join()).not.toContain(a.email);
    });
  });

  it("no reason, a closed account, an unknown id and junk change nothing and log nothing", async () => {
    await inTxn(async (tx) => {
      const a = await buyer(tx);
      for (const r of [undefined, "", "  abc  ", 12345]) expect((await setBuyerSuspended(tx, a.id, true, r, OP)).ok).toBe(false);
      expect(await a.signIn()).toBe(a.id);
      expect(await closeAccount(tx, a.id)).toEqual({ ok: true });
      for (const on of [true, false]) expect(await setBuyerSuspended(tx, a.id, on, "alasan jelas", OP)).toEqual({ ok: false, error: "Akun ini sudah ditutup pemiliknya dan tidak bisa diubah." });
      expect(await audit(tx, a.id)).toEqual([]);
      for (const id of ["00000000-0000-4000-8000-00000000abcd", "bukan-uuid"]) expect((await setBuyerSuspended(tx, id, true, "alasan jelas", OP)).ok).toBe(false);
    });
  });
});

suite("listBuyerAccounts", () => {
  it("finds by email, name, id or linked store; filters by status; lists active links only; wildcards are literal", async () => {
    await inTxn(async (tx) => {
      const a = await buyer(tx, `Sekar ${Date.now()}`);
      const linked = await linkedStore(tx, a.id);
      const unlinked = await linkedStore(tx, a.id, "revoked");
      await createSession(tx, a.id, null);
      const ids = async (q?: string, s?: Parameters<typeof listBuyerAccounts>[2]) => (await listBuyerAccounts(tx, q, s)).rows.map((r) => r.id);

      const [row] = (await listBuyerAccounts(tx, a.email.toUpperCase())).rows;
      expect(row).toMatchObject({ id: a.id, email: a.email, status: "active", liveSessions: 1, savedOrders: 0, stores: [{ id: linked.id, name: linked.name }] });
      for (const q of [row.name!, linked.name, linked.slug, a.id, a.id.slice(0, 8)]) expect(await ids(q), q).toContain(a.id);
      expect(await ids(unlinked.name)).not.toContain(a.id);
      expect(await ids("%")).not.toContain(a.id);
      expect(await ids(a.email, "suspended")).toEqual([]);
      await setBuyerSuspended(tx, a.id, true, "alasan jelas", OP);
      expect(await ids(a.email, "suspended")).toEqual([a.id]);
      expect(await ids(a.email, "active")).toEqual([]);
    });
  });
});
