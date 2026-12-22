import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";

vi.mock("server-only", () => ({}));
import type { Tx } from "@/lib/tenant";
import type { SegmentRule } from "@/lib/segment-rule";
import { customerListRows } from "./customers";
import { countSegment, segmentRows, segmentWhere } from "./segments";

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: ReturnType<typeof drizzle>;
beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 1, onnotice: () => {} });
  db = drizzle(client, { casing: "snake_case" });
});
afterAll(async () => { await client?.end(); });

const ROLLBACK = Symbol("rollback");
suite("segment members are counted from the rule (G-20)", () => {
  it("count and list agree, as the restricted role, for this store only", async () => {
    try {
      await db.transaction(async (t) => {
        const tx = t as unknown as Tx;
        const one = async (q: SQL) => String(((await tx.execute(q)) as unknown as { id: string }[])[0]!.id);
        const acc = await one(sql`insert into accounts (name) values ('T') returning id`);
        const u = `${Date.now()}`;
        const stores = [
          await one(sql`insert into stores (account_id, name, slug) values (${acc}, 'A', ${"sg-a" + u}) returning id`),
          await one(sql`insert into stores (account_id, name, slug) values (${acc}, 'B', ${"sg-b" + u}) returning id`),
        ];
        let n = 0;
        // name, city, [days ago, total, status][]
        const people: [string, string, [number, number, string][]][] = [
          ["Ani", "Kota Bandung", [[5, 100_000, "selesai"], [40, 200_000, "selesai"]]],
          ["Budi", "Surabaya", [[90, 900_000, "selesai"]]],
          ["Cici", "Kab. Bandung", [[3, 500_000, "batal"]]], // cancelled = never bought
          ["Dedi", "100% Solo", []],
        ];
        for (const storeId of stores)
          for (const [name, city, orders] of people) {
            // The stored seed columns lie on purpose: nothing may read them.
            const id = await one(sql`insert into customers (store_id, name, city, phone, orders_count, total_spent_idr) values (${storeId}, ${name}, ${city}, ${"62" + u + ++n}, 99, 99000000) returning id`);
            for (const [days, total, status] of orders)
              await tx.execute(sql`insert into orders (store_id, customer_id, number, status, total_idr, placed_at) values (${storeId}, ${id}, ${"SG" + u + ++n}, ${status}::order_status, ${total}, now() - make_interval(days => ${days}::int))`);
          }
        await tx.execute(sql`insert into customer_segments (store_id, name, rule, member_count) values
          (${stores[0]}, 'Berulang', ${JSON.stringify({ minOrders: 2 })}::jsonb, 1204), (${stores[0]}, 'Catatan', null, 1204), (${stores[1]}, 'Lain', null, 0)`);
        await tx.execute(sql`select set_config('app.store_id', ${stores[0]}, true)`);
        await tx.execute(sql`set local role tokophi_app`);

        const cases: [SegmentRule, string[]][] = [
          [{ minOrders: 2 }, ["Ani"]],
          [{ minOrders: 1, maxOrders: 1 }, ["Budi"]],
          [{ maxOrders: 0 }, ["Cici", "Dedi"]],
          [{ minSpent: 300_000 }, ["Ani", "Budi"]],
          [{ activeDays: 30 }, ["Ani"]],
          [{ idleDays: 60 }, ["Budi"]],
          [{ activeDays: 100, idleDays: 60 }, ["Budi"]],
          [{ city: "bandung" }, ["Ani", "Cici"]],
          [{ city: "%" }, ["Dedi"]], // typed literally, not a wildcard
          [{ city: "bandung", minOrders: 1 }, ["Ani"]],
        ];
        for (const [rule, names] of cases) {
          const list = await customerListRows(tx, { where: segmentWhere(rule) });
          expect(list.map((c) => c.name).sort(), JSON.stringify(rule)).toEqual(names);
          expect(await countSegment(tx, stores[0]!, rule), JSON.stringify(rule)).toBe(names.length);
        }
        expect((await segmentRows(tx, stores[0]!)).map((s) => [s.name, s.members])).toEqual([["Berulang", 1], ["Catatan", null]]);
        throw ROLLBACK;
      });
    } catch (e) { if (e !== ROLLBACK) throw e; }
  });
});
