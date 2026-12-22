"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  UserPlus,
  Download,
  ArrowUpDown,
  MoreHorizontal,
  Eye,
  MessageCircle,
  Trash2,
  Check,
  List,
  Rows3,
  Save,
  Table2,
  UserCheck,
  UserRound,
  Users,
  ChevronRight,
  Layers,
  X,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { Card } from "@tokophi/ui/card";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { BoardGroup } from "@tokophi/ui/admin/board-group";
import { ViewSwitch } from "@tokophi/ui/admin/view-switch";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Checkbox } from "@tokophi/ui/checkbox";
import { Avatar, AvatarFallback } from "@tokophi/ui/avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tokophi/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";
import { Label } from "@tokophi/ui/label";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@tokophi/ui/dialog";
import { type Segment } from "@/lib/types/domain";
import type { CustomerRow } from "@/lib/data/customers";
import { IDR, NO_FIGURE, num, share } from "@tokophi/lib/format";
import { exportCsv } from "@/lib/csv";
import { useCan } from "@/components/admin/permissions";
import { createCustomer, deleteCustomer } from "@/lib/actions/customers";
import { cn } from "@tokophi/ui/lib/utils";
import { SEGMENTS, SEGMENT_ORDER, SegmentBadge } from "@/components/admin/pelanggan/segment-badge";
import { AccountBadge } from "@/components/admin/pelanggan/account-badge";
import { SearchInput } from "@tokophi/ui/admin/search-input";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";

// ---- helpers ----
function initials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function joinedLabel(days: number) {
  if (days < 30) return `${days} hr lalu`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} bln lalu`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return rem ? `${years} thn ${rem} bln lalu` : `${years} thn lalu`;
}

const SEGMENT_TABS: Array<{ key: "semua" | Segment; label: string; icon: LucideIcon }> = [
  { key: "semua", label: "Semua", icon: List },
  ...(["baru", "reguler", "loyal", "vip"] as Segment[]).map((k) => ({ key: k, label: SEGMENTS[k].label, icon: SEGMENTS[k].icon })),
];

type ViewKey = "tabel" | "grup";
const VIEW_META: Record<ViewKey, { label: string; icon: LucideIcon }> = {
  tabel: { label: "Tabel", icon: Table2 },
  grup: { label: "Grup", icon: Rows3 },
};

const ACCOUNT_TABS: Array<[AccountTab, string, LucideIcon]> = [
  ["semua", "Semua", Users],
  ["terdaftar", "Terdaftar", UserCheck],
  ["tamu", "Tamu", UserRound],
];

type SortKey = "spent" | "orders" | "recent";
const SORTS: Record<SortKey, string> = {
  spent: "Belanja tertinggi",
  orders: "Pesanan terbanyak",
  recent: "Terbaru",
};

// Punya akun / tidak. "Tamu" is the normal case here — checkout never asks for a registration.
type AccountTab = "semua" | "terdaftar" | "tamu";

function RowMenu({ c, className }: { c: CustomerRow; className?: string }) {
  const canWrite = useCan("customers:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const del = () =>
    start(async () => {
      try {
        await deleteCustomer(c.id);
        toast.success("Pelanggan dihapus.");
        router.refresh();
      } catch (e) {
        toast.error(refusalOr(e, e instanceof Error ? e.message : "Gagal menghapus — coba lagi."));
      } finally {
        setConfirmOpen(false);
      }
    });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className={className}
              aria-label={`Aksi untuk ${c.name}`}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onClick={() => router.push(`/pelanggan/${c.id}`)}
          >
            <Eye className="size-4" /> Lihat profil
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!c.phone}
            onClick={() => c.phone && window.open(`https://wa.me/${c.phone.replace(/\D/g, "")}`, "_blank", "noopener")}
          >
            <MessageCircle className="size-4" /> Kirim WhatsApp
          </DropdownMenuItem>
          {canWrite && <DropdownMenuSeparator />}
          {canWrite && (
            <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setConfirmOpen(true)}>
              <Trash2 className="size-4" /> Hapus
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* `deleteCustomer` is a hard DELETE; the FK refuses (23503 → its own message) when the customer
          has orders or reviews, so the copy names both halves. */}
      <ConfirmDelete
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Hapus pelanggan?"
        description={`${c.name} dihapus permanen beserta tag dan catatannya. Pelanggan yang sudah punya pesanan atau ulasan tidak bisa dihapus.`}
        onConfirm={del}
        pending={pending}
      />
    </>
  );
}

