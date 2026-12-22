"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, List, MessageSquareWarning, type LucideIcon } from "lucide-react";
import { Card } from "@tokophi/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { num } from "@tokophi/lib/format";
import { formatSpan, wibDay } from "@tokophi/lib/date-range";
import { CLAIM_LABEL, courierTicketTitle, type CourierTicketStatus } from "@tokophi/lib/courier-ticket";
import type { CourierTicketRow } from "@/lib/courier-care";
import { COURIER_TICKET_UI, CourierTicketStatusCell } from "@/components/admin/pesanan/courier-ticket-status";

type Tab = "semua" | CourierTicketStatus;
const TABS: { key: Tab; label: string; icon: LucideIcon }[] = [
  { key: "semua", label: "Semua", icon: List },
  ...(Object.keys(COURIER_TICKET_UI) as CourierTicketStatus[]).map((key) => ({ key, ...COURIER_TICKET_UI[key] })),
];
const day = (iso: string) => { const d = wibDay(new Date(iso)); return formatSpan(d, d); };

export function TicketList({ rows, total, error, connected }: { rows: CourierTicketRow[]; total: number; error: string | null; connected: boolean }) {
  const router = useRouter();
  const [tab, setTab] = React.useState<Tab>("semua");
  if (error) return <Card><EmptyState kind="galat" title="Tiket belum bisa dimuat" desc={error} action={{ label: "Coba lagi", onClick: () => router.refresh() }} /></Card>;
  if (!connected) return <Card><EmptyState icon={MessageSquareWarning} title="Akun Mengantar belum terhubung" desc="Hubungkan dulu untuk mengirim paket dan membuat tiket." action={{ label: "Buka Pengiriman", href: "/pengaturan?section=pengiriman" }} /></Card>;
  if (!rows.length) return <Card><EmptyState icon={MessageSquareWarning} title="Belum ada tiket kurir" desc="Paket macet, rusak, atau hilang? Buka pesanannya, lalu tekan Buat tiket." action={{ label: "Buka Pesanan", href: "/pesanan" }} /></Card>;

  const shown = tab === "semua" ? rows : rows.filter((r) => r.status === tab);
  return (
    <Card className="gap-0 py-0">
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="p-2">
        <TabStrip className="mx-0 px-0">
          <TabsList className="w-max">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5 max-md:min-h-11">
                <t.icon aria-hidden />
                {t.label}
                <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs font-medium tabular-nums text-muted-foreground">{t.key === "semua" ? rows.length : rows.filter((r) => r.status === t.key).length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </TabStrip>
      </Tabs>
      {!shown.length && <EmptyState kind="filter" title="Tidak ada tiket di status ini" desc="Pilih status lain." action={{ label: "Tampilkan semua", onClick: () => setTab("semua") }} />}
      <div className="space-y-0.5 p-2 pt-0">
        {shown.map((t) => {
          const body = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium break-words">{courierTicketTitle(t)}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {t.orderNumber ?? `Resi ${t.awb}, dibuat di luar TokoΦ`}{t.updatedAt ? ` · ${day(t.updatedAt)}` : ""}{t.claim ? ` · ${CLAIM_LABEL[t.claim]}` : ""}
                </span>
              </span>
              <CourierTicketStatusCell status={t.status} />
            </>
          );
          const row = "flex min-h-14 items-center gap-3 rounded-lg px-3 py-2.5";
          return t.orderNumber ? (
            <Link key={t.id} href={`/pesanan/${encodeURIComponent(t.orderNumber)}?tiket=${encodeURIComponent(t.id)}`} className={`${row} transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none`}>
              {body}
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          ) : (
            <div key={t.id} className={row}>{body}</div>
          );
        })}
      </div>
      {total > rows.length && <p className="px-5 pb-4 text-xs text-muted-foreground">Menampilkan {num(rows.length)} terbaru dari {num(total)} tiket. Sisanya ada di aplikasi Mengantar.</p>}
    </Card>
  );
}
