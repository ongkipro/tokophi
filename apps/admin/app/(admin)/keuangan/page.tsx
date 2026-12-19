import Link from "next/link";
import { ArrowRight, ReceiptText, Wallet } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { Widget } from "@tokophi/ui/admin/widget";
import { DistributionBar } from "@tokophi/ui/admin/distribution-bar";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { DeltaBadge, KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { getFinanceSummary } from "@/lib/data/finance";
import { IDR, num } from "@tokophi/lib/format";
import { BILLING_TONE } from "@/components/admin/keuangan/board-status";
import { TileLink } from "@/components/admin/keuangan/tile-link";

// Keuangan — the summary. It answers ONE question the other finance screens do not: "is my money
// healthy?" It is deliberately NOT a copy of /saldo:
//   Keuangan     → is my money healthy?          (here)
//   Penghasilan  → what did I earn, and why is it not cash yet?
//   Saldo Saya   → what can I withdraw right now?  (its own tabs live inside it)
//   Tagihan      → what do I pay TokoΦ?
// The first version of this menu pointed every row at a /saldo tab — four doors onto one room, the
// same mistake "Perlu Dikirim" was removed for. Pages must complete each other, not repeat.
//
// Every figure is a real query (lib/data/finance.ts). Nothing is a placeholder: a finance screen that
// invents a number is worse than one that does not exist, because the merchant will believe it.
//
// UI-BOARD (P3): the figures are KPI tiles that open the list behind them, and "where did the omzet go"
// is ONE split bar (net vs deductions) instead of two sentences. No figure was added or re-derived:
// the bar's two parts are `netEst` and `deductionsEst`, which sum to `revenue` by definition (view
// `net_est_idr` = revenue − deductions).
export const dynamic = "force-dynamic";

export default async function KeuanganPage() {
  const f = await getFinanceSummary(30);
  // Growth is only meaningful with something to compare against. With no prior period the delta is
  // `null` and the badge goes neutral ("—"), rather than "+100%" or "0%" — both of which would be
  // inventions. `pct()` (inside DeltaBadge) owns the sign, the decimal comma and the typographic minus.
  const delta = f.prevRevenue > 0 ? ((f.revenue - f.prevRevenue) / f.prevRevenue) * 100 : null;
  const billingTone = f.billing ? BILLING_TONE[f.billing.status] : null;

  return (
    <div className="space-y-5">
      <PageHeader title="Keuangan" desc="Ringkasan uang toko — 30 hari terakhir." />

      {/* The two numbers a seller opens this page for (owner 2026-12-06): everything the buyers paid that
          reaches the seller (gross Hak Seller — goods, ongkir and COD fee on Mengantar orders), and what is
          left after Mengantar takes the courier tariff and its COD fee. The net is an ESTIMATE until
          Mengantar settlement is read; it says so. Collected orders only, last 30 days. Each tile opens
          the per-day breakdown of the same 30 days. */}
      <div className="grid gap-4 sm:grid-cols-3">
        <TileLink href="/keuangan/penghasilan?hari=30">
          <KpiTile
            label="Omzet 30 hari"
            badge={<DeltaBadge delta={delta} />}
            value={IDR(f.revenue)}
            caption={<span className="tabular-nums">{delta === null ? "belum ada pembanding" : "vs 30 hari sebelumnya"} · {num(f.orders)} pesanan dibayar</span>}
          />
        </TileLink>
        <TileLink href="/keuangan/penghasilan?hari=30">
          <KpiTile
            label="Hasil bersih (perkiraan)"
            value={IDR(f.netEst)}
            caption={<span className="tabular-nums">{f.deductionsEst > 0 ? `setelah potongan −${IDR(f.deductionsEst)}` : "omzet dikurangi potongan"}</span>}
          />
        </TileLink>
        <TileLink href="/keuangan/penghasilan?hari=30">
          <KpiTile label="Ongkir dibayar pembeli" value={IDR(f.shippingIn)} caption="sudah termasuk dalam omzet" />
        </TileLink>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Widget
          id="arah-omzet"
          title="Ke mana omzet pergi"
          note="Perkiraan, 30 hari · pesanan dibayar"
          action={
            <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/keuangan/penghasilan" />}>
              Rincian per hari <ArrowRight aria-hidden />
            </Button>
          }
        >
          <DistributionBar
            LinkComponent={Link}
            format={(n) => IDR(n)}
            columns={1}
            emptyLabel="Belum ada pesanan dibayar dalam 30 hari terakhir."
            segments={[
              { key: "bersih", label: "Hasil bersih", value: f.netEst, tone: "good", icon: Wallet, href: "/keuangan/penghasilan?hari=30" },
              { key: "potongan", label: "Potongan: ongkir kurir, biaya COD, biaya admin pembayaran", value: f.deductionsEst, tone: "neutral", href: "/keuangan/penghasilan?hari=30" },
            ]}
          />
        </Widget>

        {/* Money that flows the OTHER way — what the seller owes us. A different kind of money, so it is
            its own widget rather than being mixed into the earnings above. */}
        {f.billing && billingTone && (
          <Widget
            id="langganan"
            title="Langganan TokoΦ"
            note={
              <span className="tabular-nums">
                {f.billing.comped
                  ? "Ditanggung platform — tidak ada tagihan."
                  : f.billing.dueDate
                    ? `Jatuh tempo dalam ${f.billing.daysLeft} hari.`
                    : "Belum ada tagihan berjalan."}
              </span>
            }
            action={
              <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/akun/langganan" />}>
                <ReceiptText aria-hidden /> Lihat tagihan
              </Button>
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-2xl font-bold tabular-nums">{IDR(f.billing.nextAmount)}</span>
              <StatusCell tone={billingTone.tone} icon={billingTone.icon} weight="soft">{f.billing.label}</StatusCell>
              {f.billing.codeDiscountIdr > 0 && <StatusCell tone="good" weight="soft">Potongan kode tagihan pertama</StatusCell>}
            </div>
          </Widget>
        )}
      </div>

      {/* SOM-6a: the old platform balance, frozen 1 Des 2026. One quiet widget, never a headline. Each
          figure opens the /saldo tab that lists exactly its rows; `retur` has no list of its own, so it
          is shown and not linked. */}
      <Widget id="saldo-riwayat" title="Riwayat saldo platform" note="Sebelum 1 Des 2026 · hanya catatan">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <HistoryFigure label="Saldo tersedia" value={IDR(f.balance.available)} href="/saldo?tab=mutasi" />
          <HistoryFigure label="Belum dilepas" value={IDR(f.balance.pending)} href="/saldo?tab=proses" />
          <HistoryFigure label="Sudah ditarik" value={IDR(f.balance.withdrawn)} href="/saldo?tab=penarikan" />
          <HistoryFigure label="Ditarik kembali (retur)" value={IDR(f.balance.returned)} />
        </div>
      </Widget>
    </div>
  );
}

function HistoryFigure({ label, value, href }: { label: string; value: string; href?: string }) {
  const body = (
    <>
      <span className="block text-sm text-muted-foreground">{label}</span>
      <span className="mt-1 block text-lg font-semibold tabular-nums">{value}</span>
    </>
  );
  return href ? (
    <Link href={href} className="block min-w-0 rounded-lg bg-muted/50 px-3 py-2.5 transition-colors outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {body}
    </Link>
  ) : (
    <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2.5">{body}</div>
  );
}
