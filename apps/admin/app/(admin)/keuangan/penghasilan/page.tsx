import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { Widget } from "@tokophi/ui/admin/widget";
import { Alert, AlertDescription, AlertTitle } from "@tokophi/ui/alert";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { getEarnings, getChannelMix } from "@/lib/data/finance";
import { addDays, isIsoDay, matchPreset, presetLabel, presetSpan, spanLength, formatSpan, wibDay, type DaySpan } from "@tokophi/lib/date-range";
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

/** Longest span one request may draw (one row per day): a year and a day covers any "this year". */
const MAX_DAYS = 366;

/** `?dari=&sampai=` (WIB days) → the span; the older `?hari=7|30|90` links keep working; else 30 hari. */
function pickSpan(sp: { dari?: string; sampai?: string; hari?: string }, today: string): DaySpan {
  if (isIsoDay(sp.dari) && isIsoDay(sp.sampai) && sp.dari <= sp.sampai && sp.sampai <= today) {
    // Longer than the cap → the LAST `MAX_DAYS` of it, never a silent fall back to 30 hari.
    return spanLength({ from: sp.dari, to: sp.sampai }) <= MAX_DAYS ? { from: sp.dari, to: sp.sampai } : { from: addDays(sp.sampai, -(MAX_DAYS - 1)), to: sp.sampai };
  }
  const legacy = ({ "7": "7d", "30": "30d", "90": "90d" } as const)[sp.hari as "7" | "30" | "90"];
  return presetSpan(legacy ?? "30d", today);
}

export default async function PenghasilanPage({
  searchParams,
}: {
  searchParams: Promise<{ dari?: string; sampai?: string; hari?: string }>;
}) {
  const sp = await searchParams;
  const today = wibDay(new Date());
  const span = pickSpan(sp, today);
  const preset = matchPreset(span, today);
  const periodLabel = preset ? presetLabel(preset).toLowerCase() : formatSpan(span.from, span.to);

  const [rows, channels, mismatches] = await Promise.all([
    getEarnings(span),
    getChannelMix(span),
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
    <div className="space-y-5">
      <PageHeader title="Penghasilan" desc="Omzet dan hasil bersih dari pesanan yang sudah dibayar." />

      <PeriodTabs span={span} preset={preset} today={today} />
      {mismatches.length > 0 && (
        <Alert variant="warning" role="note" className="border-transparent p-4">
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
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label={`Omzet ${periodLabel}`} value={IDR(gross)} />
        <KpiTile label="Potongan (perkiraan)" value={gross - net > 0 ? `−${IDR(gross - net)}` : IDR(0)} />
        <KpiTile label="Hasil bersih (perkiraan)" value={IDR(net)} />
        <KpiTile label="Pesanan dibayar" value={num(orders)} />
      </div>
      <p className="-mt-2 text-xs text-muted-foreground tabular-nums">
        Omzet sudah termasuk ongkir {IDR(shipping)} dan biaya COD yang dibayar pembeli. Potongan = ongkir kurir + biaya COD + biaya admin pembayaran.
      </p>

      <Widget id="penghasilan-harian" title="Penghasilan harian" note="Omzet per hari dari pesanan yang sudah dibayar.">
        {activeDays === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Belum ada penjualan pada periode ini.
          </p>
        ) : (
          <EarningsChart rows={rows} />
        )}
        <div className="mt-4 space-y-1 rounded-lg bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
          <p>
            Pesanan <span className="font-medium text-foreground">batal</span> dan{" "}
            <span className="font-medium text-foreground">retur</span> tidak dihitung — itu bukan penjualan.
          </p>
          {/* Say it on the page, not just in a commit: a merchant reading a 30-day chart where 15 days
              are empty deserves to know whether that is their business or our data. */}
          {activeDays > 0 && activeDays < rows.length && (
            <p>
              <span className="font-medium text-foreground tabular-nums">{num(activeDays)} dari {num(rows.length)} hari</span>{" "}
              ada penjualan. Sisanya benar-benar kosong — bukan data yang hilang.
            </p>
          )}
        </div>
      </Widget>

      {channels.length > 0 && (
        <Widget id="sumber-penjualan" title="Sumber penjualan" note="Dari mana pesanan datang, dihitung per pesanan — bukan perkiraan.">
          <ChannelChart data={channels} />
        </Widget>
      )}
    </div>
  );
}
