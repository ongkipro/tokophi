"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { LifeBuoy, ChevronRight, List, type LucideIcon } from "lucide-react";
import { Card } from "@tokophi/ui/card";
import { TicketStatusBadge, TICKET_META } from "@/components/bits";
import { timeAgo } from "@tokophi/lib/format";
import type { PTicket } from "@/lib/data";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { EmptyState } from "@tokophi/ui/admin/empty-state";

// Labels, tones and icons come from the one mapping in `components/bits.tsx` (TICKET_META).
const TABS: { key: "semua" | "open" | "answered" | "closed"; label: string; icon: LucideIcon }[] = [
  { key: "semua", label: "Semua", icon: List },
  ...(["open", "answered", "closed"] as const).map((k) => ({ key: k, label: TICKET_META[k].label, icon: TICKET_META[k].icon })),
];

export function TiketClient({ tickets }: { tickets: PTicket[] }) {
  const [tab, setTab] = useState<"semua" | "open" | "answered" | "closed">("semua");
  const count = (k: string) => (k === "semua" ? tickets.length : tickets.filter((t) => t.status === k).length);
  const rows = useMemo(() => (tab === "semua" ? tickets : tickets.filter((t) => t.status === tab)), [tab, tickets]);

  return (
    <Card className="gap-0 py-0">
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="p-2">
        {/* Inside a card with p-2: the strip's default -mx-4 bleed is wider than that padding, so the card clipped the last tab by 8px on phones. */}
        <TabStrip className="mx-0 px-0">
          <TabsList className="w-max">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5 max-md:min-h-11">
                <t.icon aria-hidden className="size-3.5" />
                {t.label}
                <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs font-medium tabular-nums text-muted-foreground group-data-[variant=default]/tabs-list:data-active:bg-primary/15 group-data-[variant=default]/tabs-list:data-active:text-primary">{count(t.key)}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </TabStrip>
      </Tabs>
      {rows.length === 0 ? (
        <EmptyState icon={LifeBuoy} title={tab === "semua" ? "Belum ada tiket" : "Tidak ada tiket di tab ini"} />
      ) : (
        // Rows are told apart by their own height and a hover tone, not by a rule between them.
        <div className="space-y-0.5 p-2 pt-0">
        {rows.map((t) => (
          <Link key={t.id} href={`/tiket/${t.id}`} className="flex min-h-14 items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{t.subject}</div>
              <div className="truncate text-xs text-muted-foreground tabular-nums">{t.storeName} · {timeAgo(t.minutesAgo)}</div>
            </div>
            <TicketStatusBadge status={t.status} className="shrink-0" />
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        ))}
        </div>
      )}
    </Card>
  );
}
