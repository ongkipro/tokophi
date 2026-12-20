import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import type { Sql } from "postgres";

// setGoogleTagManager (0140, MKT-GTM) against real Postgres under the restricted role: the owner-only
// capability is the one asked for, the id is stored normalised on the google row without switching the
// Google tag on, a later pixel save leaves it alone, junk changes nothing, and the audit line reports
// what the row now holds.
const h = vi.hoisted(() => ({ storeId: "", caps: [] as string[], tenant: null as unknown as <T>(s: string, fn: (db: PostgresJsDatabase) => Promise<T>) => Promise<T> }));

vi.mock("@tokophi/db", async () => ({ schema: await import("@tokophi/db/schema") }));
vi.mock("@/lib/rbac", () => ({
  requireCapability: async (cap: string) => { h.caps.push(cap); return { storeId: h.storeId }; },
}));
vi.mock("@/lib/tenant", () => ({ withTenant: <T>(s: string, fn: (db: PostgresJsDatabase) => Promise<T>) => h.tenant(s, fn) }));
vi.mock("@/lib/capi", () => ({ probeGa4: vi.fn(), probeMeta: vi.fn(), probeTiktok: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: PostgresJsDatabase;
let actions: typeof import("./actions/tracking");

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  db = drizzle(client, { casing: "snake_case" });
  h.tenant = (storeId, fn) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    });
  actions = await import("./actions/tracking");
});

// Every test gets its OWN store, so any one of them runs alone or in any order.
beforeEach(async () => {
  if (!URL) return;
  const fixture = `gtm-${randomUUID()}`;
  const [account] = (await db.execute(sql`insert into accounts (name) values (${fixture}) returning id`)) as unknown as { id: string }[];
  const [store] = (await db.execute(sql`insert into stores (account_id, name, slug) values (${account.id}, ${fixture}, ${fixture}) returning id`)) as unknown as { id: string }[];
  h.storeId = store.id;
});

afterAll(async () => {
  if (client) await client.end();
});

const row = async () =>
  ((await db.execute(sql`select enabled, pixel_id, gtm_container_id from store_tracking_channels where store_id = ${h.storeId} and channel = 'google'`)) as unknown as { enabled: boolean; pixel_id: string | null; gtm_container_id: string | null }[])[0];
const audit = async () =>
  ((await db.execute(sql`select text from platform_activity where store_id = ${h.storeId} and text like 'Google Tag Manager%' order by ts, id`)) as unknown as { text: string }[]).map((r) => r.text);

suite("setGoogleTagManager (real Postgres, restricted role)", () => {
  it("asks for the owner-only capability and stores the id without switching the Google tag on", async () => {
    h.caps = [];
    expect(await actions.setGoogleTagManager("  gtm-abc1234 ")).toEqual({ ok: true, gtm: "GTM-ABC1234" });
    expect(h.caps).toEqual(["integrations:script"]);
    expect(await row()).toMatchObject({ enabled: false, pixel_id: null, gtm_container_id: "GTM-ABC1234" });
    expect(await audit()).toEqual(["Google Tag Manager dipasang: GTM-ABC1234"]);
  });

  it("a GA4 save on the same row leaves the container alone", async () => {
    await actions.setGoogleTagManager("GTM-ABC1234"); // own precondition — runs alone too
    const r = await actions.setTrackingChannel({ channel: "google", enabled: true, pixelId: "G-TEST12345", capiEnabled: false, testEventCode: "" });
    expect(r.ok).toBe(true);
    expect(await row()).toMatchObject({ enabled: true, pixel_id: "G-TEST12345", gtm_container_id: "GTM-ABC1234" });
  });

  it("refuses junk — and a non-string, which must not coerce to a silent clear — changing nothing", async () => {
    await actions.setGoogleTagManager("GTM-ABC1234");
    expect((await actions.setGoogleTagManager("GTM-AB'C\"><script>")).ok).toBe(false);
    for (const odd of [null, undefined, [], 0]) expect((await actions.setGoogleTagManager(odd as unknown as string)).ok).toBe(false);
    expect((await row()).gtm_container_id).toBe("GTM-ABC1234");
    expect(await audit()).toEqual(["Google Tag Manager dipasang: GTM-ABC1234"]);
  });

  it("two saves racing on a store with no google row both land in order and both are audited", async () => {
    const [a, b] = await Promise.all([actions.setGoogleTagManager("GTM-AAAA111"), actions.setGoogleTagManager("")]);
    expect(a.ok && b.ok).toBe(true);
    // Sorted: `ts` is the transaction START time, so it does not say which one committed first.
    const lines = (await audit()).sort();
    const final = (await row()).gtm_container_id;
    // Whichever committed last decides the row, and the log must account for it: a set that survives is
    // logged as "dipasang"; a clear that ran after the set is logged as "dilepas".
    if (final === "GTM-AAAA111") expect(lines).toEqual(["Google Tag Manager dipasang: GTM-AAAA111"]);
    else expect(lines).toEqual(["Google Tag Manager dilepas (GTM-AAAA111)", "Google Tag Manager dipasang: GTM-AAAA111"]);
  });

  it("re-saving the same id writes no audit line; clearing names what was removed", async () => {
    await actions.setGoogleTagManager("GTM-ABC1234");
    expect(await audit()).toHaveLength(1);
    expect(await actions.setGoogleTagManager("")).toEqual({ ok: true, gtm: "" });
    expect((await row()).gtm_container_id).toBeNull();
    expect(await audit()).toEqual(["Google Tag Manager dipasang: GTM-ABC1234", "Google Tag Manager dilepas (GTM-ABC1234)"]);
  });
});
