// Seed RECENT orders — a targeted top-up that fills the gap between the main seed's fixed anchor and
// today, for ONE store (batiknusantara).
//
// WHY THIS EXISTS
// `seed.ts` anchors every date to `TODAY = 2026-06-30`. Wall-clock time does not stop, so the demo
// rots a day per day: by 2026-07-17 the last order was 15 days old, `/keuangan/penghasilan?hari=7`
// was legitimately EMPTY, the 30-day chart drew a cliff to zero, and "-42% vs 30 hari sebelumnya"
// was measuring the seed running out rather than a business trend. The pages were honest; the data
// was stale.
//
// The blunt fix is `SEED_FORCE=1 npm run seed`. Do NOT reach for it: it TRUNCATES the whole database
// and hands out new store_ids, so every other agent mid-verification silently loses their data and
// their logged-in session. This script is the targeted alternative — it only ever INSERTS, it never
// truncates, and it touches exactly one store.
//
//   npm run seed:recent -w @tokophi/db
//
// IDEMPOTENT BY CONSTRUCTION: it fills only days that currently have ZERO orders for this store.
// Run it twice and the second run inserts nothing. Run it next week and it fills just the new gap.
//
// HONESTY RULES BAKED IN
// - Every order is written in the CURRENT money model, the way /api/public/order writes it: shipping_provider
//   `mengantar`, an `order_financials` split from `calculateOrderFinance`, one payment (bank transfer or COD), a
//   cost snapshot per line. No ledger rows and no payouts: TokoΦ holds no seller money since SOM-6a.
// - NOTHING IT WRITES CAN BE BOOKED WITH A COURIER. The demo store owns a real Mengantar account, so an order is
//   either unpaid, already shipped under a `DEMO…` waybill without a Mengantar id (the tracking sweep skips it),
//   or finished. No paid-and-unshipped order exists for someone to book by accident.
// - Destinations are the fictional pool of `demo-addresses.ts`; buyers are the seed's own customers.
// - Deterministic (mulberry32, never Math.random) so the same gap always produces the same orders.
import { pathToFileURL } from "node:url";
import { computeAffiliateCommission } from "@tokophi/lib/affiliate";
import { calculateOrderFinance } from "@tokophi/lib/order-finance";
import { db, client } from "./client";
import { DESTINATIONS, buildAddress, mulberry32 } from "./demo-addresses";
import { sql, type SQL } from "drizzle-orm";

export const SLUG = "batiknusantara";
/** Two 30-day windows, so "vs 30 hari sebelumnya" compares with something. */
const DAYS = 60;

// ─────────────────────────────────────────────────────────────────────────────
// stores.current_period_end — the ONE column whose rot blocks WRITES, not charts (Task 8.13).
//
// The main seed writes it `fromNow(20)` (relative to the real clock, not the TODAY anchor), so a
// fresh seed is fine — but a database seeded 20 days ago holds a period end that has passed, and
// `computeBilling()` (`@tokophi/lib/billing`) then returns `readOnly` once the 3-day grace is over.
// Every admin write goes through that gate and throws `SuspendedError`, surfacing as "Gagal
// menyimpan produk" on a store nobody suspended. Two browser agents lost an afternoon to it on
// 2026-09-08 and both had to hand-edit `stores` to drive any write path at all.
//
// This is the ONE UPDATE in this script that touches a row it did not insert. Contract: only a
// period end that has ALREADY LAPSED is moved (`< now()`), only for the anchor store, to
// `now() + 30 days` — the same window the promo vouchers above get. A future period end is left
// exactly as it is, a NULL one (trial) is left NULL (trial stays trial — the dates are the
// schedule, `nonaktif`-style), and an operator suspension (`suspended_at`) is a separate fact this
// does not touch (AGENTS.md → "AN OPERATOR SUSPENSION IS A SEPARATE FACT FROM BILLING"). Idempotent
// by the WHERE: the second run matches zero rows.
//
// Exported, and takes its executor as a parameter, so `seed-recent-billing.test.ts` can run the
// real statement inside a rolled-back transaction against the throwaway `_test` database.
// ─────────────────────────────────────────────────────────────────────────────
export const RECENT_PERIOD_DAYS = 30;
type Exec = { execute(q: SQL): Promise<unknown> };

