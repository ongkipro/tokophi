// SELLER-PW-RESET (0145) against real Postgres, every case rolled back; plus the wiring that no DB can see.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { codeOnly } from "../../../test/source-code";
import { hashPassword, tempPassword, verifyPassword } from "@tokophi/lib/password";

vi.mock("server-only", () => ({}));
import { mintReset, resetMail, resetOrigin, resetTokenLive, spendReset, type Db } from "./password-reset";

const URL_ = process.env.TEST_DATABASE_URL;
const suite = URL_ ? describe : describe.skip;
let client: Sql;
let db: Db;
beforeAll(() => {
  if (!URL_) return;
  client = postgres(URL_, { max: 1, onnotice: () => {} });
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
async function user(tx: Db, opts: { google?: boolean } = {}) {
  const email = `seller-reset-${Date.now()}-${++seq}@demo.local`;
  const hash = opts.google ? null : hashPassword(tempPassword());
  const [u] = await rows(tx, sql`insert into users (email, name, password_hash) values (${email}, 'Rina', ${hash}) returning id`);
  return { id: String(u.id), email, hash };
}
const hashOf = async (tx: Db, id: string) => (await rows(tx, sql`select password_hash h, password_changed_at c from users where id = ${id}`))[0] as { h: string; c: unknown };
const link = async (tx: Db, email: string) => {
  const m = await mintReset(tx, email);
  if (m?.kind !== "link") throw new Error("expected a link");
  return m.token;
};

suite("Seller password reset by email", () => {
  it("a link sets the password ONCE, stamps the revocation clock and stores only the hash", async () => {
    await inTxn(async (tx) => {
      const u = await user(tx);
      const t = await link(tx, ` ${u.email.toUpperCase()} `);
      const [stored] = await rows(tx, sql`select token_hash from user_password_resets where user_id = ${u.id}`);
      expect(stored.token_hash).not.toBe(t);
      expect(await resetTokenLive(tx, t)).toBe(true);
      expect(await spendReset(tx, t, "pendek")).toMatchObject({ ok: false, field: "next" });
      expect(await resetTokenLive(tx, t)).toBe(true); // a refused password does not spend the link
      expect(await spendReset(tx, t, "baru-123456")).toMatchObject({ ok: true, email: u.email });
      const after = await hashOf(tx, u.id);
      expect(verifyPassword("baru-123456", after.h)).toBe(true);
      expect(after.c).not.toBeNull(); // 0087: every older session is refused from here
      expect(await spendReset(tx, t, "lagi-123456")).toMatchObject({ ok: false, field: "link" });
      expect(verifyPassword("baru-123456", (await hashOf(tx, u.id)).h)).toBe(true);
    });
  });

  it("expired, superseded and junk links are refused and change nothing", async () => {
    await inTxn(async (tx) => {
      const u = await user(tx);
      const first = await link(tx, u.email);
      const second = await link(tx, u.email);
      expect(await spendReset(tx, first, "baru-123456")).toMatchObject({ ok: false, field: "link" });
      await tx.execute(sql`update user_password_resets set expires_at = now() - interval '1 minute' where user_id = ${u.id} and used_at is null`);
      expect(await resetTokenLive(tx, second)).toBe(false);
      for (const t of [second, "x".repeat(43), "' or 1=1 --", null, undefined]) {
        expect(await spendReset(tx, t, "baru-123456")).toMatchObject({ ok: false, field: "link" });
      }
      expect((await hashOf(tx, u.id)).h).toBe(u.hash);
    });
  });

  it("a link issued before the password was changed some other way is dead", async () => {
    await inTxn(async (tx) => {
      const u = await user(tx);
      const t = await link(tx, u.email);
      await tx.execute(sql`update user_password_resets set created_at = now() - interval '5 minutes' where user_id = ${u.id}`);
      const chosen = hashPassword(tempPassword());
      await tx.execute(sql`update users set password_hash = ${chosen} where id = ${u.id}`);
      expect(await resetTokenLive(tx, t)).toBe(false);
      expect(await spendReset(tx, t, "baru-123456")).toMatchObject({ ok: false, field: "link" });
      expect((await hashOf(tx, u.id)).h).toBe(chosen);
    });
  });

  it("no link for an unknown address; a Google account is told how to sign in, never given a password", async () => {
    await inTxn(async (tx) => {
      expect(await mintReset(tx, "tidak-ada@demo.local")).toBeNull();
      const g = await user(tx, { google: true });
      const m = await mintReset(tx, g.email);
      expect(m).toMatchObject({ kind: "google" });
      expect(await rows(tx, sql`select 1 from user_password_resets where user_id = ${g.id}`)).toHaveLength(0);
      expect(resetMail(m!, "https://app.example").text).not.toMatch(/atur-sandi/);
    });
  });

  it("the restricted role sees no reset rows", async () => {
    await inTxn(async (tx) => {
      const u = await user(tx);
      await link(tx, u.email);
      await tx.execute(sql`set local role tokophi_app`);
      const seen = await rows(tx, sql`select count(*)::int n from user_password_resets`).catch((e) => String(e.cause ?? e));
      if (typeof seen === "string") expect(seen).toMatch(/permission denied/);
      else expect(seen[0].n).toBe(0);
    });
  });
});

suite("Seller password reset under real concurrency", () => {
  it("one link is spent once, and a new request racing it never deadlocks", async () => {
    const c = postgres(URL_!, { max: 8, onnotice: () => {} });
    const pool = drizzle(c, { casing: "snake_case" }) as unknown as Db;
    const email = `seller-race-${Date.now()}@demo.local`;
    await c`insert into users (email, name, password_hash) values (${email}, 'Race', ${hashPassword(tempPassword())})`;
    try {
      const m = await mintReset(pool, email);
      if (m?.kind !== "link") throw new Error("expected a link");
      const won = (await Promise.all(Array.from({ length: 6 }, (_, i) => spendReset(pool, m.token, `balap-12345${i}`)))).filter((r) => r.ok);
      expect(won).toHaveLength(1);
      for (let i = 0; i < 6; i++) {
        const n = await mintReset(pool, email);
        if (n?.kind !== "link") throw new Error("expected a link");
        // Rejects with 40P01 if the two take their locks in opposite orders.
        await Promise.all([spendReset(pool, n.token, "balap-1234567"), mintReset(pool, email), spendReset(pool, n.token, "balap-7654321")]);
      }
    } finally {
      await c`delete from users where email = ${email}`;
      await c.end();
    }
  });
});

describe("Seller password reset wiring", () => {
  const read = (p: string) => codeOnly(readFileSync(join(__dirname, "..", p), "utf8"));

  it("the link's origin comes from ADMIN_URL only; anything unusable switches the feature off", () => {
    expect(resetOrigin({ ADMIN_URL: "https://app.example" })).toBe("https://app.example");
    for (const v of [undefined, "", "app.example", "http://app.example", "https://app.example/x"]) expect(resetOrigin({ ADMIN_URL: v })).toBeNull();
    expect(resetMail({ kind: "link", token: "a".repeat(43), email: "a@b.id", name: null }, "https://app.example").text).toContain(`https://app.example/atur-sandi#t=${"a".repeat(43)}`);
  });

  // Doing the lookup before answering would tell a known address from an unknown one by response time.
  const defersLookup = (src: string) => /\bafter\s*\(\s*async\s*\(\s*\)\s*=>\s*\{[\s\S]*?\bmintReset\s*\([\s\S]*?\breturn\s*\{\s*sentTo\b/.test(src) && (src.match(/\bmintReset\s*\(/g) ?? []).length === 1;
  it("the account lookup runs after the response", () => {
    const src = read("lib/actions/password-reset.ts");
    expect(defersLookup(src)).toBe(true);
    expect(defersLookup(src.replace(/\bafter\s*\(/, "await now("))).toBe(false);
  });

  it("the token never reaches a server in a URL", () => {
    expect(read("app/atur-sandi/page.tsx")).not.toMatch(/searchParams/);
    expect(read("app/atur-sandi/set-form.tsx")).toMatch(/replaceState/);
    expect(read("middleware.ts")).toMatch(/"Referrer-Policy"\s*,\s*"strict-origin"/);
  });

  it("middleware opens exactly the two reset pages, by exact match", () => {
    const src = read("middleware.ts");
    expect(src).toMatch(/pathname\s*===\s*"\/lupa-sandi"\s*\|\|\s*pathname\s*===\s*"\/atur-sandi"/);
    expect(src).not.toMatch(/startsWith\(\s*"\/(lupa|atur)-sandi/);
  });
});
