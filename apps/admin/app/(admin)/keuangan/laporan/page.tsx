import { readGate } from "@/lib/read-gate";
import Link from "next/link";
import { Download, FileSpreadsheet, HandCoins, ReceiptText, ShoppingBag, CreditCard, Landmark } from "lucide-react";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { Widget } from "@tokophi/ui/admin/widget";
import { Button } from "@tokophi/ui/button";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { ListPagination } from "@tokophi/ui/admin/list-pagination";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { IDR, num } from "@tokophi/lib/format";
import { formatSpan, matchPreset, presetLabel, wibDay } from "@tokophi/lib/date-range";
import { pickSpan } from "@/lib/day-span";
import { getFinanceReport, REPORT_PAGE_SIZE } from "@/lib/data/finance-report";
import {
  ARM_LABEL,
  DANA_LABEL,
  DESTINATION_LABEL,
  METHOD_LABEL,
  type Dana,
  type Destination,
  type ReportRow,
} from "@/lib/data/finance-report-model";
import { OrderStatusBadge } from "@/components/admin/order-status";
import type { OrderStatus } from "@/lib/types/domain";
import { PeriodPicker } from "@/components/admin/keuangan/period-picker";

// Laporan Transaksi (FIN-REPORT-1220) — one row per order, every rupiah named: what the buyer paid,
// what the Seller is entitled to, what third parties take back (estimates), the affiliate's commission,
// HPP and margin. TokoΦ holds none of this money; the "Dana masuk ke" column says where it went.
// Totals sum PAID orders only (not batal/retur) — the same set as Keuangan and Penghasilan; the table
// shows every order of the period so nothing disappears. Spec: specs/docs/tasks/2026-12-20-finance-report.md
export const dynamic = "force-dynamic";

const DANA_TONE: Record<Dana, StatusTone> = {
  dibayar: "good",
  cod_kurir: "progress",
  belum_dibayar: "warn",
  batal: "done",
  retur: "bad",
  refund: "neutral",
};

/** Money or "—": a figure with no source is never a number. */
const money = (v: number | null | undefined) => (v == null ? "—" : IDR(v));
const minus = (v: number | null | undefined) => (v == null ? "—" : v > 0 ? `−${IDR(v)}` : IDR(0));
const dateTime = (d: Date) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);

function DanaCell({ r }: { r: ReportRow }) {
  return <StatusCell tone={DANA_TONE[r.dana]} weight="soft">{DANA_LABEL[r.dana]}</StatusCell>;
}

function HppCell({ r }: { r: ReportRow }) {
  if (r.hpp == null) return <span className="text-muted-foreground" title="Harga modal belum diisi pada salah satu varian">—</span>;
  return (
    <span>
      {IDR(r.hpp)}
      {r.hppState === "estimasi" && <span className="ml-1 text-xs text-muted-foreground">(estimasi)</span>}
    </span>
  );
}

function Flag({ r }: { r: ReportRow }) {
  const label = ARM_LABEL[r.arm];
  return label ? <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{label}</span> : null;
}

function InvoiceLink({ id, name, q }: { id: string; name: string; q: string }) {
  return (
    <Button size="sm" variant="outline" nativeButton={false} aria-label={`Invoice komisi ${name}`} render={<Link href={`/invoice-komisi/${id}?${q}`} />}>
      <ReceiptText aria-hidden /> Invoice
    </Button>
  );
}

function discountOf(r: ReportRow) {
  return r.arm === "lama" ? r.discount : (r.goodsDiscount ?? 0) + (r.shippingDiscount ?? 0);
}

