"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Banknote,
  Clock,
  CircleCheck,
  Send,
  Landmark,
  Wallet,
  Ban,
} from "lucide-react";
import { toast } from "sonner";

import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@tokophi/ui/table";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from "@tokophi/ui/dialog";
import { cn } from "@tokophi/ui/lib/utils";
import { IDR, dateShort, num, timeAgo } from "@tokophi/lib/format";

import type { PayoutRow, PayoutStatus, PayoutSummary, PayoutPolicy } from "@/lib/data";
import { processPayout, markPayoutPaid, rejectPayout } from "@/lib/actions";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { EmptyState } from "@tokophi/ui/admin/empty-state";

const STATUS_UI: Record<PayoutStatus, { label: string; variant: "warning" | "info" | "success" | "destructive" }> = {
  menunggu: { label: "Menunggu", variant: "warning" },
  diproses: { label: "Diproses", variant: "info" },
  selesai: { label: "Selesai", variant: "success" },
  gagal: { label: "Ditolak", variant: "destructive" },
};

const TABS: { key: "antrian" | PayoutStatus | "semua"; label: string }[] = [
  { key: "antrian", label: "Antrian" },
  { key: "menunggu", label: "Menunggu" },
  { key: "diproses", label: "Diproses" },
  { key: "selesai", label: "Selesai" },
  { key: "gagal", label: "Ditolak" },
  { key: "semua", label: "Semua" },
];

