// Replace the demo store's OLD orders with fresh ones in today's money model.
//
//   npm run demo:refresh -w @tokophi/db              → counts only, writes nothing
//   npm run demo:refresh -w @tokophi/db -- --apply   → deletes the old orders, then tops the demo up
//
// WHY: the demo's orders were seeded before `order_financials` (0094) and Mengantar (0116). They carry no split,
// so every money screen showed "data lama" or a figure that could not be explained, and Keuangan was full of the
// platform balance that no longer exists.
//
// WHAT IT MAY DELETE, and nothing else:
// - only in the store with slug `batiknusantara` AND `stores.is_demo`;
// - only orders WITHOUT an `order_financials` row. An order with one is a real checkout: it stays, and the
//   database refuses the delete anyway (`order_financials_immutable`);
// - rows that hang off those orders, the demo's frozen ledger and payouts, and the carts the seed made (`ckr-…`).
// Products, customers, real carts and settings are not touched. One transaction: it all happens or none of it does.
import { pathToFileURL } from "node:url";
import { sql } from "drizzle-orm";
import { client, db } from "./client";
import { main as topUp, q, seedCustomers, SLUG } from "./seed-recent";

type Exec = { execute(s: ReturnType<typeof sql>): Promise<unknown> };

const OLD = (storeId: string) => sql`
  select o.id from orders o where o.store_id = ${storeId} and not exists (select 1 from order_financials f where f.order_id = o.id)`;
// Every table that references an order, children before parents. A new one makes the delete fail on its foreign key
// (all of them are NO ACTION), which rolls everything back: it can never leave orphans.
const BY_ORDER = [
  "affiliate_commissions", "tracking_event_deliveries", "order_emails", "buyer_order_claims", "discount_usages",
  "fulfillments", "shipment_bookings", "order_line_items",
] as const;

export async function oldDemoStoreId(exec: Exec): Promise<string> {
  const [s] = (await exec.execute(sql`select id from stores where slug = ${SLUG} and is_demo`)) as { id: string }[];
  if (!s) throw new Error(`No demo store "${SLUG}" here. Nothing was changed.`);
  return String(s.id);
}

export async function countOldDemo(exec: Exec, storeId: string) {
  const [r] = (await exec.execute(sql`
    select (select count(*) from (${OLD(storeId)}) x)::int as orders,
           (select count(*) from orders o join order_financials f on f.order_id = o.id where o.store_id = ${storeId})::int as kept,
           (select count(*) from ledger_entries where store_id = ${storeId})::int as ledger,
           (select count(*) from payouts where store_id = ${storeId})::int as payouts,
           (select count(*) from checkout_sessions where store_id = ${storeId} and session_id like 'ckr-%')::int as carts`)) as Record<string, number>[];
  return r;
}

export async function deleteOldDemo(tx: Exec, storeId: string) {
  await tx.execute(sql`delete from ledger_entries where store_id = ${storeId}`);
  await tx.execute(sql`delete from payouts where store_id = ${storeId}`);
  await tx.execute(sql`delete from refunds where order_id in (${OLD(storeId)})`);
  await tx.execute(sql`update conversations set order_id = null where order_id in (${OLD(storeId)})`);
  await tx.execute(sql`delete from checkout_sessions where store_id = ${storeId} and session_id like 'ckr-%'`);
  await tx.execute(sql`update checkout_sessions set recovered_order_id = null where store_id = ${storeId} and recovered_order_id in (${OLD(storeId)})`);
  for (const t of BY_ORDER) await tx.execute(sql`delete from ${sql.identifier(t)} where order_id in (${OLD(storeId)})`);
  await tx.execute(sql`delete from payments where order_id in (${OLD(storeId)})`);
  await tx.execute(sql`delete from orders where id in (${OLD(storeId)})`);
}

async function main() {
  const storeId = await oldDemoStoreId(db);
  const before = await countOldDemo(db, storeId);
  console.log("Akan dihapus dari toko demo:", before);
  if (!process.argv.includes("--apply")) return console.log("Hanya menghitung. Tambahkan --apply untuk menjalankan.");
  // Read BEFORE the delete: the seed's own customers are recognised by the orders that are about to go.
  const customers = await seedCustomers(storeId);
  if (!customers.length) throw new Error("No seed customers left to attach new orders to. Nothing was changed.");
  await db.transaction((tx) => deleteOldDemo(tx, storeId));
  await topUp(customers);
  const [n] = await q(sql`select count(*)::int as n from orders where store_id = ${storeId}`);
  console.log(`✓ Toko demo sekarang punya ${n.n} pesanan, ${before.kept} di antaranya pesanan asli yang dipertahankan.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => client.end());
}