/** Pushes a LAPSED `current_period_end` to now()+30d. Returns the new end (WIB date) or null if untouched. */
export async function seedBillingPeriod(exec: Exec, storeId: string): Promise<string | null> {
  const rows = (await exec.execute(sql`
    update stores
       set current_period_end = now() + (${RECENT_PERIOD_DAYS} || ' days')::interval
     where id = ${storeId} and current_period_end < now()
     returning to_char(current_period_end at time zone 'Asia/Jakarta', 'YYYY-MM-DD') as until
  `)) as Row[];
  return rows.length ? String(rows[0].until) : null;
}

export type Row = Record<string, string | number | null>;
export const q = async (s: ReturnType<typeof sql>) => (await db.execute(s)) as unknown as Row[];

// Populate the /promo hub for the demo store: a LIVE flash sale, the hub banner copy, the thematic
// voucher codes refreshed to a live window, and automatic free ongkir. Every step is idempotent.
async function seedPromo(storeId: string) {
  // 1) Flash sale — only create one if none is active right now (re-running never stacks sales).
  const [live] = await q(sql`
    select id from flash_sales
    where store_id = ${storeId} and status <> 'nonaktif' and now() >= starts_at and now() < ends_at
    limit 1`);
  if (!live) {
    const [fs] = await q(sql`
      insert into flash_sales (store_id, name, starts_at, ends_at, status)
      values (${storeId}, 'Promo Gajian', now() - interval '1 day', now() + interval '14 days', 'aktif')
      returning id`);
    const fsId = String(fs.id);
    // Top 5 by price, 30% off rounded to the nearest 1rb — a real, believable markdown.
    const picks = await q(sql`
      select p.id, v.price_idr as price
      from products p
      join product_variants v on v.product_id = p.id and v.position = 0
      where p.store_id = ${storeId} and p.status = 'active'
      order by v.price_idr desc
      limit 5`);
    for (const p of picks) {
      const sale = Math.round((Number(p.price) * 0.7) / 1000) * 1000;
      await q(sql`
        insert into flash_sale_items (flash_sale_id, product_id, sale_price_idr)
        values (${fsId}, ${String(p.id)}, ${sale})
        on conflict do nothing`);
    }
    console.log(`✓ Flash sale "Promo Gajian" dibuat (${picks.length} produk, aktif 14 hari).`);
  } else {
    console.log("✓ Flash sale aktif sudah ada — dilewati.");
  }

  // 2) Hub banner copy — fill only if the merchant has not set it (empty/NULL).
  await q(sql`
    update store_settings set
      promo_hub_title = coalesce(nullif(promo_hub_title, ''), 'Promo Gajian'),
      promo_hub_subtitle = coalesce(nullif(promo_hub_subtitle, ''), 'Flash sale, kode voucher, & gratis ongkir — semuanya di sini.')
    where store_id = ${storeId}`);

  // 3) Thematic voucher codes → a live window, so they actually show on the hub / work at checkout.
  await q(sql`
    update discounts set ends_at = now() + interval '30 days', status = 'aktif'
    where store_id = ${storeId} and code in ('GAJIAN25', 'ONGKIRGRATIS') and (ends_at is null or ends_at < now())`);

  // 4) Automatic free ongkir for the demo — only flip the untouched default (off / 0), never a merchant's choice.
  await q(sql`
    update store_settings set free_ship_enabled = true, free_ship_min_idr = 300000
    where store_id = ${storeId} and free_ship_enabled = false and free_ship_min_idr = 0`);

  console.log("✓ Halaman promo (/promo) siap: banner, voucher, gratis ongkir.");
}

/** Customers the seed itself made: the ones behind its own short-numbered orders, never a real demo shopper. */
export async function seedCustomers(storeId: string): Promise<Row[]> {
  return q(sql`
    select c.id, c.name, c.phone from customers c
     where c.store_id = ${storeId} and c.registered_at is null
       and exists (select 1 from orders o where o.customer_id = c.id and o.number ~ '^PHI-[0-9]{1,6}$')
       and not exists (select 1 from orders o where o.customer_id = c.id and o.number !~ '^PHI-[0-9]{1,6}$')
     order by c.id`);
}