export function PencairanClient({
  payouts,
  summary,
  policy,
}: {
  payouts: PayoutRow[];
  summary: PayoutSummary;
  policy: PayoutPolicy;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState<"antrian" | PayoutStatus | "semua">("antrian");

  // reject dialog
  const [rejecting, setRejecting] = useState<PayoutRow | null>(null);
  const [reason, setReason] = useState("");

  // mark-paid dialog — collects the (optional) bank-transfer reference before confirming
  const [paying, setPaying] = useState<PayoutRow | null>(null);
  const [payRef, setPayRef] = useState("");

  const open = (p: PayoutRow) => p.status === "menunggu" || p.status === "diproses";
  const rows = useMemo(() => {
    if (tab === "semua") return payouts;
    if (tab === "antrian") return payouts.filter(open);
    return payouts.filter((p) => p.status === tab);
  }, [tab, payouts]);
  const count = (k: (typeof TABS)[number]["key"]) =>
    k === "semua" ? payouts.length : k === "antrian" ? payouts.filter(open).length : payouts.filter((p) => p.status === k).length;

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) {
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(okMsg);
        router.refresh();
      } else {
        toast.error(r.error ?? "Gagal.");
      }
    });
  }

  function submitPaid() {
    const p = paying;
    if (!p) return;
    startTransition(async () => {
      const r = await markPayoutPaid(p.id, payRef);
      if (r.ok) {
        toast.success(`Pencairan ${p.storeName} ditandai lunas.`);
        setPaying(null);
        setPayRef("");
        router.refresh();
      } else {
        toast.error(r.error ?? "Gagal menandai lunas.");
      }
    });
  }

  function submitReject() {
    const p = rejecting;
    if (!p) return;
    startTransition(async () => {
      const r = await rejectPayout(p.id, reason);
      if (r.ok) {
        toast.success(`Pencairan ditolak. ${IDR(r.restored ?? 0)} dikembalikan ke saldo ${p.storeName}.`);
        setRejecting(null);
        setReason("");
        router.refresh();
      } else {
        toast.error(r.error ?? "Gagal menolak pencairan.");
      }
    });
  }

  const rowActions = (p: PayoutRow) => (
      <div className="flex flex-wrap justify-end gap-1.5">
        {p.status === "menunggu" && (
          <Button
            size="sm"
            variant="outline"
            className="max-md:min-h-11 gap-1.5"
            disabled={pending}
            onClick={() => run(() => processPayout(p.id), `Pencairan ${p.storeName} diproses.`)}
          >
            <Send className="size-3.5" /> Proses
          </Button>
        )}
        {p.status === "diproses" && (
          <Button
            size="sm"
            className="max-md:min-h-11 gap-1.5"
            disabled={pending}
            onClick={() => {
              setPaying(p);
              setPayRef("");
            }}
          >
            <CircleCheck className="size-3.5" /> Tandai lunas
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="max-md:min-h-11 gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
          disabled={pending}
          onClick={() => {
            setRejecting(p);
            setReason("");
          }}
        >
          <Ban className="size-3.5" /> Tolak
        </Button>
      </div>
  );

  const stats = [
    {
      label: "Menunggu diproses",
      value: IDR(summary.pendingAmount),
      hint: `${num(summary.pendingCount)} permintaan`,
      icon: Clock,
      tint: "bg-warning/10 text-warning dark:bg-warning/20",
    },
    {
      label: "Sedang diproses",
      value: IDR(summary.processingAmount),
      hint: `${num(summary.processingCount)} transfer berjalan`,
      icon: Send,
      tint: "bg-info/10 text-info dark:bg-info/20",
    },
    {
      label: "Total dicairkan",
      value: IDR(summary.paidAmount),
      hint: `${num(summary.paidCount)} pencairan lunas`,
      icon: CircleCheck,
      tint: "bg-success/10 text-success dark:bg-success/20",
    },
    {
      label: "Kebijakan platform",
      value: policy.releaseOn === "selesai" ? "Rilis: Selesai" : "Rilis: Dikirim",
      hint: `Min. tarik ${IDR(policy.minPayoutIdr)}`,
      icon: Wallet,
      tint: policy.releaseOn === "selesai" ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive dark:bg-destructive/20",
    },
  ];

  return (
    <div className="space-y-5">
      {/* SUMMARY STRIP */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardContent className="flex items-center gap-3">
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", s.tint)}>
                <s.icon className="size-5" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs text-muted-foreground">{s.label}</div>
                <div className="truncate text-lg font-bold tabular-nums">{s.value}</div>
                <div className="truncate text-xs text-muted-foreground">{s.hint}</div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* QUEUE */}
      <Card className="gap-0 py-0">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="border-b p-2">
            <TabsList className="w-max max-md:w-full max-md:flex-wrap max-md:justify-start max-md:group-data-horizontal/tabs:h-auto">
              {TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5 max-md:min-h-11 max-md:flex-none">
                  {t.label}
                  <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-[11px] font-medium tabular-nums text-muted-foreground group-data-[variant=default]/tabs-list:data-active:bg-primary/15 group-data-[variant=default]/tabs-list:data-active:text-primary">{count(t.key)}</span>
                </TabsTrigger>
              ))}
            </TabsList>
        </Tabs>

        {rows.length === 0 ? (
          <EmptyState
            icon={Banknote}
            kind={payouts.length ? "filter" : "kosong"}
            title={payouts.length ? "Tidak ada pencairan di tab ini" : "Belum ada permintaan pencairan"}
          />
        ) : (
          <ResponsiveTable
            cards={rows.map((p) => (
              <div key={p.id}>
                <DataCard
                  href={`/toko/${p.storeId}`}
                  className="[&_a]:flex [&_a]:min-h-11 [&_a]:items-center"
                  title={<span className="wrap-anywhere text-sm font-medium">{p.storeName}</span>}
                  badge={<Badge variant={STATUS_UI[p.status].variant}>{STATUS_UI[p.status].label}</Badge>}
                >
                  <DataRow label="Jumlah" strong>{IDR(p.amount)}</DataRow>
                  <DataRow label="Rekening tujuan">
                    <span className="block wrap-anywhere tabular-nums">{p.bankName ?? "—"} · {p.bankAccount ?? "—"}</span>
                    {p.bankHolder && <span className="block wrap-anywhere text-xs text-muted-foreground">{p.bankHolder}</span>}
                  </DataRow>
                  <DataRow label={p.paidAt ? "Selesai" : "Diminta"}>
                    {p.paidAt ? dateShort(new Date(p.paidAt).getTime()) : timeAgo(p.minutesAgo)}
                  </DataRow>
                  {p.note && (p.status === "gagal" || p.status === "selesai") && (
                    <DataRow label={p.status === "gagal" ? "Alasan penolakan" : "Referensi"}><span className="wrap-anywhere">{p.note}</span></DataRow>
                  )}
                </DataCard>
                {open(p) && <div className="px-4 pb-3">{rowActions(p)}</div>}
              </div>
            ))}
            table={
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Toko</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                  <TableHead>Rekening tujuan</TableHead>
                  <TableHead>Diminta</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.id} className={cn(p.status === "menunggu" && "bg-warning/5")}>
                    <TableCell>
                      <Link href={`/toko/${p.storeId}`} className="font-medium hover:text-primary hover:underline">
                        {p.storeName}
                      </Link>
                      {p.status === "gagal" && p.note && (
                        <div className="mt-0.5 max-w-[26ch] truncate text-xs text-destructive" title={p.note}>
                          Alasan: {p.note}
                        </div>
                      )}
                      {p.status === "selesai" && p.note && (
                        <div className="mt-0.5 max-w-[26ch] truncate text-xs text-muted-foreground" title={p.note}>
                          Ref: {p.note}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{IDR(p.amount)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Landmark className="size-3.5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <div className="truncate text-sm">
                            {p.bankName ?? "—"} · <span className="tabular-nums">{p.bankAccount ?? "—"}</span>
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{p.bankHolder ?? "—"}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {timeAgo(p.minutesAgo)}
                      {p.paidAt && (
                        <div className="text-xs text-success">
                          Lunas {dateShort(new Date(p.paidAt).getTime())}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_UI[p.status].variant}>
                        {STATUS_UI[p.status].label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {open(p) ? (
                        rowActions(p)
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            }
          />
        )}
      </Card>

      {/* MARK-PAID DIALOG — the reference is optional so a rushed operator is never blocked, but
          asking at the moment of confirmation is the only time the number is at hand (it comes off
          the banking screen they just left). It lands in payouts.note and shows on the merchant's
          /saldo row, so both sides can match it against the bank statement later. */}
      <Dialog open={paying !== null} onOpenChange={(o) => !o && setPaying(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tandai lunas</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{paying?.storeName}</span>
                <span className="font-semibold tabular-nums">{IDR(paying?.amount ?? 0)}</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {paying?.bankName ?? "—"} · <span className="tabular-nums">{paying?.bankAccount ?? "—"}</span>
                {paying?.bankHolder ? <> · a.n. {paying.bankHolder}</> : null}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Konfirmasi bahwa dana <b>sudah ditransfer</b> ke rekening di atas. Merchant akan melihat status{" "}
                <b>Selesai</b> beserta tanggalnya di halaman Saldo.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="pay-ref">No. referensi transfer (opsional)</Label>
              <Input
                id="pay-ref"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="Mis. nomor referensi BI-FAST / berita transfer"
              />
              <p className="text-xs text-muted-foreground">
                Terlihat oleh merchant dan tercatat di audit log — memudahkan pencocokan dengan mutasi rekening bank.
              </p>
            </div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">Batal</Button>} />
            <Button disabled={pending} onClick={submitPaid} className="gap-1.5">
              <CircleCheck className="size-4" /> {pending ? "Memproses…" : "Tandai lunas"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* REJECT DIALOG */}
      <Dialog open={rejecting !== null} onOpenChange={(o) => !o && setRejecting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tolak pencairan</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">{rejecting?.storeName}</span>
                <span className="font-semibold tabular-nums">{IDR(rejecting?.amount ?? 0)}</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Saldo <b>{IDR(rejecting?.amount ?? 0)}</b> akan <b>dikembalikan</b> ke saldo tersedia merchant lewat entri
                penyesuaian baru — entri penarikan yang lama tetap tercatat (buku bersifat append-only).
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="reject-reason">Alasan penolakan</Label>
              <Textarea
                id="reject-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Mis. rekening atas nama berbeda, perlu verifikasi ulang."
              />
              <p className="text-xs text-muted-foreground">Alasan ini terlihat oleh merchant dan tercatat di audit log.</p>
            </div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">Batal</Button>} />
            <Button variant="destructive" disabled={pending || !reason.trim()} onClick={submitReject}>
              {pending ? "Memproses…" : "Tolak & kembalikan saldo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
