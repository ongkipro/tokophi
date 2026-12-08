"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Wallet, Users, MoreHorizontal, CircleCheck, CircleX, Clock, Sparkles, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@tokophi/ui/table";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@tokophi/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";

import { type Invoice } from "@/lib/types";
import { InvoiceBadge } from "@/components/bits";
import { setInvoiceStatus } from "@/lib/actions";
import { refused } from "@/lib/refused";
import { IDR, num } from "@tokophi/lib/format";
import { BILLING } from "@tokophi/lib/billing";
import type { SubStats, Conversion, FinanceStats } from "@/lib/data";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { EmptyState } from "@tokophi/ui/admin/empty-state";

const INV_TABS: { key: "semua" | Invoice["status"]; label: string }[] = [
  { key: "semua", label: "Semua" },
  { key: "dibayar", label: "Dibayar" },
  { key: "menunggu", label: "Menunggu" },
  { key: "gagal", label: "Gagal" },
];

export function PaketClient({ sub, allInvoices, conv, fin }: { sub: SubStats; allInvoices: Invoice[]; conv: Conversion; fin: FinanceStats }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState<"semua" | Invoice["status"]>("semua");

  // 🔵 A LEDGER CORRECTION, NOT AN ENTITLEMENT CHANGE (owner ruling, 2026-08-20).
  //
  // `setInvoiceStatus` writes `invoices.status` and nothing else — it is not one of the three
  // writers of `stores.current_period_end`. The toast used to read "Invoice INV-4821 → dibayar.",
  // which an operator fixing a failed webhook reasonably reads as "the merchant is unlocked". They
  // are not: their panel stays read-only, and the operator's next move is "Gratiskan 1 bulan",
  // which files a GIVEAWAY for a month that was actually paid for. Say the limit in the sentence
  // that reports the success, not in a doc nobody opens mid-task.
  function mark(inv: Invoice, status: Invoice["status"]) {
    if (status === inv.status) return;
    startTransition(async () => {
      const no = refused(await setInvoiceStatus(inv.id, status));
      if (no) return void toast.error(no);
      toast.success(`Faktur ${inv.id} → ${status}.`, {
        description:
          status === "dibayar"
            ? "Pembukuan saja — masa aktif toko TIDAK diperpanjang. Pakai \u201cGratiskan 1 bulan\u201d di halaman toko kalau memang perlu ditambah."
            : "Pembukuan saja — masa aktif toko yang sudah berjalan tidak ditarik kembali.",
        duration: 8000,
      });
      router.refresh();
    });
  }

  const invoiceActions = (inv: Invoice) => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="max-md:size-11" aria-label={`Aksi ${inv.id}`} disabled={pending} />}>
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Ubah status</DropdownMenuLabel>
        {/* The limit belongs HERE, before the click — a toast explains what already
            happened, this explains what is about to. Same reason the suspension flow
            collects its reason on the detail page instead of after the fact. */}
        <p className="px-2 pb-1.5 text-xs text-muted-foreground">
          Pembukuan saja — tidak mengubah masa aktif toko.
        </p>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={inv.status === "dibayar"} onClick={() => mark(inv, "dibayar")}><CircleCheck className="size-4 text-success" /> Tandai dibayar</DropdownMenuItem>
        <DropdownMenuItem disabled={inv.status === "menunggu"} onClick={() => mark(inv, "menunggu")}><Clock className="size-4 text-warning" /> Tandai menunggu</DropdownMenuItem>
        <DropdownMenuItem disabled={inv.status === "gagal"} onClick={() => mark(inv, "gagal")}><CircleX className="size-4 text-destructive" /> Tandai gagal</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const summary = [
    { label: "MRR", value: IDR(sub.mrr, { compact: true }), icon: Wallet, hint: `${num(sub.active)} pelanggan berbayar · ${num(sub.vip)} VIP gratis` },
    // Konversi trial → bayar, dihitung dari tagihan yang BENAR-BENAR lunas (bukan dari flag
    // stores.first_invoice_paid, yang sudah tidak konsisten dengan tagihannya).
    { label: "Konversi trial", value: `${num(conv.converted)}/${num(conv.trialsEnded)}`, icon: Users, hint: conv.trialsEnded ? `${Math.round(conv.rate * 100)}% trial berakhir → bayar` : "belum ada trial berakhir" },
    { label: "Uji coba berjalan", value: num(sub.trial), icon: Sparkles, hint: `${num(sub.trialEndingSoon)} berakhir ≤1 hari` },
    { label: "Gagal bayar", value: IDR(fin.revenueFailed, { compact: true }), icon: TriangleAlert, hint: `${num(fin.invoicesFailed)} tagihan gagal · ${num(fin.invoicesPending)} menunggu` },
  ];

  const statusBreakdown = [
    { key: "active", label: "Aktif", count: sub.active, cls: "bg-success" },
    { key: "trial", label: "Uji coba", count: sub.trial, cls: "bg-warning" },
    { key: "past_due", label: "Menunggak", count: sub.pastDue, cls: "bg-chart-5" },
    { key: "suspended", label: "Ditangguhkan", count: sub.suspended, cls: "bg-destructive" },
  ];
  const maxCount = Math.max(...statusBreakdown.map((s) => s.count), 1);

  const invoices = useMemo(() => (tab === "semua" ? allInvoices : allInvoices.filter((i) => i.status === tab)), [tab, allInvoices]);

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader title="Paket & Billing" desc="Satu paket, semua fitur. Kelola langganan & tagihan platform." />

      {/* summary cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {summary.map((s) => (
          <KpiTile key={s.label} icon={s.icon} label={s.label} value={s.value} caption={s.hint} />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* single plan */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /> Paket {BILLING.PLAN_NAME}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-1">
              <span className="text-3xl font-bold tracking-tight tabular-nums">{IDR(BILLING.MONTHLY_IDR)}</span>
              <span className="text-sm text-muted-foreground">/bln</span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {BILLING.TRIAL_DAYS} hari uji coba gratis → {IDR(BILLING.MONTHLY_IDR)}/bulan sejak tagihan pertama (tanpa promo bulan pertama).
              <br />Tahunan (hemat {BILLING.ANNUAL_DISCOUNT_PCT}%): <span className="font-medium text-success">{IDR(BILLING.ANNUAL_MONTHLY_IDR)}/bln</span> ({IDR(BILLING.ANNUAL_IDR)}/thn) · langsung dari trial dapat 13 bulan.
              <br />Kode daftar dengan potongan: dipotong sekali dari tagihan langganan pertama (atur di Kode Daftar).
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {["Semua fitur terbuka (tanpa tingkat)", "Produk, order, diskon, CRM, analitik", "Kurir & pembayaran terintegrasi", "Storefront + custom domain", "Tagihan VA bulanan otomatis", "Tenggat 3 hari sebelum ditangguhkan"].map((f) => (
                <p key={f} className="flex items-start gap-2 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{f}</p>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* status breakdown */}
        <Card>
          <CardHeader><CardTitle>Status Langganan</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {statusBreakdown.map((s) => (
              <div key={s.key}>
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2"><span className={`size-2.5 rounded-full ${s.cls}`} />{s.label}</span>
                  <span className="font-semibold tabular-nums">{num(s.count)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className={`h-full rounded-full ${s.cls}`} style={{ width: `${(s.count / maxCount) * 100}%` }} />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* invoices */}
      <Card className="gap-0 py-0">
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Tagihan</CardTitle>
          <Tabs value={tab} onValueChange={(v) => setTab(v as "semua" | Invoice["status"])}>
            <TabsList className="max-md:group-data-horizontal/tabs:h-12">{INV_TABS.map((t) => <TabsTrigger key={t.key} value={t.key}>{t.label}</TabsTrigger>)}</TabsList>
          </Tabs>
        </div>
        <div className="border-t">
          {invoices.length === 0 ? (
            allInvoices.length === 0 ? (
              <EmptyState title="Belum ada tagihan" desc="Tagihan langganan toko muncul di sini setelah dibuat." />
            ) : (
              <EmptyState kind="filter" title="Tidak ada tagihan dengan status ini" />
            )
          ) : (
            <ResponsiveTable
              cards={invoices.map((inv) => (
                <DataCard
                  key={inv.id}
                  title={<span className="wrap-anywhere font-mono text-sm">{inv.id}</span>}
                  badge={<InvoiceBadge status={inv.status} />}
                  actions={invoiceActions(inv)}
                >
                  <DataRow label="Toko"><span className="wrap-anywhere">{inv.store}</span></DataRow>
                  <DataRow label="Jumlah" strong>{IDR(inv.amount)}</DataRow>
                  <DataRow label="Terbit">{inv.daysAgo} hari lalu</DataRow>
                </DataCard>
              ))}
              table={
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No.</TableHead>
                <TableHead>Toko</TableHead>
                <TableHead className="text-right">Jumlah</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((inv) => (
                <TableRow key={inv.id}>
                  <TableCell className="font-mono text-sm tabular-nums">{inv.id}</TableCell>
                  <TableCell className="font-medium">{inv.store}</TableCell>
                  <TableCell className="text-right tabular-nums">{IDR(inv.amount)}</TableCell>
                  <TableCell><InvoiceBadge status={inv.status} /></TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{inv.daysAgo} hari lalu</TableCell>
                  <TableCell className="text-right">
                    {invoiceActions(inv)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
              }
            />
          )}
        </div>
      </Card>
    </div>
  );
}
