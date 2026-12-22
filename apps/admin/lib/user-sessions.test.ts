import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { codeOnly } from "../../../test/source-code";

// 0150 — a Seller session is a ROW, and ending a device ends it for real. Against real Postgres: the claim is
// what `getSession` answers for a copy of the cookie, not what the action reports.
const h = vi.hoisted(() => ({ db: null as unknown as PostgresJsDatabase, cookie: "", ua: "Mozilla/5.0 (Windows NT 10.0) Chrome/143.0 Safari/537.36" }));
vi.mock("@tokophi/db", async () => ({ get db() { return h.db; }, schema: await import("../../../packages/db/src/schema") }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (h.cookie ? { value: h.cookie } : undefined), set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ "user-agent": h.ua, "cf-connecting-ip": "203.0.113.7", "cf-ipcountry": "ID" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { getSession, signSession, type Session } from "./auth";
import { endCurrentSession, renewSession, startSession } from "./session-store";
import { endDevice, endOtherDevices } from "./actions/sessions";
import { getMySessions } from "./data/sessions";
import { purgeOldSessions, SESSION_RETENTION_DAYS } from "./link-retention";
import type { FactorDb } from "@tokophi/db/second-factor";

describe("one mint", () => {
  it("nothing but the session store and the impersonation exchange signs a session", () => {
    const root = join(__dirname, "..");
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|^(node_modules|\.next)\//.test(f));
    const signers = files.filter((f) => /\bsignSession\s*\(/.test(codeOnly(readFileSync(join(root, f), "utf8")))).sort();
    expect(signers).toEqual(["app/impersonate/route.ts", "lib/auth.ts", "lib/session-store.ts"]);
  });
});

const URL = process.env.TEST_DATABASE_URL;
(URL ? describe : describe.skip)("connected devices", () => {
  let c: Sql;
  let me: Session, other: Session;
  const run = Date.now();
  const as = async (token: string) => ((h.cookie = token), getSession());
  const sidOf = async (token: string) => (await as(token))!.sid!;

  beforeAll(async () => {
    process.env.AUTH_SECRET ??= "user-sessions-test-secret-000000000000";
    c = postgres(URL!, { max: 4, onnotice: () => {} });
    h.db = drizzle(c, { casing: "snake_case" });
    const [a] = await c`insert into accounts (name) values ('sessions') returning id`;
    const [s] = await c`insert into stores (account_id, name, slug) values (${a.id}, 'Sessions', ${"sessions-" + run}) returning id`;
    const user = async (n: string): Promise<Session> => {
      const email = `${n}-${run}@example.test`;
      const [u] = await c`insert into users (email, name) values (${email}, ${n}) returning id`;
      await c`insert into store_users (store_id, user_id, role) values (${s.id}, ${u.id}, 'owner')`;
      return { userId: u.id, storeId: s.id, role: "owner", email, name: n };
    };
    me = await user("me");
    other = await user("other");
  });
  beforeEach(async () => {
    await c`delete from user_sessions where user_id in (${me.userId}, ${other.userId})`;
    await c`update users set sessions_valid_after = null, password_changed_at = null, totp_enabled = false where id = ${me.userId}`;
  });
  afterAll(async () => {
    await c`delete from store_users where store_id = ${me.storeId}`;
    await c`delete from users where id in (${me.userId}, ${other.userId})`;
    await c`delete from stores where id = ${me.storeId}`;
    await c.end();
  });

  it("records a sign-in with its device, address and method", async () => {
    await as(await startSession(me, "google"));
    expect(await getMySessions()).toMatchObject([{ current: true, active: true, device: "Chrome · Windows", place: "Indonesia · 203.0.113.7", method: "Google" }]);
  });

  it("ending a device kills its cookie and leaves this one signed in", async () => {
    const phone = await startSession(me, "password");
    const laptop = await startSession(me, "password");
    const phoneId = await sidOf(phone);
    expect(await as(laptop)).not.toBeNull();
    expect(await endDevice(phoneId)).toEqual({ ok: true });
    expect(await as(laptop)).not.toBeNull();
    expect(await as(phone)).toBeNull();
  });

  it("refuses another person's device and the current one", async () => {
    const theirs = await startSession(other, "password");
    const theirId = await sidOf(theirs);
    const mine = await startSession(me, "password");
    const myId = await sidOf(mine);
    expect((await endDevice(theirId)).ok).toBe(false);
    expect((await endDevice(myId)).ok).toBe(false);
    expect((await endDevice("not-a-uuid")).ok).toBe(false);
    expect(await as(theirs)).not.toBeNull();
    h.cookie = mine;
    expect((await getMySessions())!.map((r) => r.id)).toEqual([myId]);
  });

  it("ending the others also ends a cookie from before 0150, which was valid until then", async () => {
    const old = await signSession(me, new Date(Date.now() - 60_000));
    const phone = await startSession(me, "password");
    const theirs = await startSession(other, "password");
    expect(await as(old)).not.toBeNull();
    expect((await endOtherDevices()).ok).toBe(false); // the old cookie itself has no row to keep
    const laptop = await startSession(me, "password");
    h.cookie = laptop;
    expect(await endOtherDevices()).toEqual({ ok: true });
    expect(await as(laptop)).not.toBeNull();
    expect(await as(theirs)).not.toBeNull();
    expect(await as(old)).toBeNull();
    expect(await as(phone)).toBeNull();
  });

  it("a renewed cookie stays the same device and never revives an ended one", async () => {
    const t = await startSession(me, "password");
    const s = (await as(t))!;
    expect((await as(await renewSession(s)))!.sid).toBe(s.sid);
    await c`update user_sessions set revoked_at = now() where id = ${s.sid!}`;
    expect(await as(await renewSession(s))).toBeNull();
  });

  it("switching stores cannot outlive a password change that landed meanwhile", async () => {
    const s = (await as(await startSession(me, "password")))!;
    await c`update users set password_hash = 'x:y' where id = ${me.userId}`; // the trigger stamps password_changed_at
    expect(await as(await renewSession(s, new Date(s.iat! * 1000)))).toBeNull();
    const src = codeOnly(readFileSync(join(__dirname, "actions/store.ts"), "utf8"));
    expect(src).toMatch(/session\s*\.\s*iat\s*\?\s*new\s+Date\s*\(\s*session\s*\.\s*iat/);
  });

  it("signing out ends the row even when the session is already refused", async () => {
    const t = await startSession(me, "password");
    const id = await sidOf(t);
    await c`delete from store_users where user_id = ${me.userId}`;
    expect(await as(t)).toBeNull();
    await endCurrentSession();
    await c`insert into store_users (store_id, user_id, role) values (${me.storeId}, ${me.userId}, 'owner')`;
    expect((await c`select revoked_at from user_sessions where id = ${id}`)[0].revoked_at).not.toBeNull();
    expect(await as(t)).toBeNull();
  });

  it("a live device stays listed behind a long history", async () => {
    const id = await sidOf(await startSession(me, "password"));
    await c`update user_sessions set created_at = now() - interval '5 days' where id = ${id}`;
    await c`insert into user_sessions (user_id, method, expires_at, revoked_at) select ${me.userId}, 'password', now() + interval '7 days', now() from generate_series(1, 60)`;
    expect((await getMySessions())!.some((r) => r.id === id && r.active)).toBe(true);
  });

  it("a session whose row is gone is refused", async () => {
    const t = await startSession(me, "password");
    await c`delete from user_sessions where user_id = ${me.userId}`;
    expect(await as(t)).toBeNull();
  });

  it("the list calls a session disconnected by the same rules that refuse it", async () => {
    await startSession(me, "password");
    const now = await startSession({ ...me, mfa: true }, "password");
    await c`update users set totp_enabled = true where id = ${me.userId}`;
    h.cookie = now;
    expect((await getMySessions())!.map((r) => r.active)).toEqual([true, false]);
  });

  it("an impersonating operator sees and ends nothing", async () => {
    const mine = await startSession(me, "password");
    const id = await sidOf(mine);
    h.cookie = await signSession({ ...me, imp: { operatorId: "o", operatorEmail: "o@example.test", grantId: "g" } });
    expect(await getMySessions()).toBeNull();
    expect((await endDevice(id)).ok).toBe(false);
    expect((await endOtherDevices()).ok).toBe(false);
    expect(await as(mine)).not.toBeNull();
  });

  it("history older than the retention period is deleted, newer is kept", async () => {
    const old = await sidOf(await startSession(me, "password"));
    const recent = await sidOf(await startSession(me, "password"));
    await c`update user_sessions set expires_at = now() - make_interval(days => ${SESSION_RETENTION_DAYS + 1}) where id = ${old}`;
    await c`update user_sessions set expires_at = now() - make_interval(days => ${SESSION_RETENTION_DAYS - 1}) where id = ${recent}`;
    await purgeOldSessions(h.db as unknown as FactorDb);
    expect((await c`select id from user_sessions where user_id = ${me.userId}`).map((r) => r.id)).toEqual([recent]);
  });
});
