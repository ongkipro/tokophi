import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { FactorDb } from "@tokophi/db/second-factor";
import { LINK_RETENTION_DAYS, purgeExpiredLinks } from "./link-retention";

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: ReturnType<typeof postgres>;
let db: FactorDb;
beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 1, onnotice: () => {} });
  db = drizzle(client) as unknown as FactorDb;
});
afterAll(async () => void (await client?.end()));

class Rollback extends Error {}

suite("one-time link retention", () => {
  it("drops links expired over a month ago and keeps live and recent ones", async () => {
    await db
      .transaction(async (tx) => {
        const run = (q: string) => tx.execute(q) as unknown as Promise<{ id: string; token_hash: string }[]>;
        const [u] = await run(`insert into users (email) values ('keep-${Date.now()}@test.local') returning id`);
        const add = (h: string, when: string) => run(`insert into user_password_resets (user_id, token_hash, expires_at) values ('${u.id}', '${h}', now() + interval '${when}')`);
        await add("live", "30 minutes");
        await add("recent", `-${LINK_RETENTION_DAYS - 1} days`);
        await add("old", `-${LINK_RETENTION_DAYS + 1} days`);
        expect(await purgeExpiredLinks(tx as unknown as FactorDb)).toBeGreaterThanOrEqual(1);
        const left = await run(`select id, token_hash from user_password_resets where user_id = '${u.id}'`);
        expect(left.map((r) => r.token_hash).sort()).toEqual(["live", "recent"]);
        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });
  });
});