const DEMO_AFFILIATES = [["Rina Maharani", "RINA10"], ["Dimas Prakoso", "DIMASGAYA"], ["Sari Wulandari", "SARISTYLE"]] as const;

/** The three demo affiliates, created once. Their numbers are placeholders, not anyone's. */
async function seedAffiliates(storeId: string): Promise<string[]> {
  for (const [i, [name, code]] of DEMO_AFFILIATES.entries())
    await q(sql`
      insert into affiliates (store_id, name, code, phone, status, bank_name, bank_account, bank_holder, approved_at)
      values (${storeId}, ${name}, ${code}, ${`62812000000${i + 1}`}, 'aktif', 'BCA', ${`000000000${i + 1}`}, ${name}, now())
      on conflict do nothing`);
  const rows = await q(sql`
    select id from affiliates
     where store_id = ${storeId} and status = 'aktif' and code in (${sql.join(DEMO_AFFILIATES.map(([, c]) => sql`${c}`), sql`, `)})
     order by code`);
  return rows.map((r) => String(r.id));
}

export async function seedOrders(storeId: string, storeName: string, customers: Row[]) {
  // Gap = every calendar day (Asia/Jakarta) in the window that has no order at all for this store.
  const gap = await q(sql`
    with span as (
      select generate_series(
        (now() at time zone 'Asia/Jakarta')::date - make_interval(days => ${DAYS - 1}),
        (now() at time zone 'Asia/Jakarta')::date,
        '1 day'
      )::date as day
    )
    select to_char(s.day, 'YYYY-MM-DD') as day
    from span s
    where not exists (
      select 1 from orders o
      where o.store_id = ${storeId}
        and (o.placed_at at time zone 'Asia/Jakarta')::date = s.day
    )
    order by s.day
  `);
  if (!gap.length) {
    console.log(`✓ Tidak ada hari kosong dalam ${DAYS} hari terakhir — tidak ada yang perlu ditambahkan.`);
    return;
  }
  const variants = await q(sql`
    select v.id, p.title as title, v.price_idr as price
    from product_variants v
    join products p on p.id = v.product_id
    where p.store_id = ${storeId} and p.archived_at is null
    order by v.id
  `);
  if (!customers.length || !variants.length) throw new Error("Store has no seed customers or no products to sample from.");
  const [settings] = await q(sql`select affiliate_rate_bps as rate, affiliate_hold_days as hold from store_settings where store_id = ${storeId}`);
  const rateBps = Number(settings?.rate ?? 1000);
  const holdDays = Number(settings?.hold ?? 3);
  const affiliates = await seedAffiliates(storeId);

  // Continue the SEED's own short numbering (PHI-5201, …). A real order is `PHI-<9 digits><3 base36>`, which the
  // pattern below ignores; `orders.number` is unique across ALL stores, so the maximum is taken across all.
  const [maxRow] = await q(sql`
    select coalesce(max(substring(number from 5)::int), 5200) as n from orders where number ~ '^PHI-[0-9]{1,6}$'
  `);
  let next = Number(maxRow.n) + 1;

  const rnd = mulberry32(0x70b1); // fixed seed → same gap, same orders, every run
  const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  // COD goes only where the shop could really offer it.
  const codDests = DESTINATIONS.filter((d) => d.bucket === "cod-spx");
  let made = 0;

  for (const g of gap) {
    const day = String(g.day);
    const ageDays = Math.round((Date.now() - Date.parse(`${day}T12:00:00+07:00`)) / 86_400_000);
    const perDay = 3 + Math.floor(rnd() * 7); // 3–9/day

    for (let i = 0; i < perDay; i++) {
      const cust = pick(customers);
      const roll = rnd();
      const status =
        ageDays <= 2 ? (roll < 0.4 ? "baru" : "dikirim")
        : ageDays <= 5 ? (roll < 0.7 ? "dikirim" : "selesai")
        : roll < 0.05 ? "batal"
        : roll < 0.08 ? "retur"
        : "selesai";
      // A new COD order would be ready to ship, so an open order is always an unpaid transfer.
      const cod = status !== "baru" && rnd() < 0.55;
      const dest = pick(cod ? codDests : DESTINATIONS);
      const number = `PHI-${next++}`;
      const [district, city, province] = dest.label.split(", ");

      const lines = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
        const v = pick(variants);
        const price = Number(v.price);
        return { id: String(v.id), title: String(v.title), price, qty: rnd() < 0.15 ? 2 : 1, cost: Math.round((price * (0.5 + rnd() * 0.15)) / 500) * 500 };
      });
      const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
      const f = calculateOrderFinance({
        subtotalIdr: subtotal,
        goodsDiscountIdr: rnd() < 0.2 ? Math.round((subtotal * 0.1) / 1000) * 1000 : 0,
        shippingListIdr: 9_000 + Math.floor(rnd() * 27) * 1_000,
        paymentKind: cod ? "cod" : "prepaid",
      });
      const collected = status === "selesai" || (!cod && (status === "dikirim" || status === "retur"));
      const financial = status === "retur" && !cod ? "refund" : collected ? "dibayar" : "pending";
      const paymentStatus = collected ? "berhasil" : status === "batal" ? "gagal" : "menunggu";

      // Inside the working day in WIB, and never in the future.
      const at = new Date(Math.min(Date.parse(`${day}T09:00:00+07:00`) + Math.floor(rnd() * 660) * 60_000, Date.now() - (5 + i * 7) * 60_000)).toISOString();
      const shipped = status === "dikirim" || status === "selesai" || status === "retur";
      const affiliate = affiliates.length && rnd() < 0.28 ? pick(affiliates) : null;
      const viaCode = rnd() < 0.5;

      await db.transaction(async (tx) => {
        const [ord] = (await tx.execute(sql`
          insert into orders (store_id, number, customer_id, status, financial_status, channel,
                              subtotal_idr, discount_idr, shipping_idr, tax_idr, total_idr,
                              city, province, placed_at, courier, service_type, awb, shipping_provider,
                              ship_recipient, ship_phone, ship_address, ship_district_id, returned_at)
          values (${storeId}, ${number}, ${cust.id}, ${status}::order_status, ${financial}::financial_status,
                  ${pick(["organic", "meta_ads", "tiktok_ads", "google_ads", "other"])}::order_channel,
                  ${subtotal}, ${f.goodsDiscountIdr}, ${f.shippingChargedIdr}, 0, ${f.orderPayableIdr},
                  ${city}, ${province}, ${at}::timestamptz, 'spx', '1', ${shipped ? `DEMO${number.slice(4)}` : null}, 'mengantar',
                  ${cust.name}, ${cust.phone}, ${buildAddress(rnd, district)}, ${dest.id},
                  ${status === "retur" ? sql`${at}::timestamptz + interval '6 days'` : null})
          returning id`)) as unknown as Row[];
        const orderId = String(ord.id);
        await tx.execute(sql`
          insert into order_financials (store_id, order_id, goods_discount_idr, goods_proceeds_idr, shipping_charged_idr,
                                        cod_fee_before_vat_idr, cod_fee_vat_idr, cod_fee_final_idr, order_payable_idr)
          values (${storeId}, ${orderId}, ${f.goodsDiscountIdr}, ${f.goodsProceedsIdr}, ${f.shippingChargedIdr},
                  ${f.codFeeBeforeVatIdr}, ${f.codFeeVatIdr}, ${f.codFeeFinalIdr}, ${f.orderPayableIdr})`);
        for (const l of lines)
          await tx.execute(sql`
            insert into order_line_items (order_id, variant_id, title, qty, price_idr, total_idr, unit_cost_idr)
            values (${orderId}, ${l.id}, ${l.title}, ${l.qty}, ${l.price}, ${l.price * l.qty}, ${l.cost})`);
        await tx.execute(sql`
          insert into payments (order_id, store_id, method, provider, amount_idr, admin_fee, total, status, paid_at)
          values (${orderId}, ${storeId}, ${cod ? "cod" : "transfer"}::payment_method, ${cod ? "cod" : "manual"},
                  ${f.orderPayableIdr}, 0, ${f.orderPayableIdr}, ${paymentStatus}::payment_status,
                  ${collected ? sql`${at}::timestamptz + make_interval(days => ${cod ? 3 : 0}, mins => 20)` : null})`);
        if (affiliate) {
          const c = computeAffiliateCommission({
            lines: lines.map((l) => ({ totalIdr: l.price * l.qty, rateBps: null })),
            subtotalIdr: subtotal,
            goodsProceedsIdr: f.goodsProceedsIdr,
            defaultRateBps: rateBps,
          });
          const cancelled = status === "batal" || status === "retur";
          const done = status === "selesai";
          const paid = done && ageDays > 30;
          await tx.execute(sql`
            insert into affiliate_commissions (store_id, affiliate_id, order_id, source, base_idr, commission_idr, rate_note,
                                               status, eligible_at, paid_at, paid_note, utm_source, created_at)
            values (${storeId}, ${affiliate}, ${orderId}, ${viaCode ? "kode" : "link"}, ${c.baseIdr}, ${c.commissionIdr}, ${c.rateNote},
                    ${cancelled ? "batal" : paid ? "dibayar" : "pending"}::affiliate_commission_status,
                    ${done ? sql`${at}::timestamptz + make_interval(days => ${3 + holdDays})` : null},
                    ${paid ? sql`${at}::timestamptz + interval '14 days'` : null}, ${paid ? "Transfer BCA" : null},
                    ${viaCode ? null : pick(["instagram", "tiktok"])}, ${at}::timestamptz)`);
        }
      });
      made++;
    }
  }

  // customers.last_order_at is DERIVED, never typed in beside the orders (0044).
  await db.execute(sql`
    update customers c set last_order_at = o.last_at
      from (select customer_id, max(placed_at) as last_at from orders
             where store_id = ${storeId} and customer_id is not null group by customer_id) o
     where o.customer_id = c.id
  `);

  console.log(`✓ ${made} pesanan ditambahkan untuk ${storeName} — mengisi ${gap.length} hari kosong (${gap[0].day} → ${gap[gap.length - 1].day}).`);
}

