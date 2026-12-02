import { PAYMENT_FEES, channelFeeValue, type FeeKind } from "@tokophi/lib/payment-fees";

export type GatewayChannelInput = {
  code: string;
  label: string;
  kind: string;
  feeType?: "flat" | "pct";
  feeValue?: number;
  feeBase?: "payable" | "omset";
};
export type ManualTransferInput = { enabled: boolean; bankName: string | null };

export type CheckoutPayItem = {
  id: string;
  label: string;
  short: string;
  kind: string;
  desc: string;
  feeType: "flat" | "pct";
  feeValue: number;
  feeBase: "payable" | "omset";
};

export type CheckoutPayGroup = {
  kind: string;
  title: string;
  hint: string;
  items: CheckoutPayItem[];
};

const KIND_ORDER = ["transfer", "qris", "va", "ewallet", "retail"] as const;

const KIND_META: Record<string, { title: string; hint: string }> = {
  transfer: { title: "Transfer bank", hint: "Transfer langsung ke rekening bank penjual (tanpa biaya admin)" },
  qris: { title: "QRIS", hint: "Scan dari e-wallet atau m-banking mana pun" },
  va: { title: "Transfer Bank (Virtual Account)", hint: "Bayar lewat ATM, m-banking, atau internet banking" },
  ewallet: { title: "E-Wallet", hint: "Bayar pakai saldo dompet digital" },
  retail: { title: "Gerai Retail", hint: "Bayar tunai di minimarket" },
};

const payDesc = (kind: string, label: string) =>
  kind === "qris"
    ? "Scan dari semua e-wallet & m-banking"
    : kind === "va"
      ? "Bayar via ATM / m-banking"
      : kind === "ewallet"
        ? `Bayar pakai saldo ${label}`
        : kind === "retail"
          ? `Bayar tunai di gerai ${label}`
          : "Bayar online";

const shortLabel = (label: string, kind: string) =>
  kind === "va" ? label.replace(/^Virtual Account\s+/i, "") : label;

/**
 * Build grouped payment choices for `/checkout` (SOM-1c).
 * Manual bank transfer (`transfer`, Rp0 fee) appears first whenever enabled and complete for the store;
 * gateway channels follow in Indonesian buyer preference order.
 */
export function buildCheckoutPayGroups(
  gatewayChannels: readonly GatewayChannelInput[],
  manualTransfer: ManualTransferInput,
): CheckoutPayGroup[] {
  const payments: CheckoutPayItem[] = [];

  if (manualTransfer.enabled) {
    const bank = manualTransfer.bankName?.trim() || "";
    const hint = bank
      ? `Transfer langsung ke rekening ${bank} penjual (tanpa biaya admin)`
      : KIND_META.transfer.hint;
    payments.push({
      id: "transfer",
      label: "Transfer Bank",
      short: "Transfer Bank",
      kind: "transfer",
      desc: hint,
      feeType: "flat",
      feeValue: 0,
      feeBase: "payable",
    });
  }

  for (const c of gatewayChannels) {
    const fee = PAYMENT_FEES[c.kind as FeeKind];
    const hasExplicitFee = typeof c.feeValue === "number";
    payments.push({
      id: c.code,
      label: c.label,
      short: shortLabel(c.label, c.kind),
      kind: c.kind,
      desc: payDesc(c.kind, c.label),
      feeType: hasExplicitFee ? (c.feeType ?? "flat") : (fee?.type ?? "flat"),
      feeValue: hasExplicitFee ? c.feeValue! : (fee ? channelFeeValue(fee.kind, c.code) : 0),
      feeBase: hasExplicitFee ? (c.feeBase ?? "payable") : (fee?.base ?? "payable"),
    });
  }

  return KIND_ORDER.map((kind) => {
    const items = payments.filter((p) => p.kind === kind);
    const meta = KIND_META[kind];
    const hint = kind === "transfer" && items[0] ? items[0].desc : meta.hint;
    return { kind, title: meta.title, hint, items };
  }).filter((g) => g.items.length > 0);
}
