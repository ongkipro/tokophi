"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import {
  Plus, MoreHorizontal, Eye, PackageCheck, XCircle, Undo2,
  PackageOpen, ChevronDown, Trash2, FilePen, Send, PackageMinus, List,
  Rows3, Table2, type LucideIcon,
  ClipboardList,
} from "lucide-react";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { IDR, num } from "@tokophi/lib/format";
import { type PurchaseOrder, type POStatus } from "@/lib/types/domain";
import { type POProduct } from "@/lib/data/purchases";
import { createPurchaseOrder, receivePurchaseOrder, cancelPurchaseOrder, unreceivePurchaseOrder } from "@/lib/actions/purchases";
import { useCan } from "@/components/admin/permissions";
import { cn } from "@tokophi/ui/lib/utils";
import { BoardGroup } from "@tokophi/ui/admin/board-group";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { ViewSwitch } from "@tokophi/ui/admin/view-switch";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";

import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "@tokophi/ui/dialog";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";

// ---- status presentation ----
// A purchase order's lifecycle on the shared status vocabulary (UI-BOARD): glyph + word, never colour alone.
const STATUS_META: Record<POStatus, { label: string; tone: StatusTone; icon: LucideIcon }> = {
  draft: { label: "Draft", tone: "neutral", icon: FilePen },
  dipesan: { label: "Dipesan", tone: "info", icon: Send },
  sebagian: { label: "Diterima sebagian", tone: "warn", icon: PackageMinus },
  diterima: { label: "Diterima", tone: "good", icon: PackageCheck },
};
const STATUS_ORDER: POStatus[] = ["draft", "dipesan", "sebagian", "diterima"];

function StatusBadge({ status }: { status: POStatus }) {
  const m = STATUS_META[status];
  return <StatusCell tone={m.tone} icon={m.icon}>{m.label}</StatusCell>;
}

type ViewKey = "tabel" | "grup";
const VIEW_META: Record<ViewKey, { label: string; icon: LucideIcon }> = {
  tabel: { label: "Tabel", icon: Table2 },
  grup: { label: "Grup", icon: Rows3 },
};

function etaLabel(days: number): { text: string; muted: boolean } {
  if (days > 0) return { text: `${num(days)} hari lagi`, muted: false };
  if (days === 0) return { text: "Hari ini", muted: false };
  return { text: "Tiba", muted: true };
}

// ---- filter tabs ----
type TabKey = "semua" | POStatus;
const TABS: { key: TabKey; label: string; icon: LucideIcon }[] = [
  { key: "semua", label: "Semua", icon: List },
  { key: "draft", label: "Draft", icon: STATUS_META.draft.icon },
  { key: "dipesan", label: "Dipesan", icon: STATUS_META.dipesan.icon },
  { key: "sebagian", label: "Sebagian", icon: STATUS_META.sebagian.icon },
  { key: "diterima", label: "Diterima", icon: STATUS_META.diterima.icon },
];

