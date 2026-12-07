import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Card } from "@tokophi/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@tokophi/ui/alert";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { getEarnings, getChannelMix, type Period } from "@/lib/data/finance";
import { getReconciliationMismatches } from "@/lib/data/reconciliation";
import { IDR, num } from "@tokophi/lib/format";
import { PeriodTabs } from "./period-tabs";
import { EarningsChart } from "@/components/admin/keuangan/earnings-chart";
import { ChannelChart } from "@/components/admin/channel-chart";

// Penghasilan — "what did I earn, and why is it not cash yet?"
//
// Shopee and Tokopedia both split this from Saldo, and the split is real rather than cosmetic:
// EARNINGS include money the platform is still holding; a BALANCE is only what you can take today.
// A seller asking "I sold 47 orders, where is my money?" is asking THIS page, not /saldo — and the
// answer ("held until the order reaches selesai") is the whole reason the page exists.
export const dynamic = "force-dynamic";

const PERIODS: Period[] = [7, 30, 90];

export default async function PenghasilanPage({
  searchParams,
}: {
  searchParams: Promise<{ hari?: string }>;
}) {
  const sp = await searchParams;
  const raw = Number(sp.hari);
  const days: Period = (PERIODS as number[]).includes(raw) ? (raw as Period) : 30;

  const [rows, channels, mismatches] = await Promise.all([
    getEarnings(days),
    getChannelMix(days),
    getReconciliationMismatches(),
  ]);
  const gross = rows.reduce((a, r) => a + r.gross, 0);
  const net = rows.reduce((a, r) => a + r.net, 0);
  const shipping = rows.reduce((a, r) => a + r.shipping, 0);
  const orders = rows.reduce((a, r) => a + r.orders, 0);
  // `rows` now spans EVERY day in the window (zero-filled for the chart), so "how many days did I
  // actually sell?" is a real question its length can no longer answer.
  const activeDays = rows.filter((r) => r.orders > 0).length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader title="Penghasilan" desc="Omzet dan hasil bersih dari pesanan yang sudah dibayar." />

      <PeriodTabs days={days} />
      {mismatches.length > 0 && (
        <Alert variant="warning" role="note" className="p-4">
          <AlertTriangle aria-hidden />
          <AlertTitle>{num(mismatches.length)} pesanan perlu direkonsiliasi</AlertTitle>
          <AlertDescription>
            Periksa alokasi checkout, biaya admin yang kita tagihkan, dan ledger pada{" "}
            {mismatches.slice(0, 3).map((row, index) => (
              <span key={row.orderNumber}>
                {index > 0 && ", "}
                <Link className="font-medium text-foreground underline" href={`/pesanan/${row.orderNumber}`}>
                  {row.orderNumber}
                </Link>
              </span>
            ))}
            {mismatches.length > 3 && `, serta ${num(mismatches.length - 3)} lainnya`}.
          </AlertDescription>
        </Alert>
      )}

      {/* Gross → deductions → net, the order a seller reconciles with their Mengantar wallet. The net is an
          ESTIMATE (booking tariff or quoted ongkir, the order's own 3,33 % COD fee, plugin admin fee)
          until Mengantar settlement is read. The frozen platform balance is history; it lives on /saldo. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground tabular-nums">Omzet {days} hari</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{IDR(gross)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Potongan (perkiraan)</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-muted-foreground">{gross - net > 0 ? `−${IDR(gross - net)}` : IDR(0)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Hasil bersih (perkiraan)</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{IDR(net)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Pesanan dibayar</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{num(orders)}</p>
        </Card>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground tabular-nums">
        Omzet sudah termasuk ongkir {IDR(shipping)} dan biaya COD yang dibayar pembeli. Potongan = ongkir kurir + biaya COD + biaya admin pembayaran.
      </p>

      <Card className="p-5">
        <p className="text-sm font-medium">Penghasilan harian</p>
        <p className="mb-3 text-xs text-muted-foreground">
          Omzet per hari dari pesanan yang sudah dibayar.
        </p>
        {activeDays === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Belum ada penjualan pada periode ini.
          </p>
        ) : (
          <EarningsChart rows={rows} />
        )}
        <div className="mt-3 space-y-1 border-t pt-3 text-xs text-muted-foreground">
          <p>
            Pesanan <span className="font-medium text-foreground">batal</span> dan{" "}
            <span className="font-medium text-foreground">retur</span> tidak dihitung — itu bukan penjualan.
          </p>
          {/* Say it on the page, not just in a commit: a merchant reading a 30-day chart where 15 days
              are empty deserves to know whether that is their business or our data. */}
          {activeDays > 0 && activeDays < rows.length && (
            <p>
              <span className="font-medium text-foreground">{num(activeDays)} dari {num(rows.length)} hari</span>{" "}
              ada penjualan. Sisanya benar-benar kosong — bukan data yang hilang.
            </p>
          )}
        </div>
      </Card>

      {channels.length > 0 && (
        <Card className="p-5">
          <p className="text-sm font-medium">Sumber penjualan</p>
          <p className="mb-4 text-xs text-muted-foreground">
            Dari mana pesanan datang, dihitung per pesanan — bukan perkiraan.
          </p>
          <ChannelChart data={channels} />
        </Card>
      )}
    </div>
  );
}
