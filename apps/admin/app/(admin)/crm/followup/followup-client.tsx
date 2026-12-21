"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setFollowupStatus } from "@/lib/actions/crm";
import { useCan } from "@/components/admin/permissions";
import { useStoreName } from "@/components/admin/store-context";
import {
  Send,
  MoreHorizontal,
  Check,
  ShoppingCart,
  CreditCard,
  PackageCheck,
  Star,
  Repeat,
  MessageCircle,
  Eye,
  ChevronDown,
  Layers,
  List,
  Clock3,
  TriangleAlert,
  CircleCheck,
  type LucideIcon,
} from "lucide-react";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { FOLLOWUP_STATUS } from "@/components/admin/keuangan/board-status";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { Card } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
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
import {
  type Followup,
  type FollowupType,
  type FollowupStatus,
  type WaTemplate,
} from "@/lib/types/domain";
import { num, waLink, fillTemplate } from "@tokophi/lib/format";
import { cn } from "@tokophi/ui/lib/utils";
import { SearchInput } from "@tokophi/ui/admin/search-input";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { TileButton } from "@/components/admin/keuangan/tile-link";


// ---- helpers ----
function initials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

// A follow-up TYPE is a category, not a verdict, so it is told apart by its glyph and word on a
// neutral chip. It used to borrow status colours (red for "Pembayaran"), which read as "something is
// wrong" on a row that only says what kind of message it is.
type TypeMeta = { label: string; Icon: LucideIcon };
const TYPE_META: Record<FollowupType, TypeMeta> = {
  keranjang: { label: "Keranjang", Icon: ShoppingCart },
  pembayaran: { label: "Pembayaran", Icon: CreditCard },
  konfirmasi: { label: "Konfirmasi", Icon: PackageCheck },
  pascabeli: { label: "Pasca-beli", Icon: MessageCircle },
  repeat: { label: "Repeat order", Icon: Repeat },
  ulasan: { label: "Ulasan", Icon: Star },
};
const typeMeta = (type: FollowupType): TypeMeta => TYPE_META[type];

const ALL_TYPES: FollowupType[] = [
  "keranjang",
  "pembayaran",
  "konfirmasi",
  "pascabeli",
  "repeat",
  "ulasan",
];

// Build the prefilled WhatsApp message for a follow-up using a given template body.
//
// ⚠️ `link: ""` is not padding. `fillTemplate` leaves an UNKNOWN token verbatim, so a merchant who
// types `{{link}}` into the keranjang template would otherwise send the literal string `{{link}}` to
// a customer from this screen. A follow-up row has no `checkout_sessions.session_id`, so there is no
// recovery link to mint here — only Keranjang Ditinggal (`lib/data/checkout.ts`) can produce one.
// Collapsing it to empty is the honest answer; emitting the placeholder is not.
function buildMessage(f: Followup, body: string, toko: string) {
  return fillTemplate(body, {
    nama: f.customer,
    produk: f.context,
    no_pesanan: f.context,
    total: f.context,
    toko,
    link: "",
  });
}

type TabKey = "semua" | "menunggu" | "telat" | "selesai";
const TABS: Array<{ key: TabKey; label: string; Icon: LucideIcon }> = [
  { key: "semua", label: "Semua", Icon: List },
  { key: "menunggu", label: "Menunggu", Icon: Clock3 },
  { key: "telat", label: "Telat", Icon: TriangleAlert },
  { key: "selesai", label: "Selesai", Icon: CircleCheck },
];