function AddCustomerDialog() {
  const canWrite = useCan("customers:write");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useActionTransition();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [province, setProvince] = useState("");

  const save = () =>
    start(async () => {
      try {
        await createCustomer({ name, email, phone, city, province });
        toast.success("Pelanggan ditambahkan.");
        setName(""); setEmail(""); setPhone(""); setCity(""); setProvince("");
        setOpen(false);
        router.refresh();
      } catch (e) {
        toast.error(refusalOr(e, e instanceof Error ? e.message : "Gagal menambah pelanggan."));
      }
    });

  if (!canWrite) return null;

  return (
    <>
      <Button className="gap-2" onClick={() => setOpen(true)}>
        <UserPlus className="size-4" /> Tambah Pelanggan
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tambah pelanggan</DialogTitle>
            <DialogDescription>
              Catat pelanggan dari pesanan WhatsApp atau pembeli langsung. Tanpa akun — seperti tamu biasa.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="cust-nama">Nama</Label>
              <Input id="cust-nama" placeholder="mis. Rina Wijaya" autoComplete="off" required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="cust-wa">Nomor WhatsApp <span className="font-normal text-muted-foreground">(opsional)</span></Label>
              <Input id="cust-wa" type="tel" inputMode="tel" autoComplete="off" placeholder="mis. 081234567890" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="cust-email">Email <span className="font-normal text-muted-foreground">(opsional)</span></Label>
              <Input id="cust-email" type="email" inputMode="email" autoComplete="off" placeholder="mis. rina@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="cust-kota">Kota <span className="font-normal text-muted-foreground">(opsional)</span></Label>
                <Input id="cust-kota" placeholder="mis. Bandung" autoComplete="off" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="cust-prov">Provinsi <span className="font-normal text-muted-foreground">(opsional)</span></Label>
                <Input id="cust-prov" placeholder="mis. Jawa Barat" autoComplete="off" value={province} onChange={(e) => setProvince(e.target.value)} />
              </div>
            </div>
          </div>

          <DialogFooter>
            <DialogClose render={<Button variant="outline">Tutup</Button>} />
            <Button disabled={pending || !name.trim()} onClick={save}>
              <Save aria-hidden />
              {pending ? "Menyimpan…" : "Simpan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function PelangganClient({ customers, total, segment }: {
  customers: CustomerRow[]; total: number;
  /** Set by `?segmen=<id>`: every row and figure below is that segment's only. */
  segment: { id: string; name: string; rule: string } | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: ViewKey = params.get("view") === "grup" ? "grup" : "tabel";
  const viewHref = (key: ViewKey) => {
    const q = new URLSearchParams({ ...(key === "tabel" ? {} : { view: key }), ...(segment ? { segmen: segment.id } : {}) }).toString();
    return q ? `${pathname}?${q}` : pathname;
  };
  const [tab, setTab] = useState<"semua" | Segment>("semua");
  const [account, setAccount] = useState<AccountTab>("semua");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("spent");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // ---- stats ----
  // Every one of these is counted from the rows on this page. The old "Total Pelanggan: 3.128
  // (+8,2% bulan ini)" was neither: the store has 24 customers and nothing anywhere computed a
  // month-over-month change.
  const registeredCount = customers.filter((c) => c.registered).length;
  const guestCount = customers.length - registeredCount;
  const vipCount = customers.filter((c) => c.segment === "vip").length;
  const avgSpent = customers.length
    ? Math.round(customers.reduce((a, c) => a + c.spent, 0) / customers.length)
    : 0;
  const activeCount = customers.filter((c) => c.orders > 0).length;

  const counts = useMemo(() => {
    const c: Record<string, number> = { semua: customers.length };
    for (const seg of ["baru", "reguler", "loyal", "vip"] as Segment[]) {
      c[seg] = customers.filter((x) => x.segment === seg).length;
    }
    return c;
  }, [customers]);

  const accountCounts: Record<AccountTab, number> = {
    semua: customers.length,
    terdaftar: registeredCount,
    tamu: guestCount,
  };

  const rows = useMemo(() => {
    let list = customers.slice();
    if (tab !== "semua") list = list.filter((c) => c.segment === tab);
    if (account !== "semua") list = list.filter((c) => (account === "terdaftar" ? c.registered : !c.registered));
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q),
      );
    }
    list.sort((a, b) => {
      if (sort === "spent") return b.spent - a.spent;
      if (sort === "orders") return b.orders - a.orders;
      return a.joinedDaysAgo - b.joinedDaysAgo;
    });
    return list;
  }, [customers, tab, account, query, sort]);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) rows.forEach((r) => next.delete(r.id));
      else rows.forEach((r) => next.add(r.id));
      return next;
    });
  }
  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const stats = [
    {
      label: segment ? "Pelanggan di segmen" : "Total Pelanggan",
      value: num(total),
      delta: `${num(registeredCount)} terdaftar · ${num(guestCount)} tamu`,
    },
    {
      label: "Pelanggan VIP",
      value: num(vipCount),
      // `share()`, not a hand-rolled `Math.round(...) + "%"`. Same figure, one formatter — and the
      // `customers.length` guard is the denominator rule: 0/0 is NaN, never "0%".
      delta: customers.length
        ? `${share((vipCount / customers.length) * 100, 0)} dari total`
        : NO_FIGURE,
    },
    {
      label: "Rata-rata Belanja",
      value: IDR(avgSpent, { compact: true }),
      delta: "per pelanggan",
    },
    {
      label: "Pelanggan Aktif",
      value: num(activeCount),
      delta: "pernah bertransaksi",
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader icon={Users}
        title="Pelanggan"
        desc="Kelola data pelanggan dan segmen mereka."
      >
        <ViewSwitch LinkComponent={Link} current={view} options={(Object.keys(VIEW_META) as ViewKey[]).map((key) => ({ key, ...VIEW_META[key], href: viewHref(key) }))} />
        <Button
          variant="outline"
          className="gap-2"
          onClick={() => exportCsv("pelanggan", rows.map((c) => ({ Nama: c.name, Email: c.email, Telepon: c.phone, Kota: c.city, Pesanan: c.orders, "Total Belanja": c.spent, Segmen: c.segment, Akun: c.registered ? "Terdaftar" : "Tamu" })))}
        >
          <Download className="size-4" /> Ekspor
        </Button>
        <AddCustomerDialog />
      </PageHeader>

      {segment && (
        <div className="flex items-center gap-3 rounded-lg bg-primary/8 py-2 pr-2 pl-3" data-segment-filter>
          <Layers aria-hidden className="size-4 shrink-0 text-primary" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="block font-medium break-words">{segment.name}</span>
            <span className="block text-muted-foreground">{segment.rule}</span>
          </p>
          <Button variant="ghost" size="sm" className="shrink-0 max-sm:h-11" nativeButton={false} render={<Link href="/pelanggan" />}>
            <X aria-hidden /> Semua<span className="max-sm:sr-only"> pelanggan</span>
          </Button>
        </div>
      )}

      {/* stat cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {stats.map((s) => (
          <KpiTile key={s.label} label={s.label} value={s.value} caption={<span className="tabular-nums">{s.delta}</span>} />
        ))}
      </div>

      <Card className="gap-0 py-0">
        {/* segment tabs + toolbar */}
        {/* Two rows: the segment strip gets the whole width (with icons it no longer fits beside the
            account filter, search and sort at 1440 px, and the VIP tab was clipped). */}
        <div className="flex flex-col gap-3 p-4">
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as "semua" | Segment)}
            className="min-w-0"
          >
            <TabStrip>
            <TabsList className="w-max">
              {SEGMENT_TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key} className="gap-1.5">
                  <t.icon aria-hidden className="size-4" />
                  {t.label}
                  <span className="rounded-full bg-muted-foreground/15 px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
                    {counts[t.key]}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
            </TabStrip>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={account} onValueChange={(v) => setAccount(v as AccountTab)}>
              <TabsList>
                {ACCOUNT_TABS.map(([k, label, Icon]) => (
                  <TabsTrigger key={k} value={k} className="gap-1.5">
                    <Icon aria-hidden className="size-4" />
                    {label}
                    <span className="rounded-full bg-muted-foreground/15 px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
                      {accountCounts[k]}
                    </span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <SearchInput
              label="Cari pelanggan"
              value={query}
              onValueChange={setQuery}
              placeholder="Cari nama atau email…"
              inputClassName="h-8 w-full sm:w-64"
            />
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="sm" className="whitespace-nowrap max-sm:size-11" aria-label={`Urutkan: ${SORTS[sort]}`}>
                    <ArrowUpDown aria-hidden className="size-4" />
                    <span className="hidden sm:inline">{SORTS[sort]}</span>
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Urutkan</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {(Object.keys(SORTS) as SortKey[]).map((k) => (
                  <DropdownMenuItem
                    key={k}
                    onClick={() => setSort(k)}
                    className={cn(sort === k && "font-medium text-foreground")}
                  >
                    {SORTS[k]} {sort === k && <Check aria-hidden className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Grup: the same filtered rows split by segment, highest first; each group sums its spend. */}
        {view === "grup" ? (
          <div className="flex flex-col gap-3 px-4 pb-2" data-customer-groups>
            {rows.length === 0 && (
              <p className="py-12 text-center text-sm text-muted-foreground">
                {customers.length === 0 ? "Belum ada pelanggan." : "Tidak ada pelanggan yang cocok."}
              </p>
            )}
            {SEGMENT_ORDER.map((seg) => {
              const list = rows.filter((c) => c.segment === seg);
              if (list.length === 0) return null;
              const meta = SEGMENTS[seg];
              return (
                <BoardGroup key={seg} tone={meta.tone} title={meta.label} count={list.length} summary={IDR(list.reduce((s, c) => s + c.spent, 0))} className="bg-muted/30">
                  <ul className="flex flex-col gap-0.5 pr-1">
                    {list.map((c) => (
                      <li key={c.id}>
                        <Link
                          href={`/pelanggan/${c.id}`}
                          className="group/row flex min-h-14 items-center gap-3 rounded-md px-3 py-2 transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          <Avatar className="size-8 max-sm:hidden">
                            <AvatarFallback className="bg-muted text-xs font-medium">{initials(c.name)}</AvatarFallback>
                          </Avatar>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{c.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{[c.city, c.email].filter(Boolean).join(" · ") || "—"}</span>
                          </span>
                          <span className="w-28 shrink-0 max-md:hidden"><AccountBadge registered={c.registered} /></span>
                          <span className="w-36 shrink-0 text-right max-sm:w-auto">
                            <span className="block text-sm font-semibold tabular-nums">{IDR(c.spent)}</span>
                            <span className="block text-xs text-muted-foreground tabular-nums">{num(c.orders)} pesanan</span>
                          </span>
                          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover/row:translate-x-0.5" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </BoardGroup>
              );
            })}
          </div>
        ) : (
        /* table — cards below md (O-13): the right-hand columns used to run off a phone */
        <ResponsiveTable
          table={
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10 pl-4">
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={toggleAll}
                      aria-label="Pilih semua"
                    />
                  </TableHead>
                  <TableHead>Pelanggan</TableHead>
                  <TableHead className="hidden xl:table-cell">Kota</TableHead>
                  <TableHead className="text-right">Pesanan</TableHead>
                  <TableHead className="text-right">Total Belanja</TableHead>
                  <TableHead>Segmen</TableHead>
                  <TableHead>Akun</TableHead>
                  <TableHead className="hidden text-right xl:table-cell">
                    Bergabung
                  </TableHead>
                  <TableHead className="w-10 pr-4" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow
                    key={c.id}
                    className="cursor-pointer"
                    data-state={selected.has(c.id) ? "selected" : undefined}
                    onClick={() => router.push(`/pelanggan/${c.id}`)}
                  >
                    <TableCell
                      className="pl-4"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        checked={selected.has(c.id)}
                        onCheckedChange={() => toggleOne(c.id)}
                        aria-label={`Pilih ${c.name}`}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Avatar className="size-8">
                          <AvatarFallback className="bg-muted text-xs font-medium">
                            {initials(c.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">
                            {c.name}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {c.email}
                          </div>
                          {/* Kota is its own column only from xl; below it rides under the email. */}
                          {c.city ? <div className="truncate text-xs text-muted-foreground xl:hidden">{c.city}</div> : null}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground xl:table-cell">
                      {c.city}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {num(c.orders)}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {IDR(c.spent)}
                    </TableCell>
                    <TableCell>
                      <SegmentBadge segment={c.segment} />
                    </TableCell>
                    <TableCell>
                      <AccountBadge registered={c.registered} />
                    </TableCell>
                    <TableCell className="hidden text-right text-sm text-muted-foreground tabular-nums xl:table-cell">
                      {joinedLabel(c.joinedDaysAgo)}
                    </TableCell>
                    <TableCell
                      className="pr-4 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <RowMenu c={c} />
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell
                      colSpan={9}
                      className="py-12 text-center text-sm text-muted-foreground"
                    >
                      {/* "yang cocok" describes a filter miss. A store with no customers at all has
                          nothing to filter — and the reason is upstream (no orders), so say that
                          rather than sending them back to the search box. */}
                      {customers.length === 0
                        ? "Belum ada pelanggan. Data pembeli tercatat sendiri begitu pesanan pertama masuk — Anda tidak perlu memasukkannya manual."
                        : "Tidak ada pelanggan yang cocok."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          }
          cards={
            rows.length === 0 ? (
              <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                {customers.length === 0
                  ? "Belum ada pelanggan. Data pembeli tercatat sendiri begitu pesanan pertama masuk — Anda tidak perlu memasukkannya manual."
                  : "Tidak ada pelanggan yang cocok."}
              </p>
            ) : (
              rows.map((c) => (
                <DataCard
                  key={c.id}
                  href={`/pelanggan/${c.id}`}
                  lead={
                    <span className="flex size-11 items-center justify-center">
                      <Checkbox
                        checked={selected.has(c.id)}
                        onCheckedChange={() => toggleOne(c.id)}
                        aria-label={`Pilih ${c.name}`}
                        className="after:-inset-x-3.5 after:-inset-y-3.5"
                      />
                    </span>
                  }
                  title={
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{c.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{c.email || c.city}</p>
                    </div>
                  }
                  actions={<RowMenu c={c} className="size-11" />}
                >
                  <DataRow label="Total belanja" strong>{IDR(c.spent)}</DataRow>
                  <DataRow label="Pesanan">{num(c.orders)}</DataRow>
                  <DataRow label="Segmen"><SegmentBadge segment={c.segment} /></DataRow>
                  <DataRow label="Akun"><AccountBadge registered={c.registered} /></DataRow>
                </DataCard>
              ))
            )
          }
        />
        )}

        <div className="flex items-center justify-between p-4 text-xs text-muted-foreground tabular-nums">
          <span>
            Menampilkan {num(rows.length)} pelanggan
            {total > customers.length && ` dari ${num(total)} (yang belanja terbanyak)`}
            {selected.size > 0 && ` · ${num(selected.size)} dipilih`}
          </span>
        </div>
      </Card>
    </div>
  );
}
