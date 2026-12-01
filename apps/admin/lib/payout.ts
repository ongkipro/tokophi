import type { Tx } from "@/lib/tenant";

export type PayoutResult = { ok: boolean; error?: string; payoutId?: string };

/**
 * SOM-6a (ADR 0023): new seller payout requests are closed. Buyer payments go directly to the
 * seller's bank account / own gateway, so TokoΦ no longer accepts new withdrawals or inserts new
 * `payouts` / `ledger_entries` rows. Historic rows remain readable on `/saldo` and `/pencairan`.
 */
export async function requestPayoutInTenant(
  _db: Tx,
  _storeId: string,
  _amount: number,
): Promise<PayoutResult> {
  void _db;
  void _storeId;
  void _amount;
  return {
    ok: false,
    error:
      "Penarikan saldo baru sudah ditutup — pembayaran pembeli kini masuk langsung ke rekening atau akun penjual.",
  };
}
