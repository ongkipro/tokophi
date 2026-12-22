import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getSession } from "@/lib/auth";
import { getFaktur } from "@/lib/data/billing";
import { getInvoicePayment } from "@/lib/actions/billing";
import { IDR } from "@tokophi/lib/format";
import { BILLING } from "@tokophi/lib/billing";
import { PrintButton } from "@/components/admin/print-button";
import { PaymentView } from "@/components/admin/pengaturan/pay-subscription";

export const dynamic = "force-dynamic";

// The cycle is READ from the row (ADR 0020). It used to be guessed from the amount (≥ Rp2jt = annual,
// ≤ Rp100rb = "bulan pertama"), which mislabels every invoice the moment prices move: Rp1.713.600 is an
// annual bill and Rp78.500 is a discounted monthly one. Only seeded legacy rows (cycle NULL) fall back.
const jenis = (inv: { cycle: string | null; kind: string | null; amount: number }) =>
  inv.kind === "comp" ? "Masa langganan gratis dari TokoΦ"
  : inv.cycle === "annual" ? "Langganan Tahunan"
  : inv.cycle === "monthly" ? "Langganan Bulanan"
  : inv.amount >= 1_000_000 ? "Langganan Tahunan" : "Langganan Bulanan";
const fmt = (d: Date | string) => new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

export default async function FakturPage({ params }: { params: Promise<{ number: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const { number } = await params;
  const data = await getFaktur(number);
  if (!data) notFound();
  const { invoice: inv, store, owner } = data;
  const paid = inv.status === "dibayar";
  // STORED breakdown (0101), never a derivation: since the platform PPN toggle exists, dividing by
  // 1,11 would invent tax on an invoice that billed none. Historical rows were backfilled by 0101.
  const ppn = inv.taxIdr;
  const base = inv.amount - ppn; // DPP actually billed (after any code discount)
  const total = inv.amount;
  // ADR 0020 — a signup-code discount is a stored fact of the row (0119), printed as its own line. The
  // list price is recovered from the row alone, never from today's price list.
  const discount = inv.codeDiscountIdr;
  const listPrice = base + discount;
  const payment = inv.status === "menunggu" ? await getInvoicePayment(number) : null;

  return (
    <div className="min-h-screen bg-muted/30 p-4 sm:p-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-[800px] space-y-4">
        {/* toolbar (hidden on print) */}
        <div className="flex items-center justify-between print:hidden">
          <Link href="/akun/langganan" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Kembali ke Langganan
          </Link>
          <PrintButton />
        </div>

        {/* unpaid → continue payment (VA / QRIS) */}
        {inv.status === "menunggu" && (
          <div className="rounded-lg border bg-background p-4 shadow-sm print:hidden">
            <p className="mb-2 text-sm font-semibold">Lanjutkan pembayaran</p>
            {payment && (payment.virtualAccount || payment.qrImage || payment.paymentUrl) ? (
              <PaymentView detail={payment} />
            ) : (
              <p className="text-sm text-muted-foreground">Tagihan ini menunggu pembayaran. Buat instruksi pembayaran dari <a href="/akun/langganan" className="font-medium text-primary underline">halaman Langganan</a>.</p>
            )}
            <p className="mt-2 text-xs text-muted-foreground">Langganan aktif otomatis setelah pembayaran diterima. Halaman ini akan menampilkan status <b>Lunas</b> setelahnya.</p>
          </div>
        )}

        {/* faktur sheet */}
        <div className="rounded-lg border bg-background p-8 shadow-sm print:border-0 print:shadow-none sm:p-10">
          {/* header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-6">
            <div>
              <div className="text-2xl font-bold tracking-tight">TokoΦ</div>
              <p className="text-sm text-muted-foreground">Platform commerce · tokophi.com</p>
            </div>
            <div className="text-right">
              <div className="text-lg font-bold tracking-tight">FAKTUR</div>
              <div className="font-mono text-sm text-muted-foreground">{inv.number}</div>
              {/* Three states, not two: a `gagal` invoice (expired, or cancelled by the seller) printed
                  "MENUNGGU PEMBAYARAN" while the Langganan list beside it said "Gagal". */}
              <div className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${paid ? "bg-success/12 text-success" : inv.status === "gagal" ? "bg-destructive/12 text-destructive" : "bg-warning/12 text-warning"}`}>
                {paid ? "LUNAS" : inv.status === "gagal" ? "GAGAL / DIBATALKAN" : "MENUNGGU PEMBAYARAN"}
              </div>
            </div>
          </div>

          {/* meta */}
          <div className="grid grid-cols-2 gap-6 py-6 text-sm">
            <div>
              <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">Ditagihkan kepada</div>
              <div className="font-semibold">{store.name}</div>
              <div className="text-muted-foreground">{owner.name ?? owner.email}</div>
              <div className="text-muted-foreground">{owner.email}</div>
              {store.city && <div className="text-muted-foreground">{store.city}</div>}
            </div>
            <div className="text-right">
              <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">Tanggal terbit</div>
              <div>{fmt(inv.issuedAt)}</div>
              {inv.paidAt && <><div className="mt-2 text-xs font-medium uppercase text-muted-foreground">Tanggal bayar</div><div>{fmt(inv.paidAt)}</div></>}
              {inv.virtualAccount && <><div className="mt-2 text-xs font-medium uppercase text-muted-foreground">Virtual Account</div><div className="font-mono">{inv.virtualAccount}</div></>}
            </div>
          </div>

          {/* line items */}
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y text-left text-xs uppercase text-muted-foreground">
                <th className="py-2.5 font-medium">Deskripsi</th>
                <th className="py-2.5 text-right font-medium">Jumlah</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b">
                <td className="py-3">
                  <div className="font-medium">Paket {BILLING.PLAN_NAME}</div>
                  <div className="text-xs text-muted-foreground">{jenis(inv)} — semua fitur</div>
                </td>
                <td className="py-3 text-right tabular-nums">{IDR(listPrice)}</td>
              </tr>
              {discount > 0 && (
                <tr className="border-b" data-faktur-discount>
                  <td className="py-3">
                    <div className="font-medium">Potongan kode {inv.discountCode}</div>
                    <div className="text-xs text-muted-foreground">Berlaku sekali, untuk tagihan langganan pertama</div>
                  </td>
                  <td className="py-3 text-right tabular-nums text-success">−{IDR(discount)}</td>
                </tr>
              )}
            </tbody>
          </table>

          {/* total */}
          <div className="flex justify-end pt-4">
            <div className="w-full max-w-[260px] space-y-2 text-sm">
              <div className="flex justify-between text-muted-foreground"><span>Subtotal (DPP)</span><span className="tabular-nums">{IDR(base)}</span></div>
              {/* An invoice created with the toggle OFF carries no tax — a "PPN 11% Rp0" line on a
                  fiscal document reads as a rate that was applied to nothing. Row absent instead. */}
              {ppn > 0 ? (
                <div className="flex justify-between text-muted-foreground"><span>PPN 11%</span><span className="tabular-nums">{IDR(ppn)}</span></div>
              ) : null}
              <div className="flex justify-between border-t pt-2 text-base font-bold"><span>Total</span><span className="tabular-nums">{IDR(total)}</span></div>
            </div>
          </div>

          <p className="mt-8 border-t pt-4 text-center text-xs text-muted-foreground">
            Terima kasih telah berlangganan TokoΦ. Faktur ini sah tanpa tanda tangan · dibuat otomatis oleh sistem.
          </p>
        </div>
      </div>
    </div>
  );
}
