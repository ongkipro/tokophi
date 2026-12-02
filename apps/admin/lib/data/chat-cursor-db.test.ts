import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { getMessagesSince, getThreads } from "./chat";

// O-25 (UI-REVIEW-1116): Postgres `timestamptz` has microsecond precision while JS Date.toISOString
// truncates to milliseconds. Polling with the cursor returned by `getMessagesSince` / `getThreads`
// MUST return 0 rows when nothing newer exists — even when `created_at` has non-zero microseconds —
// and MUST return a message written 1 microsecond later.

const h = vi.hoisted(() => ({
  storeId: "",
  tenant: null as unknown as <T>(fn: (db: PostgresJsDatabase) => Promise<T>) => Promise<T>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({ schema: await import("@tokophi/db/schema") }));
vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ storeId: h.storeId, userId: "00000000-0000-4000-8000-000000000001", role: "owner" }),
}));
vi.mock("@/lib/tenant", () => ({
  withCurrentTenant: <T>(fn: (db: PostgresJsDatabase) => Promise<T>) => h.tenant(fn),
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let accountId: string;
let convId: string;
let visitorId: string;

suite("O-25 Obrolan microsecond poll cursor (real Postgres)", () => {
  beforeAll(async () => {
    client = postgres(URL!, { max: 2 });
    const db = drizzle(client, { casing: "snake_case" });
    accountId = randomUUID();
    h.storeId = randomUUID();
    visitorId = randomUUID();
    convId = randomUUID();

    h.tenant = async <T>(fn: (d: PostgresJsDatabase) => Promise<T>): Promise<T> =>
      db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.store_id', ${h.storeId}, true)`);
        await tx.execute(sql`set local role tokophi_app`);
        return fn(tx as unknown as PostgresJsDatabase);
      });

    const slug = `chat-us-${h.storeId.slice(0, 8)}`;
    await client`insert into accounts (id, name) values (${accountId}::uuid, 'Chat Microsecond Account')`;
    await client`insert into stores (id, account_id, slug, name) values (${h.storeId}::uuid, ${accountId}::uuid, ${slug}, 'Chat Microsecond Test')`;
    await client`insert into chat_visitors (id, store_id, name) values (${visitorId}::uuid, ${h.storeId}::uuid, 'Pembeli Uji')`;
    await client`
      insert into conversations (id, store_id, visitor_id, last_message_at, last_message_body)
      values (${convId}::uuid, ${h.storeId}::uuid, ${visitorId}::uuid, '2026-12-02T07:10:11.123456Z'::timestamptz, 'Halo pertama')
    `;
    await client`
      insert into conversation_messages (id, conversation_id, store_id, sender, body, created_at)
      values (${randomUUID()}::uuid, ${convId}::uuid, ${h.storeId}::uuid, 'customer', 'Halo pertama', '2026-12-02T07:10:11.123456Z'::timestamptz)
    `;
  });

  afterAll(async () => {
    if (!client) return;
    await client`delete from conversation_messages where store_id = ${h.storeId}::uuid`;
    await client`delete from conversations where store_id = ${h.storeId}::uuid`;
    await client`delete from chat_visitors where store_id = ${h.storeId}::uuid`;
    await client`delete from stores where id = ${h.storeId}::uuid`;
    await client`delete from accounts where id = ${accountId}::uuid`;
    await client.end({ timeout: 2 });
  });

  it("does not re-fetch the last message or newest thread when timestamps have non-zero microseconds", async () => {
    const initial = await getMessagesSince(convId, null);
    expect(initial).toHaveLength(1);
    expect(initial[0].createdAt).toBe("2026-12-02T07:10:11.123456Z");

    const cursor = `${initial[0].createdAt},${initial[0].id}`;
    const next = await getMessagesSince(convId, cursor);
    expect(next).toEqual([]);

    const threads = await getThreads();
    expect(threads).toHaveLength(1);
    expect(threads[0].lastMessageAt).toBe("2026-12-02T07:10:11.123456Z");
    expect(await getThreads(threads[0].lastMessageAt)).toEqual([]);

    // A message written 1 microsecond later MUST be returned.
    const msg2Id = randomUUID();
    await client`
      insert into conversation_messages (id, conversation_id, store_id, sender, body, created_at)
      values (${msg2Id}::uuid, ${convId}::uuid, ${h.storeId}::uuid, 'merchant', 'Halo balasan', '2026-12-02T07:10:11.123457Z'::timestamptz)
    `;
    const delta = await getMessagesSince(convId, cursor);
    expect(delta).toHaveLength(1);
    expect(delta[0].id).toBe(msg2Id);
    expect(delta[0].createdAt).toBe("2026-12-02T07:10:11.123457Z");
  });
});