function RowActions({ po }: { po: PurchaseOrder }) {
  const router = useRouter();
  const canWrite = useCan("purchases:write");
  const [pending, startTransition] = useActionTransition();
  const receive = () =>
    startTransition(async () => {
      try {
        await receivePurchaseOrder(po.id);
        toast.success(`${po.id} diterima — stok diperbarui`);
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menerima pesanan"));
      }
    });
  // Diterima karena salah klik: kembalikan stok yang sempat ditambahkan, PO kembali ke "Dipesan".
  // No confirm dialog on purpose — the action is symmetric ("Tandai diterima" re-applies it) and a
  // Base UI Dialog opened from inside a DropdownMenu unmounts with the menu. The toast is the record.
  const unreceive = () =>
    startTransition(async () => {
      const r = await unreceivePurchaseOrder(po.id).catch(() => null);
      if (!r) { toast.error("Gagal membatalkan penerimaan"); return; }
      if (!r.ok) { toast.error(r.error); return; }
      if (r.negatives.length) {
        // Stok minus = barangnya sudah terjual padahal tidak pernah datang. Jangan disembunyikan.
        toast.warning(
          `Penerimaan ${po.id} dibatalkan, tetapi stok ${r.negatives.length} produk menjadi minus ` +
            `(${r.negatives.map((n) => `${n.title} ${n.available}`).join(", ")}). Periksa Inventori.`,
          { duration: 10_000 },
        );
      } else {
        toast.success(`Penerimaan ${po.id} dibatalkan — stok dikembalikan`);
      }
      router.refresh();
    });
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const cancel = () =>
    startTransition(async () => {
      try {
        await cancelPurchaseOrder(po.id);
        setConfirmOpen(false);
        toast.success(`${po.id} dibatalkan`);
        router.refresh();
      } catch (error) {
        setConfirmOpen(false);
        toast.error(refusalOr(error, "Gagal membatalkan pesanan"));
      }
    });
  const received = po.status === "diterima";
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="max-sm:size-11" aria-label={`Aksi ${po.id}`} />}>
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {/* No PO detail route/query exists — honest disabled rather than a no-op click. */}
          <DropdownMenuItem disabled className="opacity-60"><Eye /> Lihat<span className="ml-auto text-xs text-muted-foreground">segera</span></DropdownMenuItem>
          {canWrite && <DropdownMenuItem disabled={pending || received} onClick={receive}><PackageCheck /> Tandai diterima</DropdownMenuItem>}
          {canWrite && received && <DropdownMenuItem disabled={pending} onClick={unreceive}><Undo2 /> Batalkan penerimaan</DropdownMenuItem>}
          {canWrite && <DropdownMenuSeparator />}
          {/* A received PO cannot be cancelled — the server refuses it (deleting it would strand the
              stock the receipt added). Show that as a disabled item with the way out, instead of an
              enabled button whose only outcome is "Gagal membatalkan pesanan". */}
          {canWrite && (
            <DropdownMenuItem variant="destructive" disabled={pending || received} onClick={() => setConfirmOpen(true)}>
              <XCircle /> Batalkan
              {received && <span className="ml-auto text-xs font-normal text-muted-foreground">sudah diterima</span>}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDelete
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Batalkan ${po.id}?`}
        description={`Pesanan pembelian ${po.id} ke ${po.supplier} dihapus permanen beserta daftar itemnya (stok tidak berubah karena barang belum diterima).`}
        confirmLabel="Ya, batalkan"
        onConfirm={cancel}
        pending={pending}
      />
    </>
  );
}

type Line = { variantId: string; qty: number; cost: number };

function CreateOrderDialog({ products }: { products: POProduct[] }) {
  const router = useRouter();
  const canWrite = useCan("purchases:write");
  const [open, setOpen] = React.useState(false);
  const [supplier, setSupplier] = React.useState("");
  const [eta, setEta] = React.useState("");
  const [note, setNote] = React.useState("");
  const [lines, setLines] = React.useState<Line[]>([]);
  const [pending, startTransition] = useActionTransition();
  const requestKey = React.useRef("");

  const addLine = () => setLines((l) => [...l, { variantId: "", qty: 1, cost: 0 }]);
  const setLine = (i: number, patch: Partial<Line>) => setLines((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const removeLine = (i: number) => setLines((l) => l.filter((_, j) => j !== i));
  const nameOf = (vid: string) => products.find((p) => p.variantId === vid)?.name ?? "Pilih produk";
  const total = lines.reduce((a, l) => a + l.qty * l.cost, 0);
  const reset = () => {
    setSupplier("");
    setEta("");
    setNote("");
    setLines([]);
    requestKey.current = "";
  };

  const create = () => {
    if (!supplier.trim()) {
      toast.error("Pemasok wajib diisi");
      return;
    }
    const valid = lines.filter(
      (line) => line.variantId && line.qty > 0 && line.cost > 0,
    );
    if (!valid.length) {
      toast.error("Tambah minimal 1 item dengan jumlah dan HPP yang valid");
      return;
    }
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    startTransition(async () => {
      try {
        const result = await createPurchaseOrder({
          requestKey: requestKey.current,
          supplier,
          etaDate: eta,
          note,
          lines: valid,
        });
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success("Pesanan pembelian dibuat");
        setOpen(false);
        reset();
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal membuat pesanan"));
      }
    });
  };

  if (!canWrite) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button><Plus /> Buat pesanan pembelian</Button>} />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Buat pesanan pembelian</DialogTitle>
          <DialogDescription>
            Pesan stok baru ke pemasok. &ldquo;Terima barang&rdquo; nanti menambah stok otomatis.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="po-supplier">Pemasok</Label>
              <Input id="po-supplier" placeholder="mis. CV Sumber Rejeki" autoComplete="organization" required value={supplier} onChange={(e) => setSupplier(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="po-eta">Estimasi tiba <span className="font-normal text-muted-foreground">(opsional)</span></Label>
              <Input id="po-eta" type="date" value={eta} onChange={(e) => setEta(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label>Item</Label>
              <Button type="button" variant="outline" size="sm" onClick={addLine}><Plus className="size-3.5" /> Tambah item</Button>
            </div>
            {lines.length === 0 && (
              <p className="text-xs text-muted-foreground">Belum ada item — klik &ldquo;Tambah item&rdquo;.</p>
            )}
            {/* Column labels, visible: the two number fields used to be named only to a screen reader. */}
            {lines.length > 0 && (
              <div aria-hidden className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1">Produk</span>
                <span className="w-16 text-center">Jumlah</span>
                <span className="w-24 text-right">HPP / unit (Rp)</span>
                <span className="w-8" />
              </div>
            )}
            {lines.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="min-w-0 flex-1 justify-between font-normal" />}>
                    <span className="truncate">{nameOf(l.variantId)}</span>
                    <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-h-64 overflow-y-auto">
                    {products.map((p) => (
                      <DropdownMenuItem key={p.variantId} onClick={() => setLine(i, { variantId: p.variantId, cost: l.cost || Math.round(p.price * 0.6) })}>
                        {p.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Input aria-label="Jumlah" type="number" inputMode="numeric" min={1} value={l.qty} onChange={(e) => setLine(i, { qty: parseInt(e.target.value) || 0 })} className="w-16 text-center tabular-nums" />
                <Input aria-label="HPP per unit (Rp)" type="number" inputMode="numeric" min={0} value={l.cost} onChange={(e) => setLine(i, { cost: parseInt(e.target.value) || 0 })} className="w-24 text-right tabular-nums" />
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Hapus item" onClick={() => removeLine(i)}><Trash2 className="size-4" /></Button>
              </div>
            ))}
            {lines.length > 0 && (
              <div className="flex justify-between rounded-md bg-muted/50 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Total</span>
                <span className="font-semibold tabular-nums">{IDR(total)}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="po-note">Catatan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            <Textarea id="po-note" rows={2} placeholder="mis. Kirim sebelum tanggal 25" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline">Batal</Button>} />
          <Button onClick={create} disabled={pending}><Plus aria-hidden /> {pending ? "Membuat…" : "Buat"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PembelianClient({ orders, products }: { orders: PurchaseOrder[]; products: POProduct[] }) {
  const [tab, setTab] = React.useState<TabKey>("semua");
  const pathname = usePathname();
  const params = useSearchParams();
  const view: ViewKey = params.get("view") === "grup" ? "grup" : "tabel";
  const viewHref = (key: ViewKey) => (key === "tabel" ? pathname : `${pathname}?view=${key}`);

  const counts = React.useMemo(() => {
    const c: Record<TabKey, number> = { semua: orders.length, draft: 0, dipesan: 0, sebagian: 0, diterima: 0 };
    for (const po of orders) c[po.status] += 1;
    return c;
  }, [orders]);

  const stats = React.useMemo(() => {
    const aktif = orders.filter((p) => p.status !== "diterima").length;
    const nilaiDipesan = orders.filter((p) => p.status !== "diterima").reduce((s, p) => s + p.total, 0);
    const tibaMingguIni = orders.filter((p) => p.etaDays >= 0 && p.etaDays <= 7).length;
    return { aktif, nilaiDipesan, tibaMingguIni };
  }, [orders]);

  const filtered = React.useMemo(
    () => (tab === "semua" ? orders : orders.filter((p) => p.status === tab)),
    [orders, tab],
  );

  return (
    <div>
      <PageHeader icon={ClipboardList} title="Pembelian" desc="Kelola pesanan pembelian stok ke pemasok.">
        <ViewSwitch LinkComponent={Link} current={view} options={(Object.keys(VIEW_META) as ViewKey[]).map((key) => ({ key, ...VIEW_META[key], href: viewHref(key) }))} />
        <CreateOrderDialog products={products} />
      </PageHeader>

      {/* Stat cards */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 [&>:last-child]:max-sm:col-span-2">
        <KpiTile label="Pesanan aktif" value={num(stats.aktif)} caption="Draf, dipesan & sebagian" />
        <KpiTile label="Nilai dipesan" value={IDR(stats.nilaiDipesan, { compact: true })} caption="Belum diterima" />
        <KpiTile label="Akan tiba minggu ini" value={num(stats.tibaMingguIni)} caption="Estimasi 0–7 hari" />
      </div>

      {/* Status tabs */}
      <div className="mb-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
          <TabStrip>
            <TabsList className="w-max">
              {TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5">
                  <t.icon aria-hidden className="size-4" />
                  {t.label}
                  <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs font-medium tabular-nums text-muted-foreground">{num(counts[t.key])}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </TabStrip>
        </Tabs>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <Card className="py-0">
          <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <PackageOpen className="size-8 text-muted-foreground" />
            <p className="text-sm font-medium">Tidak ada pesanan pembelian</p>
            <p className="text-sm text-muted-foreground">Belum ada pesanan dengan status ini.</p>
          </CardContent>
        </Card>
      ) : view === "grup" ? (
        <div className="flex flex-col gap-3" data-po-groups>
          {STATUS_ORDER.filter((st) => tab === "semua" || st === tab).map((st) => {
            const rows = filtered.filter((po) => po.status === st);
            if (rows.length === 0) return null;
            const m = STATUS_META[st];
            return (
              <BoardGroup key={st} tone={m.tone} title={m.label} count={rows.length} summary={IDR(rows.reduce((sum, po) => sum + po.total, 0))}>
                <ul className="flex flex-col gap-0.5 pr-1">
                  {rows.map((po) => {
                    const eta = etaLabel(po.etaDays);
                    return (
                      <li key={po.id} className="flex min-h-14 items-center gap-3 rounded-md px-3 py-2">
                        <span className="w-28 shrink-0 font-mono text-sm font-medium max-sm:hidden">{po.id}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{po.supplier}</span>
                          <span className="block truncate text-xs text-muted-foreground tabular-nums">
                            <span className="font-mono sm:hidden">{po.id} · </span>
                            {num(po.items)} item · {eta.muted ? "estimasi tiba sudah lewat" : `tiba ${eta.text.toLowerCase()}`}
                          </span>
                        </span>
                        <span className="shrink-0 text-right text-sm font-semibold tabular-nums">{IDR(po.total)}</span>
                        <RowActions po={po} />
                      </li>
                    );
                  })}
                </ul>
              </BoardGroup>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>No. PO</TableHead>
                <TableHead className="hidden sm:table-cell">Pemasok</TableHead>
                <TableHead className="hidden sm:table-cell">Status</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Item</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="hidden md:table-cell">Estimasi tiba</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Dibuat</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((po) => {
                const eta = etaLabel(po.etaDays);
                return (
                  <TableRow key={po.id}>
                    <TableCell className="font-mono text-sm font-medium tabular-nums">
                      {po.id}
                      {/* Phones: Pemasok and Status ride under the PO number (the table was 566px on 390). */}
                      <div className="mt-0.5 font-sans text-xs font-normal whitespace-normal text-muted-foreground sm:hidden">{po.supplier}</div>
                      <div className="mt-1 font-sans sm:hidden"><StatusBadge status={po.status} /></div>
                    </TableCell>
                    <TableCell className="hidden font-medium sm:table-cell">{po.supplier}</TableCell>
                    <TableCell className="hidden sm:table-cell"><StatusBadge status={po.status} /></TableCell>
                    <TableCell className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">{num(po.items)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{IDR(po.total)}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      <span className={cn("text-sm tabular-nums", eta.muted && "text-muted-foreground")}>{eta.text}</span>
                    </TableCell>
                    <TableCell className="hidden text-right text-sm tabular-nums text-muted-foreground lg:table-cell">{num(po.createdDaysAgo)} hari lalu</TableCell>
                    <TableCell className="text-right"><RowActions po={po} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Footer count */}
      <p className="mt-3 text-xs text-muted-foreground">{num(filtered.length)} pesanan pembelian</p>
    </div>
  );
}