export function FollowupClient({ followups, templates }: { followups: Followup[]; templates: WaTemplate[] }) {
  const [tab, setTab] = useState<TabKey>("semua");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"semua" | FollowupType>("semua");
  const [done, setDone] = useState<Set<string>>(new Set());
  const router = useRouter();
  const canWrite = useCan("crm:write");
  const storeName = useStoreName();
  const [, startTransition] = useActionTransition();

  function markDone(id: string) {
    setDone((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    startTransition(async () => {
      try {
        await setFollowupStatus(id, "selesai");
        toast.success("Follow-up ditandai selesai");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal memperbarui follow-up"));
      }
    });
  }

  // Effective status accounts for rows marked done this session.
  const effStatus = (f: Followup): FollowupStatus =>
    done.has(f.id) ? "selesai" : f.status;
  const isTelat = (f: Followup) => f.dueDays < 0 && effStatus(f) === "menunggu";

  // ⚠️ `followups` belongs in all three deps lists below. `router.refresh()` re-renders with fresh
  // server props WITHOUT remounting, so a memo keyed only on local state kept showing rows the
  // server no longer returns. `effStatus`/`isTelat` stay OUT (and the eslint line stays disabled):
  // they are re-created every render, so listing them would defeat the memo entirely — `done`, the
  // state they close over, is already listed.
  // ---- stats ----
  const stats = useMemo(() => {
    const menunggu = followups.filter((f) => effStatus(f) === "menunggu").length;
    const telat = followups.filter((f) => isTelat(f)).length;
    const terkirim = followups.filter((f) => effStatus(f) === "terkirim").length;
    const dibalas = followups.filter((f) => effStatus(f) === "dibalas").length;
    // Each tile opens the tab that lists exactly its rows; Terkirim and Dibalas have no tab of their
    // own, so they are shown and not linked (`tab: null`).
    return [
      { label: "Menunggu", value: menunggu, tab: "menunggu" as TabKey | null },
      { label: "Telat", value: telat, tab: "telat" as TabKey | null },
      { label: "Terkirim", value: terkirim, tab: null },
      { label: "Dibalas", value: dibalas, tab: null },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, followups]);

  // ---- tab counts ----
  const counts = useMemo(() => {
    return {
      semua: followups.length,
      menunggu: followups.filter((f) => effStatus(f) === "menunggu").length,
      telat: followups.filter((f) => isTelat(f)).length,
      selesai: followups.filter((f) => effStatus(f) === "selesai").length,
    } as Record<TabKey, number>;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, followups]);

  // ---- filtered rows ----
  const rows = useMemo(() => {
    let list = followups.slice();
    if (tab === "menunggu") list = list.filter((f) => effStatus(f) === "menunggu");
    else if (tab === "telat") list = list.filter((f) => isTelat(f));
    else if (tab === "selesai") list = list.filter((f) => effStatus(f) === "selesai");

    if (typeFilter !== "semua") list = list.filter((f) => f.type === typeFilter);

    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (f) =>
          f.customer.toLowerCase().includes(q) ||
          f.context.toLowerCase().includes(q),
      );
    }
    // Overdue first, then due today, then upcoming.
    return list.sort((a, b) => a.dueDays - b.dueDays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, typeFilter, query, done, followups]);

  return (
    <div className="space-y-5">
      <PageHeader icon={Send}
        title="Follow-up WhatsApp"
        desc="Tindak lanjuti pelanggan otomatis via WhatsApp — keranjang, pembayaran, pasca-beli, dan repeat order."
      />

      {/* stat cards */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {stats.map((s) => {
          const tile = <KpiTile label={s.label} value={num(s.value)} />;
          const tab = s.tab;
          return tab ? (
            <TileButton key={s.label} onClick={() => setTab(tab)}>{tile}</TileButton>
          ) : (
            <div key={s.label}>{tile}</div>
          );
        })}
      </div>

      <Card className="gap-0 py-0">
        {/* tabs + toolbar */}
        <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="min-w-0">
            <TabStrip>
            <TabsList className="w-max">
              {TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key} className="gap-1.5">
                  <t.Icon aria-hidden />
                  {t.label}
                  <span className="rounded-full bg-muted-foreground/15 px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
                    {counts[t.key]}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
            </TabStrip>
          </Tabs>

          <div className="flex items-center gap-2">
            <SearchInput
              label="Cari follow-up"
              value={query}
              onValueChange={setQuery}
              placeholder="Cari pelanggan atau konteks…"
              inputClassName="h-8 w-full sm:w-64"
            />
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="sm" className="gap-2 whitespace-nowrap max-sm:h-10">
                    <Layers aria-hidden className="size-4" />
                    <span className="hidden sm:inline">
                      {typeFilter === "semua"
                        ? "Semua jenis"
                        : typeMeta(typeFilter).label}
                    </span>
                    <span className="sm:hidden">Jenis</span>
                    <ChevronDown aria-hidden className="size-4" />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Jenis follow-up</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setTypeFilter("semua")}
                  className={cn(
                    typeFilter === "semua" && "font-medium text-foreground",
                  )}
                >
                  <Layers aria-hidden className="size-4" />
                  <span className="flex-1">Semua jenis</span>
                  {typeFilter === "semua" && <Check aria-hidden className="size-4 text-primary" />}
                </DropdownMenuItem>
                {ALL_TYPES.map((t) => {
                  const m = typeMeta(t);
                  return (
                    <DropdownMenuItem
                      key={t}
                      onClick={() => setTypeFilter(t)}
                      className={cn(
                        typeFilter === t && "font-medium text-foreground",
                      )}
                    >
                      <m.Icon aria-hidden className="size-4" />
                      <span className="flex-1">{m.label}</span>
                      {typeFilter === t && <Check aria-hidden className="size-4 text-primary" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* table */}
        <Table>
          {/* Column labels describe rows; with zero rows they assert a table there is nothing to
              read, which reads as a failed load. Same rule as the keranjang table. */}
          {rows.length > 0 && (
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Pelanggan</TableHead>
                <TableHead className="hidden sm:table-cell">Jenis</TableHead>
                <TableHead className="hidden lg:table-cell">Konteks</TableHead>
                <TableHead className="hidden md:table-cell">Jadwal</TableHead>
                <TableHead className="hidden sm:table-cell">Status</TableHead>
                <TableHead className="w-[1%] pr-4 text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
          )}
          <TableBody>
            {rows.map((f) => {
              const meta = typeMeta(f.type);
              const status = effStatus(f);
              const smeta = FOLLOWUP_STATUS[status];
              const isDone = status === "selesai";
              const tpl =
                templates.find((t) => t.type === f.type) ?? templates[0];
              const primaryLink = waLink(f.phone, buildMessage(f, tpl?.body ?? "", storeName));

              return (
                <TableRow key={f.id} className="hover:bg-muted/40">
                  {/* Pelanggan */}
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <Avatar className="hidden size-8 sm:flex">
                        <AvatarFallback className="bg-muted text-xs font-medium">
                          {initials(f.customer)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">
                          {f.customer}
                        </div>
                        <div className="truncate text-xs text-muted-foreground tabular-nums">
                          +{f.phone}
                        </div>
                        {/* Phone: status under the name so the Aksi button fits (O-13). */}
                        <div className="mt-1 sm:hidden">
                          <StatusCell tone={smeta.tone} icon={smeta.icon}>{smeta.label}</StatusCell>
                        </div>
                      </div>
                    </div>
                  </TableCell>

                  {/* Jenis */}
                  <TableCell className="hidden sm:table-cell">
                    <span className="inline-flex h-6 items-center gap-1 rounded-md bg-muted px-2 text-xs font-medium text-muted-foreground">
                      <meta.Icon aria-hidden className="size-3.5" />
                      {meta.label}
                    </span>
                  </TableCell>

                  {/* Konteks */}
                  <TableCell className="hidden max-w-[220px] lg:table-cell">
                    <span className="block truncate text-sm text-muted-foreground">
                      {f.context}
                    </span>
                  </TableCell>

                  {/* Jadwal */}
                  <TableCell className="hidden md:table-cell">
                    <DueLabel dueDays={f.dueDays} />
                  </TableCell>

                  {/* Status */}
                  <TableCell className="hidden sm:table-cell">
                    <StatusCell tone={smeta.tone} icon={smeta.icon}>{smeta.label}</StatusCell>
                  </TableCell>

                  {/* Aksi */}
                  <TableCell className="pr-4 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {isDone ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled
                          className="gap-1.5"
                        >
                          <Check aria-hidden className="size-4" /> Selesai
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          nativeButton={false}
                          className="gap-1.5"
                          render={
                            <a
                              href={primaryLink}
                              target="_blank"
                              rel="noopener noreferrer"
                            />
                          }
                        >
                          <Send aria-hidden className="size-4" /> Kirim WA
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Aksi lainnya untuk ${f.customer}`}
                            >
                              <MoreHorizontal aria-hidden className="size-4" />
                            </Button>
                          }
                        />
                        <DropdownMenuContent align="end" className="w-60">
                          <DropdownMenuLabel>Ganti template</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {templates.map((t) => (
                            <DropdownMenuItem
                              key={t.id}
                              render={
                                <a
                                  href={waLink(f.phone, buildMessage(f, t.body, storeName))}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                />
                              }
                            >
                              <MessageCircle aria-hidden className="size-4" /> {t.name}
                            </DropdownMenuItem>
                          ))}
                          {canWrite && <DropdownMenuSeparator />}
                          {canWrite && (
                            <DropdownMenuItem
                              disabled={isDone}
                              onClick={() => markDone(f.id)}
                            >
                              <Check aria-hidden className="size-4" /> Tandai selesai
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            render={<a href={`/pelanggan?cari=${encodeURIComponent(f.customer)}`} />}
                          >
                            <Eye aria-hidden className="size-4" /> Lihat pelanggan
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {/* A store with no follow-ups at all was told its filter missed. A follow-up is WRITTEN
                by pressing "Hubungi via WA" on an abandoned cart (recordCartContact), so that screen
                is the honest next step — not a create button this page does not have. */}
            {rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={6} className="p-0">
                  {followups.length === 0 ? (
                    <EmptyState
                      icon={Send}
                      title="Belum ada follow-up"
                      desc="Follow-up tercatat di sini saat Anda menghubungi pembeli dari daftar keranjang ditinggal, supaya tidak ada yang terlewat."
                      action={{ label: "Lihat keranjang ditinggal", href: "/pelanggan/keranjang" }}
                    />
                  ) : (
                    <EmptyState
                      kind="filter"
                      title="Tidak ada follow-up yang cocok"
                      desc="Tidak ada follow-up pada tab, jenis, dan kata kunci ini."
                      action={{
                        label: "Hapus filter",
                        onClick: () => {
                          setTab("semua");
                          setTypeFilter("semua");
                          setQuery("");
                        },
                      }}
                    />
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>

        <div className="flex items-center justify-between px-4 pt-2 pb-4 text-xs text-muted-foreground">
          <span className="tabular-nums">Menampilkan {num(rows.length)} follow-up</span>
        </div>
      </Card>
    </div>
  );
}

function DueLabel({ dueDays }: { dueDays: number }) {
  if (dueDays === 0)
    return (
      <span className="text-sm font-medium text-warning">
        Hari ini
      </span>
    );
  if (dueDays < 0)
    return (
      <span className="text-sm font-medium text-destructive">
        Telat {Math.abs(dueDays)} hari
      </span>
    );
  return (
    <span className="text-sm text-muted-foreground">{dueDays} hari lagi</span>
  );
}
