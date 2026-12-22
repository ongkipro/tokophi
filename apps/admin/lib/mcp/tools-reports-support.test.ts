import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import type { McpPrincipal } from "./principal-rule";

/**
 * MCP-5c report + support tools against real Postgres, through the real `mcpGate`:
 *   · sales and finance figures are the TOKEN's store only, and equal what the Seller's own producers return;
 *   · a delta over an empty previous period is null, never a percentage;
 *   · support: only the token's tickets; an operator's INTERNAL note never appears; bodies are untrusted.
 */
const h = vi.hoisted(() => ({ db: null as unknown as PostgresJsDatabase }));
vi.mock("@tokophi/db", async () => ({
  get db() {
    return h.db;
  },
  schema: await import("@tokophi/db/schema"),
}));
vi.mock("@/lib/tenant", () => ({
  withTenant: <T>(storeId: string, fn: (tx: PostgresJsDatabase) => Promise<T>) =>
    h.db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    }),
  withCurrentTenant: () => {
    throw new Error("an MCP path read the cookie tenant");
  },
}));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;

let client: Sql;
let reports: typeof import("./tools/reports");
let support: typeof import("./tools/support");
let gate: typeof import("./gate");
const created = { accounts: [] as string[], stores: [] as string[] };

beforeAll(async () => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  h.db = drizzle(client, { casing: "snake_case" });
  reports = await import("./tools/reports");
  support = await import("./tools/support");
  gate = await import("./gate");
});
afterAll(async () => {
  if (!client) return;
  const s = created.stores;
  if (s.length) {
    await client`delete from support_messages where store_id = any(${s})`;
    await client`delete from support_tickets where store_id = any(${s})`;
    await client`delete from orders where store_id = any(${s})`;
    await client`delete from stores where id = any(${s})`;
  }
  if (created.accounts.length) await client`delete from accounts where id = any(${created.accounts})`;
  await client.end();
});

async function world() {
  const n = randomUUID().slice(0, 8);
  const [a] = await client<{ id: string }[]>`insert into accounts (name) values ('MCP5c Acc') returning id`;
  const stores: string[] = [];
  for (const tag of ["a", "b"]) {
    const [s] = await client<{ id: string }[]>`
      insert into stores (account_id, name, slug) values (${a.id}, ${"MCP5c " + tag}, ${`mcp5c-${tag}-${n}`}) returning id`;
    stores.push(s.id);
  }
  const [sA, sB] = stores;
  created.accounts.push(a.id);
  created.stores.push(sA, sB);
  // Store A: two paid, finished orders today. Store B: a far larger one that must never show up.
  await client`insert into orders (store_id, number, status, financial_status, subtotal_idr, total_idr, placed_at) values
    (${sA}, ${"RA1-" + n}, 'selesai', 'dibayar', 100000, 100000, now()),
    (${sA}, ${"RA2-" + n}, 'selesai', 'dibayar', 50000, 50000, now()),
    (${sB}, ${"RB1-" + n}, 'selesai', 'dibayar', 9000000, 9000000, now())`;
  return { sA, sB, n, ...(await tickets(sA, sB)) };
}

/** Store A plus history: 95 days ago (inside the previous 90-day window) and an UNPAID order today. */
async function worldWithHistory() {
  const w = await world();
  await client`insert into orders (store_id, number, status, financial_status, subtotal_idr, total_idr, placed_at) values
    (${w.sA}, ${"RH1-" + w.n}, 'selesai', 'dibayar', 40000, 40000, now() - interval '95 days'),
    (${w.sA}, ${"RU1-" + w.n}, 'baru', 'pending', 30000, 30000, now())`;
  return w;
}

