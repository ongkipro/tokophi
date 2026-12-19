import "server-only";
import { getBalance } from "@/lib/data/ledger";

// Topbar facts: the merchant's balance.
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

// The bell moved to `lib/data/notifications.ts` (the notification centre, 2026-12-19).
export type TopbarData = { balance: Balance & { hasHistory: boolean } };

export async function getTopbarData(): Promise<TopbarData> {
  // The balance is `getBalance()` — never re-derived here (COD-FIN-1206 D8). This file used to carry
  // its own copy of the ledger sum; two copies of a money query are two places to fix the next time
  // the ledger's meaning changes, and the chip and /saldo would then disagree about the same number.
  const bal = await getBalance();
  return {
    balance: {
      available: bal.available,
      pending: bal.pending,
      returned: bal.returned,
      // SOM-6a: the ledger is history; a store that never had a row shows no chip at all.
      hasHistory: bal.entries > 0,
    },
  };
}
