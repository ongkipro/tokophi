export type BankTransferNotice = {
  title: string;
  body: string;
  href: string;
  cta: string;
};

/**
 * Pure rule for the Seller Dashboard empty-bank banner (SOM-1c, PAYMENT_PLUGIN_SPEC §2).
 * Shown ONLY to viewers who can fix it (`settings:write`) when the store has not completed
 * its bank account (`bank_name`, `bank_account`, `bank_holder`).
 */
export function bankTransferNotice(args: {
  canWriteSettings: boolean;
  bankComplete: boolean;
}): BankTransferNotice | null {
  if (!args.canWriteSettings || args.bankComplete) return null;
  return {
    title: "Isi rekening untuk menerima transfer",
    body: "Lengkapi rekening bank toko agar pembeli bisa membayar lewat Transfer Bank langsung ke rekening Anda.",
    href: "/pengaturan?section=rekening",
    cta: "Isi rekening",
  };
}