async function tickets(sA: string, sB: string) {
  const [tA] = await client<{ id: string }[]>`
    insert into support_tickets (store_id, subject, status, category) values (${sA}, ${"Ongkir\u202E salah"}, 'answered', 'pengiriman') returning id`;
  const [tB] = await client<{ id: string }[]>`
    insert into support_tickets (store_id, subject) values (${sB}, 'Tiket toko lain') returning id`;
  await client`insert into support_messages (ticket_id, store_id, sender, body, internal, created_at) values
    (${tA.id}, ${sA}, 'merchant', 'Ongkir ke Bandung kemahalan', false, now() - interval '2 minutes'),
    (${tA.id}, ${sA}, 'platform', 'CATATAN INTERNAL: seller ini sering komplain', true, now() - interval '1 minute'),
    (${tA.id}, ${sA}, 'platform', ${"Sudah kami cek\u200B, tarif benar"}, false, now())`;
  return { tA: tA.id, tB: tB.id };
}

const principal = (storeId: string, scopes: string[]): McpPrincipal => ({
  storeId,
  userId: randomUUID(),
  role: "owner",
  scopes: scopes as McpPrincipal["scopes"],
  grantId: randomUUID(),
  clientId: "c",
  expiresAt: 0,
});

async function call(tool: import("./tool").McpTool, p: McpPrincipal, args: Record<string, unknown> = {}) {
  const out = (await gate.mcpGate(p, tool.capability, (tx) => tool.run(tool.inputSchema.parse(args), tx, p))) as Record<
    string,
    unknown
  >;
  const { UNTRUSTED_NOTE } = await import("./redact");
  if (JSON.stringify(out).includes('"untrusted":')) expect(tool.description, tool.name).toContain(UNTRUSTED_NOTE);
  return out;
}

/** The store's Hak Seller total for today, read straight from the view as the owner (the expected value). */
const entitlementToday = async (storeId: string) => {
  const [r] = await client<{ v: string }[]>`
    select coalesce(sum(e.seller_entitlement_idr), 0)::bigint as v
      from orders o join order_seller_entitlements e on e.order_id = o.id
     where o.store_id = ${storeId} and o.status <> 'batal'
       and (o.placed_at at time zone 'Asia/Jakarta')::date = (now() at time zone 'Asia/Jakarta')::date`;
  return Number(r.v);
};

describe("deltaPct", () => {
  it("is null over an empty previous period, a one-decimal percent otherwise", async () => {
    const { deltaPct } = await import("./tools/reports");
    expect(deltaPct(100, 0)).toBeNull();
    expect(deltaPct(0, 100)).toBe(-100);
    expect(deltaPct(150, 100)).toBe(50);
    expect(deltaPct(1, 3)).toBe(-66.7);
    expect(Object.is(deltaPct(99999, 100000), 0)).toBe(true); // never -0
  });
});

suite("tokophi_sales_report", () => {
  it("equals the token store's own Hak Seller for today, never store B's; empty previous → null change", async () => {
    const w = await world();
    const r = await call(reports.salesReport, principal(w.sA, ["finance:read"]), { days: 7 });
    const expected = await entitlementToday(w.sA);
    expect(expected).toBeGreaterThan(0);
    expect(r).toMatchObject({ days: 7, sales_idr: expected, orders: 2, sales_change_pct: null, orders_change_pct: null });
    expect((r.daily as unknown[]).length).toBe(7);
    expect(r.sales_idr).toBeLessThan(9000000);
  });
});

suite("tokophi_sales_report — 90 days against a complete previous 90", () => {
  it("the previous window reaches 180 days back; unpaid sales count as uncollected, not in finance", async () => {
    const w = await worldWithHistory();
    const p = principal(w.sA, ["finance:read"]);
    const r = await call(reports.salesReport, p, { days: 90 });
    expect((r.daily as unknown[]).length).toBe(90);
    expect(r.previous).toMatchObject({ orders: 1 });
    expect((r.previous as { sales_idr: number }).sales_idr).toBeGreaterThan(0);
    expect(r.sales_change_pct).not.toBeNull();
    expect(r.orders).toBe(3); // two paid + one unpaid, all today
    expect(r.uncollected_idr).toBeGreaterThan(0);
    const f = await call(reports.financeSummary, p, { days: 90 });
    expect(f.orders).toBe(2); // collected only
    expect(f.previous_revenue_idr).toBeGreaterThan(0);
    expect(r.sales_idr).toBe((f.revenue_idr as number) + (r.uncollected_idr as number));
  });
});

