"use client";
import * as React from "react";
import Link from "next/link";
import { ChevronRight, Plus, TriangleAlert } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@tokophi/ui/dialog";
import { SearchInput } from "@tokophi/ui/admin/search-input";
import { OrderStatusBadge } from "@/components/admin/order-status";
import { useCan } from "@/components/admin/permissions";
import { searchTicketableOrders } from "@/lib/actions/courier-ticket";
import type { TicketableOrder } from "@/lib/courier-care";

/** A ticket belongs to a waybill, so it starts by picking the order; the form itself opens on the order page. */
export function NewTicketPicker() {
  const canWrite = useCan("orders:write");
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [rows, setRows] = React.useState<TicketableOrder[] | "error" | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let live = true; // an older answer must not replace a newer one
    const t = setTimeout(() => {
      searchTicketableOrders(q).then((r) => live && setRows(r), () => live && setRows("error"));
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [open, q]);

  if (!canWrite) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button className="gap-1.5"><Plus className="size-4" /> Buat tiket</Button>} />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pilih pesanan</DialogTitle>
          <DialogDescription>Hanya pesanan yang sudah punya resi Mengantar.</DialogDescription>
        </DialogHeader>
        <SearchInput label="Cari pesanan" value={q} onValueChange={setQ} placeholder="Nomor, resi, atau nama pembeli" />
        <div aria-live="polite" className="min-h-40 space-y-0.5">
          {rows === null && <p className="py-6 text-center text-sm text-muted-foreground">Memuat…</p>}
          {rows === "error" && <p className="py-6 text-center text-sm text-destructive">Pesanan belum bisa dimuat. Coba lagi sebentar.</p>}
          {Array.isArray(rows) && !rows.length && <p className="py-6 text-center text-sm text-muted-foreground">{q ? "Tidak ada pesanan yang cocok." : "Belum ada pesanan yang dikirim lewat Mengantar."}</p>}
          {Array.isArray(rows) && rows.map((o) => (
            <Link key={o.number} href={`/pesanan/${encodeURIComponent(o.number)}?buat=1`} className="flex min-h-14 items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium break-words">{o.number} · {o.buyer}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">Resi {o.awb}</span>
                {o.problem && <span className="flex items-center gap-1 text-xs font-medium text-warning"><TriangleAlert aria-hidden className="size-3.5" /> Kurir melaporkan kendala</span>}
              </span>
              <OrderStatusBadge status={o.status} weight="soft" />
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
