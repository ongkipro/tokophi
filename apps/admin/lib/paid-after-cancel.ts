// "Lunas setelah batal": the buyer's money arrived on an order that is already `batal`/`retur`.
//
// How it happens: a plugin payment (QRIS/VA through the store's own gateway account) is settled by its
// callback or Advice AFTER the seller cancelled — `plugin-payment-settlement.ts` marks the payment
// `berhasil` and deliberately leaves the order terminal. Since SOM-6a the platform writes no `refunds`
// row (seller-owned money), so nothing else on the order page says that this money must go back.
//
// Pure so the rule is tested without a database or a browser. COD is excluded: COD cash is collected at
// the door, and a cancelled COD order never collects. A `refunds` row (pre-SOM-6a history) already has
// its own block on the page, so it is not repeated here.

export type PaidAfterCancelInput = {
  orderStatus: string;
  payment: { status: string; method: string; provider: string | null } | null;
  hasRefundRecord: boolean;
};

export type PaidAfterCancel = { title: string; body: string } | null;

export function paidAfterCancel(i: PaidAfterCancelInput): PaidAfterCancel {
  if (i.orderStatus !== "batal" && i.orderStatus !== "retur") return null;
  if (!i.payment || i.payment.status !== "berhasil") return null;
  if (i.payment.method === "cod") return null;
  if (i.hasRefundRecord) return null;

  const where =
    i.payment.method === "transfer"
      ? "dari rekening bank toko Anda"
      : "dari akun payment gateway toko Anda (misalnya dasbor AutoLaris)";
  return {
    title: i.orderStatus === "batal" ? "Pembeli sudah membayar, tapi pesanan dibatalkan" : "Pembeli sudah membayar, tapi pesanan diretur",
    body: `Uang pembeli masuk ke toko Anda dan perlu dikembalikan ${where}. TokoΦ tidak memegang dana ini dan tidak mengembalikannya otomatis. Hubungi pembeli lewat WhatsApp untuk mengatur pengembaliannya.`,
  };
}