describe("inputs are strict and bounded", () => {
  it("refuses unknown keys, out-of-range windows and limits, and non-uuid ids", async () => {
    const r = await import("./tools/reports");
    const s = await import("./tools/support");
    for (const bad of [{ days: 14 }, { days: 7, store: "x" }]) {
      expect(r.salesReport.inputSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
      expect(r.financeSummary.inputSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    for (const bad of [{ limit: 0 }, { limit: 26 }, { limit: 1.5 }, { status: "spam" }, { x: 1 }])
      expect(s.listSupportTickets.inputSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(s.getSupportTicket.inputSchema.safeParse({ id: "1" }).success).toBe(false);
  });
});

suite("tokophi_finance_summary", () => {
  it("collected revenue of the token's store only, with a per-day series for the window", async () => {
    const w = await world();
    const r = await call(reports.financeSummary, principal(w.sA, ["finance:read"]), { days: 30 });
    expect(r).toMatchObject({ days: 30, revenue_idr: await entitlementToday(w.sA), orders: 2, revenue_change_pct: null });
    expect((r.daily as unknown[]).length).toBe(30);
    expect(() => reports.financeSummary.inputSchema.parse({ days: 365 })).toThrow();
  });
});

suite("tokophi_list_support_tickets", () => {
  it("only the token's tickets; subject untrusted and cleaned", async () => {
    const w = await world();
    const r = await call(support.listSupportTickets, principal(w.sA, ["support:read"]));
    expect(r.tickets).toEqual([
      expect.objectContaining({
        id: w.tA,
        subject: { untrusted: { source: "ticket_subject", text: "Ongkir salah" } },
        status: "answered",
      }),
    ]);
    expect(JSON.stringify(r)).not.toContain("toko lain");
    const p = principal(w.sA, ["support:read"]);
    expect((await call(support.listSupportTickets, p, { status: "answered" })).total).toBe(1);
    expect((await call(support.listSupportTickets, p, { status: "open" })).total).toBe(0);
  });
});

suite("tokophi_get_support_ticket", () => {
  it("never returns the operator's internal note; another store's ticket is not found", async () => {
    const w = await world();
    const p = principal(w.sA, ["support:read"]);
    const r = await call(support.getSupportTicket, p, { id: w.tA });
    expect((r.messages as { sender: string; body: { untrusted: { text: string } } }[]).map((m) => [m.sender, m.body.untrusted.text])).toEqual([
      ["merchant", "Ongkir ke Bandung kemahalan"],
      ["platform", "Sudah kami cek, tarif benar"],
    ]);
    expect(JSON.stringify(r)).not.toMatch(/INTERNAL|komplain/);
    expect(r).toMatchObject({ total_messages: 2, truncated: false });
    expect(await call(support.getSupportTicket, p, { id: w.tB })).toEqual({ found: false, id: w.tB });
  });

  it("a thread longer than 30 says so: total_messages + truncated, keeping the latest 30", async () => {
    const w = await world();
    await client`insert into support_messages (ticket_id, store_id, sender, body, created_at)
      select ${w.tA}, ${w.sA}, 'merchant', 'pesan ' || g, now() + g * interval '1 second' from generate_series(1, 31) g`;
    const r = await call(support.getSupportTicket, principal(w.sA, ["support:read"]), { id: w.tA });
    expect(r).toMatchObject({ total_messages: 33, truncated: true });
    const msgs = r.messages as { body: { untrusted: { text: string } } }[];
    expect(msgs).toHaveLength(30);
    expect(msgs.at(-1)!.body.untrusted.text).toBe("pesan 31");
  });
});
