"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LifeBuoy, ChevronDown, Check, X, UserRound, List, type LucideIcon } from "lucide-react";
import { Card } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@tokophi/ui/dropdown-menu";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { SearchInput } from "@tokophi/ui/admin/search-input";
import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import { cn } from "@tokophi/ui/lib/utils";
import { timeAgo } from "@tokophi/lib/format";
import { matchPreset } from "@tokophi/lib/date-range";
import { TICKET_CATEGORIES, TICKET_PRIORITIES, categoryLabel, priorityLabel } from "@tokophi/lib/support";
import { TicketStatusBadge, TicketPriorityBadge, TICKET_META } from "@/components/bits";
import type { TicketFilters, TicketInbox } from "@/lib/data";

type Tab = "open" | "answered" | "closed" | "semua";
// "Perlu dibalas" first and the default: the tab IS the work queue.
const TABS: { key: Tab; label: string; icon: LucideIcon }[] = [
  ...(["open", "answered", "closed"] as const).map((k) => ({ key: k as Tab, label: TICKET_META[k].label, icon: TICKET_META[k].icon })),
  { key: "semua", label: "Semua", icon: List },
];

function useUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const href = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    const s = q.toString();
    return s ? `${pathname}?${s}` : pathname;
  };
  return { href, go: (patch: Record<string, string | undefined>) => router.push(href(patch), { scroll: false }) };
}

function FilterMenu({ label, value, options, onPick }: { label: string; value?: string; options: { key: string; label: string }[]; onPick: (k?: string) => void }) {
  const current = options.find((o) => o.key === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" className="gap-1.5">
            <span className="text-muted-foreground">{label}:</span>
            <span className="font-medium">{current?.label ?? "Semua"}</span>
            <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="w-56">
        {[{ key: "", label: "Semua" }, ...options].map((o) => (
          <DropdownMenuItem key={o.key || "all"} onClick={() => onPick(o.key || undefined)} className="justify-between">
            {o.label}
            {(o.key || undefined) === value && <Check aria-hidden className="size-4 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TiketClient({
  inbox, filters, statusTab, admins, viewerId, today,
}: {
  inbox: TicketInbox;
  filters: TicketFilters;
  statusTab: Tab;
  admins: { id: string; name: string }[];
  viewerId: string;
  today: string;
}) {
  const { href, go } = useUrl();
  const [q, setQ] = React.useState(filters.q ?? "");
  const assigneeOptions = [
    { key: "saya", label: "Saya" },
    { key: "kosong", label: "Belum ditugaskan" },
    ...admins.filter((a) => a.id !== viewerId).map((a) => ({ key: a.id, label: a.name })),
  ];
  const span = filters.from && filters.to ? { from: filters.from, to: filters.to } : null;
  const picked: PickedRange = span ? { preset: matchPreset(span, today), span } : { preset: "all", span: null };
  const active = !!(filters.q || filters.category || filters.priority || filters.assignee || span);
  const reset = () => { setQ(""); go({ q: undefined, kategori: undefined, prioritas: undefined, petugas: undefined, dari: undefined, sampai: undefined }); };

  return (
    <Card className="gap-0 py-0">
      {/* status tabs — real links, so a tab opens in a new tab and keeps every other filter */}
      <div className="p-2">
        <TabStrip className="mx-0 px-0">
          <nav aria-label="Status tiket" className="flex w-max gap-1">
            {TABS.map((t) => {
              const on = statusTab === t.key;
              return (
                <Link
                  key={t.key}
                  href={href({ status: t.key === "open" ? undefined : t.key })}
                  scroll={false}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors max-md:min-h-11",
                    on ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <t.icon aria-hidden className="size-3.5" />
                  {t.label}
                  <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs tabular-nums">{inbox.counts[t.key]}</span>
                </Link>
              );
            })}
          </nav>
        </TabStrip>
      </div>

      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
        <form
          className="w-full sm:w-64"
          onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() || undefined }); }}
        >
          <SearchInput label="Cari tiket atau toko" value={q} onValueChange={setQ} placeholder="Cari subjek atau toko… (Enter)" inputClassName="h-8" />
        </form>
        <FilterMenu label="Kategori" value={filters.category} options={TICKET_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))} onPick={(k) => go({ kategori: k })} />
        <FilterMenu label="Prioritas" value={filters.priority} options={[...TICKET_PRIORITIES].reverse().map((p) => ({ key: p.key, label: p.label }))} onPick={(k) => go({ prioritas: k })} />
        <FilterMenu label="Petugas" value={filters.assignee} options={assigneeOptions} onPick={(k) => go({ petugas: k })} />
        <DateRangePicker
          size="sm" align="start" today={today} allowAllTime value={picked} note="menurut tanggal tiket dibuat"
          onApply={(v) => go(v.span ? { dari: v.span.from, sampai: v.span.to } : { dari: undefined, sampai: undefined })}
        />
        {active && (
          <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={reset}>
            <X aria-hidden className="size-3.5" /> Reset
          </Button>
        )}
      </div>

      {inbox.rows.length === 0 ? (
        inbox.counts.semua === 0 && !active ? (
          <EmptyState icon={LifeBuoy} title="Belum ada tiket" desc="Tiket dari Bantuan setiap toko muncul di sini." />
        ) : (
          <EmptyState
            kind="filter"
            title={statusTab === "open" && !active ? "Tidak ada tiket yang perlu dibalas" : "Tidak ada tiket di filter ini"}
            desc={active ? "Longgarkan filternya untuk melihat lebih banyak." : "Antrean beres."}
            action={active ? { label: "Hapus filter", onClick: reset } : undefined}
          />
        )
      ) : (
        <ul className="space-y-0.5 p-2 pt-0">
          {inbox.rows.map((t) => (
            <li key={t.id}>
              <Link
                href={`/tiket/${t.id}`}
                className="flex min-h-14 items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span aria-hidden className={cn("size-2 shrink-0 rounded-full", t.unread ? "bg-primary" : "bg-transparent")} />
                <div className="min-w-0 flex-1">
                  <div className={cn("truncate text-sm", t.unread ? "font-semibold" : "font-medium")}>
                    {t.subject}
                    {t.unread && <span className="sr-only"> (pesan baru dari toko)</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground tabular-nums">
                    {t.storeName} · {categoryLabel(t.category)} · {timeAgo(t.minutesAgo)}
                  </div>
                </div>
                <span className="hidden w-36 shrink-0 items-center gap-1.5 truncate text-xs text-muted-foreground lg:inline-flex">
                  <UserRound aria-hidden className="size-3.5 shrink-0" />
                  {t.assigneeId === viewerId ? "Saya" : (t.assigneeName ?? "Belum ditugaskan")}
                </span>
                <TicketPriorityBadge priority={t.priority} className="hidden shrink-0 sm:inline-flex" />
                <TicketStatusBadge status={t.status} className="shrink-0" />
                <span className="sr-only sm:hidden">Prioritas {priorityLabel(t.priority)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {inbox.capped && <p className="px-5 pb-4 text-xs text-muted-foreground">Menampilkan 300 tiket teratas. Persempit dengan filter untuk melihat sisanya.</p>}
    </Card>
  );
}
