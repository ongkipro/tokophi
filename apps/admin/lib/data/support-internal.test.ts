import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/tenant";

// 🔴 A PLATFORM INTERNAL NOTE NEVER REACHES A SELLER (SUPPORT-CENTER, 0142).
//
// RLS cannot hide a note: it carries the ticket's own store_id, so `tenant_isolation` lets it through.
// The Seller data layer filters `internal = false` itself, and this suite proves it on every Seller
// read that could leak one — the thread, the unread flag (list + bell) and the "Dibalas" timeline
// step. Real Postgres, under the tenant role, rolled back; the queries run through the same seams the
// pages use (`ticketDetailRows`, `ticketRows`, `unreadTicketCount`), never re-typed here.
const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle>;
type Db = typeof db;
let mod: typeof import("./support");

beforeAll(async () => {
  if (!URL) return;
  process.env.DATABASE_URL ??= URL;
  mod = await import("./support");
  client = postgres(URL, { max: 1 });
  db = drizzle(client, { casing: "snake_case" });
});
afterAll(async () => {
  if (client) await client.end();
});

class Rollback extends Error {}
async function inTxn(fn: (tx: Db) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await fn(tx as unknown as Db);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}
const rows = async (tx: Db, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as Record<string, unknown>[];
let seq = 0;
async function mkStore(tx: Db): Promise<string> {
  const a = await rows(tx, sql`insert into accounts (name) values ('Support Acc') returning id`);
  const s = await rows(tx, sql`insert into stores (account_id, name, slug) values (${a[0].id}, 'Support Store', ${"sup-" + ++seq}) returning id`);
  return s[0].id as string;
}
/** A ticket the Seller opened (and therefore read) an hour ago. */
async function mkTicket(tx: Db, storeId: string): Promise<string> {
  const t = await rows(tx, sql`
    insert into support_tickets (store_id, subject, status, category, created_at, last_message_at, merchant_seen_at, platform_seen_at)
    values (${storeId}, 'Ongkir tidak muncul', 'open', 'pengiriman', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour')
    returning id`);
  await msg(tx, t[0].id as string, storeId, "merchant", "Halo, ongkir kosong", false, "59 minutes");
  return t[0].id as string;
}
async function msg(tx: Db, ticketId: string, storeId: string, sender: string, body: string, internal: boolean, ago = "1 minute") {
  await rows(tx, sql`
    insert into support_messages (ticket_id, store_id, sender, body, internal, created_at)
    values (${ticketId}, ${storeId}, ${sender}, ${body}, ${internal}, now() - (${ago})::interval)`);
}
const asTenant = (tx: Db, storeId: string) =>
  tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`).then(() => tx.execute(sql`set local role tokophi_app`));
const T = (tx: Db) => tx as unknown as Tx;

suite("support: internal notes stay on the platform side (real Postgres, under RLS)", () => {
  it("an internal note is absent from the Seller thread, does not light unread, and is not a reply", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const id = await mkTicket(tx, storeId);
      await msg(tx, id, storeId, "platform", "RAHASIA: cek akun Mengantar-nya dulu", true);
      await asTenant(tx, storeId);

      const detail = await mod.ticketDetailRows(T(tx), id);
      expect(detail).not.toBeNull();
      expect(detail!.messages.map((m) => m.body)).toEqual(["Halo, ongkir kosong"]);
      expect(JSON.stringify(detail)).not.toContain("RAHASIA");
      expect(detail!.firstReplyAt).toBeNull(); // the timeline must not say "Dibalas"

      const list = await mod.ticketRows(T(tx));
      expect(list.find((t) => t.id === id)?.unread).toBe(false);
      expect(await mod.unreadTicketCount(T(tx))).toBe(0);
    });
  });

  it("a real platform reply IS visible and IS unread until the Seller opens the thread", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      const id = await mkTicket(tx, storeId);
      await msg(tx, id, storeId, "platform", "Sudah kami cek, silakan coba lagi", false);
      await asTenant(tx, storeId);

      const detail = await mod.ticketDetailRows(T(tx), id);
      expect(detail!.messages.map((m) => m.sender)).toEqual(["merchant", "platform"]);
      expect(detail!.firstReplyAt).not.toBeNull();
      expect((await mod.ticketRows(T(tx))).find((t) => t.id === id)?.unread).toBe(true);
      expect(await mod.unreadTicketCount(T(tx))).toBe(1);

      // Opening the thread stamps the Seller's side (what `markTicketSeen` writes).
      await tx.execute(sql`update support_tickets set merchant_seen_at = now() where id = ${id}`);
      expect(await mod.unreadTicketCount(T(tx))).toBe(0);
    });
  });

  it("another store's ticket stays invisible (RLS) even with an unread reply", async () => {
    await inTxn(async (tx) => {
      const mine = await mkStore(tx);
      const theirs = await mkStore(tx);
      const foreign = await mkTicket(tx, theirs);
      await msg(tx, foreign, theirs, "platform", "untuk toko lain", false);
      await asTenant(tx, mine);
      expect(await mod.ticketDetailRows(T(tx), foreign)).toBeNull();
      expect(await mod.unreadTicketCount(T(tx))).toBe(0);
    });
  });

  it("the CHECK constraints refuse an unknown category or priority", async () => {
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      await expect(
        tx.execute(sql`insert into support_tickets (store_id, subject, category) values (${storeId}, 'x', 'gosip')`),
      ).rejects.toThrow();
    });
    await inTxn(async (tx) => {
      const storeId = await mkStore(tx);
      await expect(
        tx.execute(sql`insert into support_tickets (store_id, subject, priority) values (${storeId}, 'x', 'super')`),
      ).rejects.toThrow();
    });
  });
});