function BreakdownTable({ title, rows }: { title: string; rows: { key: string; label: string; orders: number; total: number; entitlement: number }[] }) {
  return (
    <Widget icon={title.startsWith("Per metode") ? CreditCard : Landmark} id={`laporan-${title.toLowerCase().replace(/\s+/g, "-")}`} title={title} note="Pesanan yang sudah dibayar">
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Belum ada pesanan dibayar pada periode ini.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{title.startsWith("Per metode") ? "Metode" : "Dana masuk ke"}</TableHead>
              <TableHead className="text-right">Pesanan</TableHead>
              <TableHead className="text-right">Total pembeli</TableHead>
              <TableHead className="text-right">Hak Seller</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((b) => (
              <TableRow key={b.key}>
                <TableCell className="whitespace-normal">{b.label}</TableCell>
                <TableCell className="text-right tabular-nums">{num(b.orders)}</TableCell>
                <TableCell className="text-right tabular-nums">{IDR(b.total)}</TableCell>
                <TableCell className="text-right tabular-nums">{IDR(b.entitlement)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Widget>
  );
}

export default async function LaporanTransaksiPage({
  searchParams,
}: {
  searchParams: Promise<{ dari?: string; sampai?: string; hari?: string; hal?: string }>;
}) {
  const denied = await readGate("finance:read");
  if (denied) return denied;
  const sp = await searchParams;
  const today = wibDay(new Date());
  const span = pickSpan(sp, today);
  const preset = matchPreset(span, today);
  const periodLabel = preset ? presetLabel(preset) : formatSpan(span.from, span.to);
  const report = await getFinanceReport(span, Number(sp.hal) || 1);
  const c = report.totals.collected;
  const q = `dari=${span.from}&sampai=${span.to}`;

  const discountTotal = c.goodsDiscount + c.shippingDiscount + c.legacyDiscount;
  const byMethod = Object.entries(report.totals.byMethod)
    .map(([key, b]) => ({ key, label: METHOD_LABEL[key] ?? key, ...b }))
    .sort((a, b) => b.total - a.total);
  const byDestination = (Object.entries(report.totals.byDestination) as [Destination, (typeof byMethod)[number]][])
    .map(([key, b]) => ({ ...b, key, label: DESTINATION_LABEL[key] }))
    .sort((a, b) => b.total - a.total);

  const byAffiliate = Object.entries(report.totals.byAffiliate)
    .map(([id, b]) => ({ id, ...b }))
    .sort((a, b) => b.total - a.total);

  return (
    <div className="space-y-5">
      <PageHeader icon={FileSpreadsheet}
        title="Laporan Transaksi"
        desc="Rincian uang setiap pesanan: yang dibayar pembeli, hak Seller, potongan, komisi affiliate, dan HPP."
      >
        <Button nativeButton={false} variant="outline" className="gap-2" render={<a href={`/keuangan/laporan/export?${q}`} download />}>
          <Download className="size-4" aria-hidden /> Unduh CSV
        </Button>
      </PageHeader>

      <PeriodPicker span={span} preset={preset} today={today} />

      <div className="rounded-lg bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
        <p>
          Angka ringkasan menghitung <span className="font-medium text-foreground">{num(c.orders)} pesanan yang sudah dibayar</span> pada{" "}
          {periodLabel.toLowerCase()} (menurut tanggal pesanan, WIB), tanpa batal dan retur — sama dengan Keuangan dan Penghasilan.
          Tabel di bawah menampilkan semua {num(report.totals.allOrders)} pesanan.
        </p>
        <p className="mt-1">Uang pembeli masuk langsung ke rekening, akun pembayaran, atau saldo Mengantar Seller — TokoΦ tidak menyimpan saldo.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Penjualan kotor (barang)" value={IDR(c.goods)} caption="Harga barang sebelum diskon" />
        <KpiTile label="Diskon" value={minus(discountTotal)} caption={c.legacyOrders > 0 ? `Termasuk ${num(c.legacyOrders)} pesanan data lama` : "Diskon barang + diskon ongkir"} />
        <KpiTile label="Ongkir dibebankan" value={IDR(c.shippingCharged)} caption="Dibayar pembeli, setelah diskon ongkir" />
        <KpiTile label="PPN" value={IDR(c.tax)} caption={`Ditambahkan di atas harga: ${IDR(c.taxAdded)}`} />
        <KpiTile label="Hak Seller (omzet)" value={IDR(c.entitlement)} caption={`Total dibayar pembeli ${IDR(c.buyerTotal)}`} />
        <KpiTile
          label="Potongan (perkiraan)"
          value={minus(c.deductionsEst)}
          caption={`Ongkir kurir ${IDR(c.shippingDeductionEst)} · COD ${IDR(c.codDeductionEst)} · admin ${IDR(c.adminFee)}`}
        />
        <KpiTile
          label="HPP (estimasi dari harga modal saat ini)"
          value={c.hppOrders > 0 ? IDR(c.hpp) : "—"}
          caption={
            c.hppUnknownOrders > 0
              ? `${num(c.hppOrders)} pesanan · modal belum diisi di ${num(c.hppUnknownOrders)} pesanan`
              : c.hppEstimatedOrders > 0
                ? `${num(c.hppEstimatedOrders)} pesanan memakai modal saat ini`
                : "Modal tercatat saat pesanan"
          }
        />
        <KpiTile
          label="Margin kotor (perkiraan)"
          value={c.hppOrders > 0 ? IDR(c.margin) : "—"}
          caption={c.hppOrders > 0 ? `Hasil bersih − komisi affiliate − HPP, dari ${num(c.hppOrders)} pesanan` : "Isi harga modal varian untuk melihat margin"}
        />
      </div>
      <p className="-mt-2 text-xs text-muted-foreground tabular-nums">
        Hasil bersih (perkiraan) {IDR(c.netEst)} · komisi affiliate {IDR(c.commissionOwed)} (sudah dibayar {IDR(c.commissionPaid)}) · biaya COD dibayar pembeli {IDR(c.codFee)}.
        Potongan adalah perkiraan sampai rincian pencairan Mengantar dibaca; ongkir retur belum diketahui (—).
      </p>

      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">COD di kurir</p><p className="font-medium tabular-nums">{IDR(report.totals.codInTransit.total)} · {num(report.totals.codInTransit.orders)} pesanan</p></div>
        <div className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">Belum dibayar</p><p className="font-medium tabular-nums">{IDR(report.totals.unpaid.total)} · {num(report.totals.unpaid.orders)} pesanan</p></div>
        <div className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">Batal</p><p className="font-medium tabular-nums">{num(report.totals.cancelled)} pesanan</p></div>
        <div className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">Retur</p><p className="font-medium tabular-nums">{num(report.totals.returned)} pesanan</p></div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BreakdownTable title="Per metode pembayaran" rows={byMethod} />
        <BreakdownTable title="Per tujuan dana" rows={byDestination} />
      </div>

      {byAffiliate.length > 0 && (
        <Widget icon={HandCoins} id="laporan-affiliate" title="Penjualan per affiliate" note="Pesanan yang sudah dibayar" bodyClassName="p-0">
          <ResponsiveTable
            table={
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Affiliate</TableHead>
                    <TableHead className="text-right">Pesanan</TableHead>
                    <TableHead className="text-right">Total pembeli</TableHead>
                    <TableHead className="text-right">Bersih (perk.)</TableHead>
                    <TableHead className="text-right">Komisi</TableHead>
                    <TableHead className="text-right">Sisa untuk toko</TableHead>
                    <TableHead><span className="sr-only">Invoice</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byAffiliate.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell><span className="font-medium">{a.name}</span> <span className="font-mono text-xs text-muted-foreground">{a.code}</span></TableCell>
                      <TableCell className="text-right tabular-nums">{num(a.orders)}</TableCell>
                      <TableCell className="text-right tabular-nums">{IDR(a.total)}</TableCell>
                      <TableCell className="text-right tabular-nums">{IDR(a.netEst)}</TableCell>
                      <TableCell className="text-right tabular-nums">{minus(a.commission)}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{IDR(a.netEst - a.commission)}</TableCell>
                      <TableCell className="text-right"><InvoiceLink id={a.id} name={a.name} q={q} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            }
            cards={byAffiliate.map((a) => (
              <DataCard key={a.id} title={a.name} meta={<span className="font-mono">{a.code}</span>} badge={<InvoiceLink id={a.id} name={a.name} q={q} />}>
                <DataRow label="Pesanan">{num(a.orders)}</DataRow>
                <DataRow label="Total pembeli">{IDR(a.total)}</DataRow>
                <DataRow label="Bersih (perk.)">{IDR(a.netEst)}</DataRow>
                <DataRow label="Komisi">{minus(a.commission)}</DataRow>
                <DataRow label="Sisa untuk toko" strong>{IDR(a.netEst - a.commission)}</DataRow>
              </DataCard>
            ))}
          />
        </Widget>
      )}

      <Widget icon={ShoppingBag} id="laporan-pesanan" title="Pesanan" note={`${num(report.total)} pesanan · ${periodLabel}`} bodyClassName="p-0">
        {report.total === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Belum ada pesanan pada periode ini.</p>
        ) : (
          <>
            <ResponsiveTable
              table={
                <Table className="min-w-[1500px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="sticky left-0 z-10 bg-card">Pesanan</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Dana</TableHead>
                      <TableHead>Dana masuk ke</TableHead>
                      <TableHead className="text-right">Barang</TableHead>
                      <TableHead className="text-right">Diskon</TableHead>
                      <TableHead className="text-right">Ongkir</TableHead>
                      <TableHead className="text-right">PPN</TableHead>
                      <TableHead className="text-right">Biaya COD</TableHead>
                      <TableHead className="text-right">Total pembeli</TableHead>
                      <TableHead className="text-right">Biaya admin</TableHead>
                      <TableHead className="text-right">Hak Seller</TableHead>
                      <TableHead className="text-right">Potongan (perk.)</TableHead>
                      <TableHead className="text-right">Bersih (perk.)</TableHead>
                      <TableHead className="text-right">Komisi</TableHead>
                      <TableHead className="text-right">HPP</TableHead>
                      <TableHead className="text-right">Margin</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.rows.map((r) => (
                      <TableRow key={r.orderId}>
                        <TableCell className="sticky left-0 z-10 bg-card">
                          <Link href={`/pesanan/${r.number}`} className="font-mono text-xs font-medium hover:underline">{r.number}</Link>
                          <Flag r={r} />
                          <div className="text-xs text-muted-foreground tabular-nums">{dateTime(r.placedAt)}</div>
                        </TableCell>
                        <TableCell><OrderStatusBadge status={r.status as OrderStatus} weight="soft" /></TableCell>
                        <TableCell><DanaCell r={r} /></TableCell>
                        <TableCell className="text-xs">
                          {r.method ? (METHOD_LABEL[r.method] ?? r.method) : "—"}
                          <div className="text-muted-foreground">{DESTINATION_LABEL[r.destination]}</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{IDR(r.subtotal)}</TableCell>
                        <TableCell className="text-right tabular-nums">{minus(discountOf(r))}</TableCell>
                        <TableCell className="text-right tabular-nums">{IDR(r.shippingCharged)}</TableCell>
                        <TableCell className="text-right tabular-nums">{IDR(r.tax)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(r.codFee)}</TableCell>
                        <TableCell className="text-right tabular-nums">{IDR(r.total)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(r.adminFee)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{IDR(r.entitlement)}</TableCell>
                        <TableCell className="text-right tabular-nums">{minus(r.deductionsEst)}</TableCell>
                        <TableCell className="text-right tabular-nums">{IDR(r.netEst)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(r.commissionOwed)}{r.affiliateCode && <div className="font-mono text-xs text-muted-foreground">{r.affiliateCode}</div>}</TableCell>
                        <TableCell className="text-right tabular-nums"><HppCell r={r} /></TableCell>
                        <TableCell className="text-right tabular-nums">{money(r.margin)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              }
              cards={report.rows.map((r) => (
                <DataCard
                  key={r.orderId}
                  href={`/pesanan/${r.number}`}
                  title={<span className="font-mono text-sm font-medium">{r.number}<Flag r={r} /></span>}
                  meta={dateTime(r.placedAt)}
                  badge={<DanaCell r={r} />}
                >
                  <DataRow label="Metode">{r.method ? (METHOD_LABEL[r.method] ?? r.method) : "—"}</DataRow>
                  <DataRow label="Dana masuk ke">{DESTINATION_LABEL[r.destination]}</DataRow>
                  <DataRow label="Total pembeli" strong>{IDR(r.total)}</DataRow>
                  <DataRow label="Hak Seller" strong>{IDR(r.entitlement)}</DataRow>
                  <DataRow label="Potongan (perk.)"><span className="tabular-nums">{minus(r.deductionsEst)}</span></DataRow>
                  <DataRow label="Komisi affiliate"><span className="tabular-nums">{money(r.commissionOwed)}</span></DataRow>
                  <DataRow label="HPP"><span className="tabular-nums"><HppCell r={r} /></span></DataRow>
                  <DataRow label="Margin"><span className="tabular-nums">{money(r.margin)}</span></DataRow>
                </DataCard>
              ))}
            />
            <ListPagination
              page={report.page}
              total={report.total}
              pageSize={REPORT_PAGE_SIZE}
              unit="pesanan"
              hrefFor={(p) => `/keuangan/laporan?${q}&hal=${p}`}
            />
          </>
        )}
      </Widget>
    </div>
  );
}
