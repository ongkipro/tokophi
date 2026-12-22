import Link from "next/link";
import { getBilling, getMyInvoices, getOwedCodeDiscount } from "@/lib/data/billing";
import { getPendingSubscription } from "@/lib/actions/billing";
import { getPlatformChannels } from "@/lib/actions/payment-settings";
import { IDR, NO_FIGURE } from "@tokophi/lib/format";
import { BILLING, subscriptionCharge } from "@tokophi/lib/billing";
import { getSubscriptionPpnEnabled } from "@/lib/data/platform-finance";
import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Badge } from "@tokophi/ui/badge";
import { CheckCircle2, Sparkles, Receipt, Printer, ReceiptText, CircleCheck, Clock3, TriangleAlert, type LucideIcon } from "lucide-react";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { BILLING_TONE } from "@/components/admin/keuangan/board-status";
import { PaySubscription } from "@/components/admin/pengaturan/pay-subscription";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; variant: React.ComponentProps<typeof Badge>["variant"] }> = {
  trial: { label: "Masa uji coba", variant: "warning" },
  active: { label: "Aktif", variant: "success" },
  past_due: { label: "Menunggu pembayaran", variant: "warning" },
  suspended: { label: "Ditangguhkan", variant: "destructive" },
};

export default async function LanggananPage() {
  const [bill, invoices, pending, channels] = await Promise.all([getBilling(), getMyInvoices(), getPendingSubscription(), getPlatformChannels()]);
  const ppnOn = await getSubscriptionPpnEnabled();
  // ADR 0020 — which code the owed discount comes from (the amount itself is already in `bill`).
  const owed = bill && bill.codeDiscountIdr > 0 ? await getOwedCodeDiscount() : { code: null, discountIdr: 0 };
  const paid = invoices.filter((i) => i.status === "dibayar");
  const paidTotal = paid.reduce((a, i) => a + i.amount, 0);
  // The caption reads the STORED tax, not the toggle: history may mix PPN-era and flat invoices,
  // and "(termasuk PPN)" over a purely flat history would be the derived-faktur lie all over again.
  const paidTax = paid.reduce((a, i) => a + i.taxIdr, 0);
  const st0 = bill ? STATUS[bill.status] : STATUS.active;
  // ⚠️ The same rule the layout banner follows (app/(admin)/layout.tsx): a store WE locked — a
  // suspension by an operator, or a fresh signup awaiting review — is not a bill. This page read only
  // `bill.status` and told both "Bayar Rp… untuk mengaktifkan kembali", which unlocks nothing. The
  // money sentences below now read `billingStatus` (what the MONEY says) and the lock gets its reason.
  const lockedByUs = !!bill && (bill.operatorSuspended || bill.pendingApproval);
  const money = bill?.billingStatus;
  // The badge and the Status box say what LOCKED the store (same words as the sidebar chip, from
  // `computeBilling`'s own `label`): a store under review read "Ditangguhkan" in red here while the
  // sidebar beside it said "Menunggu review".
  const st = bill && lockedByUs
    ? { label: bill.label, variant: bill.pendingApproval ? STATUS.trial.variant : STATUS.suspended.variant }
    : st0;
  // Glyph + word, never colour alone (the shared status vocabulary, UI-POLISH-1221).
  const INV_STATUS: Record<string, { label: string; tone: StatusTone; icon: LucideIcon }> = {
    dibayar: { label: "Lunas", tone: "good", icon: CircleCheck },
    menunggu: { label: "Menunggu", tone: "warn", icon: Clock3 },
    gagal: { label: "Gagal", tone: "bad", icon: TriangleAlert },
  };
  // The plan's cell takes the tone of what LOCKED the store when we did (same rule as `st` above).
  const planTone = bill ? (lockedByUs ? (bill.pendingApproval ? BILLING_TONE.trial : BILLING_TONE.suspended) : BILLING_TONE[bill.status]) : null;
  // A comp (Task 8.26, migration 0113) is a Rp0 invoice already `dibayar` — the STATUS badge says
  // "Lunas" truthfully (nothing is owed) but the kind is a gift, not a payment, so the Jenis column
  // says so. The cycle is READ from the row (ADR 0020): guessing it from the amount broke the moment
  // prices moved — a Rp1.713.600 annual invoice is under the old "≥ Rp2jt = Tahunan" line.
  const jenis = invoiceKindLabel;
  const fmtDue = bill?.dueDate ? new Date(bill.dueDate).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" }) : "—";

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2"><Sparkles aria-hidden className="size-4 text-primary" /> Paket {BILLING.PLAN_NAME}</CardTitle>
            {bill && planTone ? <StatusCell tone={planTone.tone} icon={planTone.icon} weight="soft">{st.label}</StatusCell> : <Badge variant="secondary">—</Badge>}
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">Satu paket, <span className="font-medium text-foreground">semua fitur terbuka</span> — tanpa batasan tingkat.</p>
            {bill && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-muted/60 p-3">
                  <p className="text-xs text-muted-foreground">Status</p>
                  <p className="mt-0.5 font-medium">{st.label}</p>
                </div>
                <div className="rounded-lg bg-muted/60 p-3">
                  <p className="text-xs text-muted-foreground">{bill.status === "trial" ? "Sisa uji coba" : bill.status === "active" ? "Perpanjang dalam" : "Tenggat"}</p>
                  <p className="mt-0.5 font-medium tabular-nums">{bill.status === "suspended" ? NO_FIGURE : `${bill.daysLeft} hari`}</p>
                </div>
                <div className="rounded-lg bg-muted/60 p-3">
                  <p className="text-xs text-muted-foreground">Tagihan berikutnya</p>
                  <p className="mt-0.5 font-medium tabular-nums">{IDR(subscriptionCharge(bill.nextAmount, ppnOn).total)}</p>
                  {bill.codeDiscountIdr > 0 && (
                    <p className="text-xs text-success tabular-nums text-success">Potongan kode {owed.code} −{IDR(bill.codeDiscountIdr)} (tagihan pertama)</p>
                  )}
                  {/* The line that shows the arithmetic behind the total above it: two amounts,
                      59,66px of ink movement at 1440px, under a total that was already tabular. */}
                  {/* OFF shows NOTHING here (owner 2026-08-24): with the toggle off the total IS the
                      price — any PPN sentence, even a reassuring one, is a caption about a tax that
                      does not apply. The arithmetic line exists only when there is arithmetic. */}
                  {ppnOn && (
                    <p className="text-xs text-muted-foreground tabular-nums">{IDR(bill.nextAmount)} + PPN 11% ({IDR(subscriptionCharge(bill.nextAmount, true).taxIdr)})</p>
                  )}
                </div>
              </div>
            )}
            {/* Each of these four sentences carries a date and an amount, and the one on screen is
                chosen by the billing status — so the paragraph is rewritten from underneath. 17,28px
                at 1440px, 35,38px at 390px where it wraps to three lines. */}
            <p className="text-xs text-muted-foreground tabular-nums">
              {bill?.pendingApproval && `${bill.suspendedReason ?? "Toko sedang ditinjau."} Penyimpanan aktif setelah disetujui — tidak ada yang perlu dibayar untuk ini. `}
              {bill?.operatorSuspended && !bill.pendingApproval && `Toko ditangguhkan oleh TokoΦ (mode baca-saja)${bill.suspendedReason ? ` — alasan: ${bill.suspendedReason}` : ""}. Membayar tagihan tidak membuka penangguhan ini; hubungi kami lewat menu Bantuan. `}
              {bill && money === "trial" && (bill.codeDiscountIdr > 0
                ? `Uji coba gratis berakhir ${fmtDue}. Tagihan pertama ${IDR(bill.nextAmount)} — sudah dipotong ${IDR(bill.codeDiscountIdr)} dari kode ${owed.code}; selanjutnya ${IDR(BILLING.MONTHLY_IDR)}/bulan.`
                : `Uji coba gratis berakhir ${fmtDue}. Lanjutkan ${IDR(bill.nextAmount)}/bulan, atau bayar tahunan dan hemat ${BILLING.ANNUAL_DISCOUNT_PCT}%.`)}
              {bill && money === "active" && `Periode berjalan berakhir ${fmtDue}. Tagihan berikutnya ${IDR(bill.nextAmount)}.`}
              {bill && money === "past_due" && `Jatuh tempo ${fmtDue}. Bayar sebelum masa tenggang ${BILLING.GRACE_DAYS} hari habis agar toko tidak ditangguhkan.`}
              {bill && money === "suspended" && !lockedByUs && `Toko ditangguhkan (mode baca-saja). Bayar ${IDR(bill.nextAmount)} untuk mengaktifkan kembali. Storefront tetap online.`}
              {bill && lockedByUs && (money === "suspended" || money === "past_due") && `Terpisah dari itu, tagihan langganan ${IDR(bill.nextAmount)} juga belum dibayar — membayarnya mengaktifkan langganan, tetapi tidak membuka ${bill.pendingApproval ? "peninjauan" : "penangguhan"} ini.`}
            </p>
            {bill && !bill.comped && <PaySubscription firstInvoicePaid={bill.firstInvoicePaid} codeDiscountIdr={bill.codeDiscountIdr} discountCode={owed.code} pending={pending} channels={channels} ppnEnabled={ppnOn} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ReceiptText aria-hidden className="size-4 text-primary" /> Rincian harga</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Row label="Uji coba gratis" value={`${BILLING.TRIAL_DAYS} hari`} />
            <Row label="Bulanan" value={`${IDR(BILLING.MONTHLY_IDR)}/bln`} />
            <Row label={`Tahunan (hemat ${BILLING.ANNUAL_DISCOUNT_PCT}%)`} value={`${IDR(BILLING.ANNUAL_MONTHLY_IDR)}/bln`} accent />
            {bill && bill.codeDiscountIdr > 0 && <Row label={`Potongan kode ${owed.code} (tagihan pertama)`} value={`−${IDR(bill.codeDiscountIdr)}`} accent />}
            <div className="border-t pt-3">
              {ppnOn && <Row label="PPN" value="11%" />}
              <Row label={ppnOn ? "Total bulanan (termasuk PPN)" : "Total bulanan"} value={IDR(subscriptionCharge(BILLING.MONTHLY_IDR, ppnOn).total)} />
            </div>
            {ppnOn ? (
              <p className="text-xs text-muted-foreground tabular-nums">Harga di atas belum termasuk PPN 11% — ditambahkan saat pembayaran. Bayar tahunan {IDR(subscriptionCharge(BILLING.ANNUAL_IDR, true).total)} (termasuk PPN) · langsung dari trial dapat 13 bulan (1 gratis).</p>
            ) : (
              <p className="text-xs text-muted-foreground tabular-nums">Bayar tahunan {IDR(BILLING.ANNUAL_IDR)} · langsung dari trial dapat 13 bulan (1 gratis).</p>
            )}
            <div className="border-t pt-3 space-y-1.5 text-xs text-muted-foreground">
              {["Semua fitur (produk, order, diskon, CRM, analitik, dll)", "Kurir & pembayaran terintegrasi", "Storefront + custom domain"].map((f) => (
                <p key={f} className="flex items-start gap-1.5"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />{f}</p>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* payment history + invoices */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2"><Receipt aria-hidden className="size-4 text-primary" /> Riwayat pembayaran</CardTitle>
          <span className="text-sm text-muted-foreground">Total dibayar: <span className="font-semibold tabular-nums text-foreground">{IDR(paidTotal)}</span>{paidTax > 0 && <span className="text-xs"> (termasuk PPN {IDR(paidTax)})</span>}</span>
        </CardHeader>
        <CardContent className="p-0">
          {invoices.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-muted-foreground">Belum ada tagihan.</p>
          ) : (
            <div>
              {/* each invoice row is a link → its full invoice page (pay if unpaid, print if paid) */}
              <div className="hidden border-b px-6 py-2 text-xs text-muted-foreground sm:grid sm:grid-cols-[1.3fr_1fr_1fr_0.9fr_1fr_auto] sm:gap-2">
                <span>No. Faktur</span><span>Jenis</span><span className="text-right">Jumlah</span><span className="sm:pl-3">Status</span><span>Tanggal</span><span className="w-16 text-right">Aksi</span>
              </div>
              {invoices.map((inv) => (
                <Link key={inv.number} href={`/faktur/${inv.number}`} className="grid grid-cols-2 gap-x-2 gap-y-1 border-b px-6 py-3 text-sm transition-colors last:border-0 hover:bg-muted/40 sm:grid-cols-[1.3fr_1fr_1fr_0.9fr_1fr_auto] sm:items-center">
                  <span className="font-mono text-xs">{inv.number}</span>
                  <span className="text-right text-muted-foreground sm:text-left">{jenis(inv)}</span>
                  <span className="text-right tabular-nums">{IDR(inv.amount)}</span>
                  <span className="sm:pl-3"><StatusCell tone={INV_STATUS[inv.status].tone} icon={INV_STATUS[inv.status].icon} weight="soft">{INV_STATUS[inv.status].label}</StatusCell></span>
                  {/* A COLUMN of dates: 14,64–17,77px apart row to row, so the issue dates never
                      lined up under each other. */}
                  <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">{new Date(inv.issuedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" })}</span>
                  <span className={`flex items-center justify-end gap-1 text-xs font-medium ${inv.status === "menunggu" ? "text-primary" : "text-muted-foreground"}`}>
                    {inv.status === "menunggu" ? "Bayar" : inv.status === "dibayar" ? <><Printer className="size-3.5" /> Cetak</> : "Lihat"}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// Jenis of one invoice row: the kind, then the STORED cycle. Only seeded legacy rows (cycle NULL) fall
// back to the amount, against the prices those rows were written at.
function invoiceKindLabel(inv: { amount: number; kind: string | null; cycle: string | null }): string {
  if (inv.kind === "comp") return "Gratis";
  if (inv.cycle === "annual") return "Tahunan";
  if (inv.cycle === "monthly") return "Bulanan";
  return inv.amount >= 1_000_000 ? "Tahunan" : "Bulanan";
}

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-medium tabular-nums ${accent ? "text-success" : ""}`}>{value}</span>
    </div>
  );
}
