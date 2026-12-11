import "server-only";
import { withCurrentTenant, type Tx } from "@/lib/tenant";
import { sql } from "drizzle-orm";
import { getBalance } from "@/lib/data/ledger";

// Topbar facts: the merchant's balance + the notification bell.
//
// The bell used to render TWO HARDCODED lines ("3 pesanan baru menunggu", "Stok 'Earphone TWS'
// menipis — sisa 4 unit"). Both were fiction, and the product didn't even exist: "Earphone TWS" is
// a leftover from an old electronics catalogue — the demo store sells women's fashion. A merchant
// was being alerted about stock for a product they never sold.
//
// Everything below is counted from the store's own rows, RLS-scoped. If there is nothing to say,
// it says nothing — an empty alert list is a real result, not a reason to invent one.

/** The chip's figures — a subset of `getBalance()`, which is the ONE place the ledger is summed. */
export type Balance = { available: number; pending: number; returned: number };

export type TopbarNotif = { id: string; title: string; sub: string; href: string };

export type TopbarData = { balance: Balance & { hasHistory: boolean }; notifs: TopbarNotif[] };

// Stock at or below this is worth telling the merchant about.
const LOW_STOCK_THRESHOLD = 20;

export async function getTopbarData(): Promise<TopbarData> {
  // The balance is `getBalance()` — never re-derived here (COD-FIN-1206 D8). This file used to carry
  // its own copy of the ledger sum; two copies of a money query are two places to fix the next time
  // the ledger's meaning changes, and the chip and /saldo would then disagree about the same number.
  const [bal, notifs] = await Promise.all([getBalance(), getNotifications()]);
  return {
    balance: {
      available: bal.available,
      pending: bal.pending,
      returned: bal.returned,
      // SOM-6a: the ledger is history; a store that never had a row shows no chip at all.
      hasHistory: bal.entries > 0,
    },
    notifs,
  };
}

async function getNotifications(): Promise<TopbarNotif[]> {
  return withCurrentTenant(async (db: Tx) => {
    // ── notifications ─────────────────────────────────────────────────────────
    const lowStock = (await db.execute(sql`
      select p.title as "title", sum(il.available)::int as "stock"
      from inventory_levels il
      join product_variants v on v.id = il.variant_id
      join products p        on p.id = v.product_id
      where p.archived_at is null
      group by p.id, p.title
      having sum(il.available) <= ${LOW_STOCK_THRESHOLD}
      order by 2 asc
      limit 3
    `)) as unknown as { title: string; stock: number }[];

    // No order count here any more (2026-11-16). It was `status = 'baru'`, which includes prepaid
    // orders still waiting on the BUYER, so the bell said "12 pesanan baru" while the sidebar badge
    // said 7 and the link opened "Semua". The topbar now builds that row from `navCounts.perluDikirim`
    // — the sidebar's own number (`getPerluDikirimCount`) — so the two cannot disagree.
    const notifs: TopbarNotif[] = [];
    for (const r of lowStock) {
      notifs.push({
        id: `stock-${r.title}`,
        title: `Stok “${r.title}” menipis`,
        sub: `Sisa ${Number(r.stock)} unit`,
        href: "/produk/inventori",
      });
    }

    return notifs;
  });
}
