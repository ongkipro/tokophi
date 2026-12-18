"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { LifeBuoy, ChevronRight } from "lucide-react";
import { Card } from "@tokophi/ui/card";
import { Badge } from "@tokophi/ui/badge";
import { cn } from "@tokophi/ui/lib/utils";
import { timeAgo } from "@tokophi/lib/format";
import type { PTicket } from "@/lib/data";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { EmptyState } from "@tokophi/ui/admin/empty-state";

// Platform-facing labels: "open" = a merchant is waiting on us.
export const TICKET_UI: Record<string, { label: string; variant: "warning" | "success" | "secondary" }> = {
  open: { label: "Perlu dibalas", variant: "warning" },
  answered: { label: "Dibalas", variant: "success" },
  closed: { label: "Selesai", variant: "secondary" },
};

const TABS: { key: "semua" | "open" | "answered" | "closed"; label: string }[] = [
  { key: "semua", label: "Semua" },
  { key: "open", label: "Perlu dibalas" },
  { key: "answered", label: "Dibalas" },
  { key: "closed", label: "Selesai" },
];

export function TiketClient({ tickets }: { tickets: PTicket[] }) {
  const [tab, setTab] = useState<"semua" | "open" | "answered" | "closed">("semua");
  const count = (k: string) => (k === "semua" ? tickets.length : tickets.filter((t) => t.status === k).length);
  const rows = useMemo(() => (tab === "semua" ? tickets : tickets.filter((t) => t.status === tab)), [tab, tickets]);

  return (
    <Card className="gap-0 py-0">
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="border-b p-2">
        {/* Inside a card with p-2: the strip's default -mx-4 bleed is wider than that padding, so the card clipped the last tab by 8px on phones. */}
        <TabStrip className="mx-0 px-0">
          <TabsList className="w-max">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5">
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
        rows.map((t, i) => (
          <Link key={t.id} href={`/tiket/${t.id}`} className={cn("flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40", i > 0 && "border-t")}>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{t.subject}</div>
              <div className="text-xs text-muted-foreground">{t.storeName} · {timeAgo(t.minutesAgo)}</div>
            </div>
            <Badge variant={TICKET_UI[t.status]?.variant ?? "secondary"}>{TICKET_UI[t.status]?.label ?? t.status}</Badge>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        ))
      )}
    </Card>
  );
}