// ─────────────────────────────────────────────────────────────────────────────
// checkout_sessions — the carts that never became orders.
//
// WHY THIS IS HERE. Un-anchoring `apps/admin/lib/data/checkout.ts` from the seed's frozen date was
// correct (the old "30 hari" window was a frozen start with no upper bound, 60 days wide by 1
// Agustus), but it exposed a DATA gap: the main seed's newest `ditinggal` row is 2026-07-15 and this
// script refreshed orders, flash sales and the ledger while inserting no `checkout_sessions` at all.
// Keranjang Ditinggal fell from 796/340 to 6/143. The fix is seeding — never re-anchoring the app so
// the demo looks busy.
//
// The volume is DERIVED from the orders, per day, exactly as seed.ts derives it:
//     abandoned(day) = 4 × orders(day)    →  4 / (4 + 1) = 80% abandonment (Indonesia runs ~82–83%)
// and the RESCUED ones are pulled out of that pool at 14%, giving a recovery rate of
//     0.56 / (4 + 0.56) ≈ 12,3%  — the honest band for WhatsApp cart recovery, not a vendor's 35%.
//
// ⚠️ THE METRIC TRAP (0045). A straight-through checkout ALSO ends `pulih`, so `pulih / (pulih +
// ditinggal)` counts every ordinary sale as a rescue. `abandoned_at` is the only thing that tells
// them apart, and both kinds are generated here so the difference stays visible in the data:
//   rescued  = abandoned_at IS NOT NULL and recovered_at IS NOT NULL   (went quiet, then came back)
//   straight = abandoned_at IS NULL     and recovered_at IS NOT NULL   (an ordinary sale)
// `aktif` rows are NOT generated: they are excluded from both sides of every rate anyway, the sweep
// would flip them to `ditinggal` within the hour, and inventing a live shopper who is not there is
// the one thing this table must never do.
//
// IDEMPOTENT the same way the orders are: it fills only days (WIB) that currently have ZERO sessions
// for this store. A second run inserts nothing. INSERT-only — nothing here updates or deletes a row.
// ─────────────────────────────────────────────────────────────────────────────
type CkStep = "keranjang" | "kontak" | "alamat" | "pengiriman" | "pembayaran";
const STEP_MIX: Array<[CkStep, number]> = [
  ["keranjang", 0.46], ["kontak", 0.2], ["alamat", 0.15], ["pengiriman", 0.11], ["pembayaran", 0.08],
];
const STEP_RANK: Record<CkStep, number> = { keranjang: 0, kontak: 1, alamat: 2, pengiriman: 3, pembayaran: 4 };

async function seedCheckoutSessions(storeId: string) {
  const gap = await q(sql`
    with span as (
      select generate_series(
        (now() at time zone 'Asia/Jakarta')::date - make_interval(days => ${DAYS - 1}),
        (now() at time zone 'Asia/Jakarta')::date,
        '1 day'
      )::date as day
    )
    select to_char(s.day, 'YYYY-MM-DD') as day
      from span s
     where not exists (
       select 1 from checkout_sessions c
        where c.store_id = ${storeId}
          and (c.created_at at time zone 'Asia/Jakarta')::date = s.day
     )
     order by s.day
  `);
  if (!gap.length) {
    console.log(`✓ Keranjang: tidak ada hari kosong dalam ${DAYS} hari terakhir — tidak ada yang perlu ditambahkan.`);
    return;
  }

  // The orders those carts are scaled against, and the ones the `pulih` rows point AT — a recovered
  // session that names no real order is a recovery nobody can open.
  const orders = await q(sql`
    select id, total_idr as total, customer_id,
           to_char((placed_at at time zone 'Asia/Jakarta')::date, 'YYYY-MM-DD') as day,
           to_json(placed_at) #>> '{}' as at
      from orders
     where store_id = ${storeId} and placed_at >= now() - make_interval(days => ${DAYS})
     order by placed_at
  `);
  const byDay = new Map<string, Row[]>();
  for (const o of orders) (byDay.get(String(o.day)) ?? byDay.set(String(o.day), []).get(String(o.day))!).push(o);

  const customers = await q(sql`select id, name, phone, email, city from customers where store_id = ${storeId}`);
  // Real destinations, lifted from orders that already exist — a made-up district id would not resolve
  // in `kiriminaja_areas`, so the cart could never be quoted, let alone recovered.
  let dests = await q(sql`
    select distinct on (ship_district_id)
           ship_address as address, ship_district_id as district_id, ship_postcode as postcode, city, province
      from orders
     where store_id = ${storeId} and ship_district_id is not null
     limit 40
  `);
  // Same fresh-seed fallback as seedOrders above: city and province only, no district.
  if (!dests.length) {
    dests = await q(sql`
      select distinct on (city)
             ship_address as address, null::integer as district_id, ship_postcode as postcode, city, province
        from orders
       where store_id = ${storeId} and city is not null
       limit 40
    `);
  }
  const catalog = await q(sql`
    select p.handle, p.title, v.title as variant, v.price_idr as price
      from product_variants v
      join products p on p.id = v.product_id
     where p.store_id = ${storeId} and p.archived_at is null and p.status = 'active' and v.position = 0
  `);
  if (!customers.length || !catalog.length || !dests.length)
    throw new Error("Store has no customers / products / shippable orders to sample carts from.");

  const rnd = mulberry32(0x7373); // fixed seed → same gap, same carts, every run
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const rollStep = (): CkStep => {
    let r = rnd();
    for (const [s, w] of STEP_MIX) if ((r -= w) <= 0) return s;
    return "keranjang";
  };
  const cart = () => {
    const items = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
      const p = pick(catalog);
      return { handle: String(p.handle), name: String(p.title), variant: String(p.variant), qty: rnd() < 0.18 ? 2 : 1, price: Number(p.price) };
    });
    return { items, subtotal: items.reduce((a, i) => a + i.price * i.qty, 0) };
  };
  const iso = (ms: number) => new Date(ms).toISOString();

  type Ck = {
    sid: string; customerId: string | null; name: string | null; phone: string | null; email: string | null;
    address: string | null; city: string | null; province: string | null; postcode: string | null; districtId: number | null;
    items: unknown; subtotal: number; shipping: number; step: CkStep; status: "ditinggal" | "pulih";
    abandonedAt: string | null; recoveredOrderId: string | null; recoveredAt: string | null;
    createdAt: string; updatedAt: string;
  };
  const rows: Ck[] = [];
  let seq = 0;
  let skipped = 0;

  for (const g of gap) {
    const day = String(g.day);
    const dayOrders = byDay.get(day) ?? [];
    // No orders that day means nothing to scale the carts against. After the order top-up above this
    // does not happen; if it ever does, inventing a volume out of nothing is worse than a thin day.
    if (!dayOrders.length) { skipped++; continue; }

    const nAbandoned = dayOrders.length * 4;
    const nRescued = Math.min(Math.round(nAbandoned * 0.14), dayOrders.length);
    const dayStart = Date.parse(`${day}T08:00:00+07:00`);

    // ---- ditinggal: never became anything ----
    for (let k = 0; k < nAbandoned; k++) {
      const step = rollStep();
      const rank = STEP_RANK[step];
      const anon = rank === 0; // never reached the contact form → we have nothing but a session id
      // A quarter of the identified carts belong to someone who has bought here before, so the admin
      // can open the whole customer rather than a bare phone number.
      const known = !anon && rnd() < 0.25 ? pick(customers) : null;
      const dest = pick(dests);
      const { items, subtotal } = cart();
      // Stamped inside the working day (WIB), and never in the future: the newest day is TODAY, and a
      // cart abandoned at 20:00 tonight would render as "-4 jam lalu" and clamp to "baru saja".
      // 95 minutes of headroom is the +27 min last touch plus the 60 min the sweep waits.
      const created = Math.min(dayStart + Math.floor(rnd() * 780) * 60_000, Date.now() - (95 + Math.floor(rnd() * 240)) * 60_000);
      const updated = created + (2 + Math.floor(rnd() * 25)) * 60_000;
      rows.push({
        sid: `ckr-${day}-${seq++}`,
        customerId: known ? String(known.id) : null,
        name: anon ? null : known ? String(known.name) : pick(customers).name as string,
        // Canonical 62… on write, from every path (the checkout API normalises, so the seed must too).
        phone: anon ? null : known?.phone ? String(known.phone) : `62812${String(1_000_000 + Math.floor(rnd() * 8_999_999))}`,
        email: anon || rnd() < 0.45 ? null : (known?.email as string) ?? null,
        address: rank >= 2 ? String(dest.address) : null,
        city: rank >= 2 ? String(dest.city) : null,
        province: rank >= 2 ? String(dest.province) : null,
        postcode: rank >= 2 ? (dest.postcode == null ? null : String(dest.postcode)) : null,
        districtId: rank >= 2 && dest.district_id != null ? Number(dest.district_id) : null,
        items, subtotal,
        shipping: rank >= 3 ? 20_000 : 0,
        step,
        status: "ditinggal",
        // The sweep flips a session once it has been quiet for 60 minutes, and stamps the moment it
        // WENT quiet — not "now". Same arithmetic here.
        abandonedAt: iso(updated + 60 * 60_000),
        recoveredOrderId: null,
        recoveredAt: null,
        createdAt: iso(created),
        updatedAt: iso(updated),
      });
    }

    // ---- pulih: the sessions that BECAME one of this day's orders ----
    //   k <  nRescued → went quiet, was chased, came back  → a real RESCUE (abandoned_at set)
    //   k >= nRescued → walked straight through to payment → an ordinary sale (abandoned_at NULL)
    for (let k = 0; k < dayOrders.length; k++) {
      const o = dayOrders[k];
      const placed = Date.parse(String(o.at));
      const rescued = k < nRescued;
      const cust = o.customer_id ? customers.find((c) => c.id === o.customer_id) : null;
      const { items } = cart();
      // A rescue started a day or two before it finally paid; a straight-through checkout takes minutes.
      const created = placed - (rescued ? 1440 + Math.floor(rnd() * 2880) : 6 + Math.floor(rnd() * 20)) * 60_000;
      rows.push({
        sid: `ckr-${rescued ? "pulih" : "lurus"}-${day}-${seq++}`,
        customerId: cust ? String(cust.id) : null,
        name: cust ? String(cust.name) : null,
        phone: cust?.phone ? String(cust.phone) : null,
        email: (cust?.email as string) ?? null,
        address: null,
        city: cust?.city ? String(cust.city) : null,
        province: null,
        postcode: null,
        districtId: null,
        items,
        subtotal: Number(o.total),
        shipping: 20_000,
        step: "pembayaran",
        status: "pulih",
        abandonedAt: rescued ? iso(created + 90 * 60_000) : null,
        recoveredOrderId: String(o.id),
        recoveredAt: iso(placed),
        createdAt: iso(created),
        updatedAt: iso(placed),
      });
    }
  }

  for (let i = 0; i < rows.length; i += 200) {
    const values = rows.slice(i, i + 200).map(
      (r) => sql`(${storeId}, ${r.sid}, ${r.customerId}, ${r.name}, ${r.phone}, ${r.email}, ${r.address},
                  ${r.city}, ${r.province}, ${r.postcode}, ${r.districtId}, ${JSON.stringify(r.items)}::jsonb,
                  ${r.subtotal}, ${r.shipping}, ${r.step}::checkout_step, ${r.status}::checkout_status,
                  ${r.abandonedAt}::timestamptz, ${r.recoveredOrderId}::uuid, ${r.recoveredAt}::timestamptz,
                  ${r.createdAt}::timestamptz, ${r.updatedAt}::timestamptz)`,
    );
    await db.execute(sql`
      insert into checkout_sessions (store_id, session_id, customer_id, name, phone, email, address,
                                     city, province, postcode, district_id, items,
                                     subtotal_idr, shipping_idr, step, status,
                                     abandoned_at, recovered_order_id, recovered_at, created_at, updated_at)
      values ${sql.join(values, sql`, `)}
      on conflict (store_id, session_id) do nothing
    `);
  }

  const filled = gap.length - skipped;
  console.log(
    `✓ ${rows.length} keranjang ditambahkan — mengisi ${filled} hari kosong` +
      `${skipped ? ` (${skipped} hari dilewati: tidak ada pesanan)` : ""}.`,
  );
}

/** Everything the demo needs, in order. `customers` is passed by the refresh, which reads them before it deletes. */
export async function main(customers?: Row[]) {
  const [store] = await q(sql`select id, name from stores where slug = ${SLUG}`);
  if (!store) throw new Error(`Store ${SLUG} not found — nothing to top up.`);
  const storeId = String(store.id);

  // BILLING FIRST — a lapsed period makes every admin write fail (Task 8.13), and that is the one
  // symptom of seed rot this script used to leave in place. One row, printed once, no-op when current.
  const until = await seedBillingPeriod(db, storeId);
  console.log(
    until
      ? `✓ Langganan ${store.name} sudah kedaluwarsa — current_period_end dimajukan ke ${until} (+${RECENT_PERIOD_DAYS} hari).`
      : `✓ Langganan ${store.name} masih aktif — current_period_end tidak disentuh.`,
  );

  // PROMO demo (PROMO P5) — runs BEFORE the order top-up's early return so the /promo hub is always
  // populated, even when there are no empty order days. All now()-relative (the anchored main seed
  // can't make a flash sale that is live TODAY) and idempotent, so it is safe on prod.
  await seedPromo(storeId);
  await seedOrders(storeId, String(store.name), customers ?? (await seedCustomers(storeId)));
  // AFTER the orders, always — the cart volume is derived per day from that day's orders, so running
  // it first would leave every day the top-up just filled without a single cart, and the NEXT run
  // would insert them: a script that only settles on the third run is not idempotent.
  await seedCheckoutSessions(storeId);
}

// Entrypoint guard (same shape as `verify-ledger.ts`): `seedBillingPeriod` is imported by a test,
// and importing this module must NOT run the top-up against whatever DATABASE_URL is in scope.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => client.end());
}
