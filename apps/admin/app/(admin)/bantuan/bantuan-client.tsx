"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from "@tokophi/ui/dialog";
import { Plus, LifeBuoy, ChevronRight } from "lucide-react";
import { createTicket } from "@/lib/actions/support";
import type { TicketRow } from "@/lib/data/support";
import { useCan } from "@/components/admin/permissions";
import { timeAgo } from "@tokophi/lib/format";
import { TicketStatus } from "./ticket-status";
import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { formatSpan, wibDay } from "@tokophi/lib/date-range";

export function BantuanClient({ tickets, today }: { tickets: TicketRow[]; today: string }) {
  const router = useRouter();
  const canWrite = useCan("support:write");
  const [pending, start] = useActionTransition();
  const [open, setOpen] = React.useState(false);
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");
  // Every ticket of the store is already loaded (a store has few), so the period filters here.
  // A ticket belongs to the WIB day it was OPENED; the row says both dates so that is visible.
  const [range, setRange] = React.useState<PickedRange>({ preset: "all", span: null });
  const shown = range.span
    ? tickets.filter((t) => { const d = wibDay(t.createdAt); return d >= range.span!.from && d <= range.span!.to; })
    : tickets;

  const submit = () =>
    start(async () => {
      const r = await createTicket(subject, body);
      if (r.ok && r.id) { setOpen(false); setSubject(""); setBody(""); toast.success("Tiket dibuat."); router.push(`/bantuan/${r.id}`); }
      else toast.error(r.error ?? "Gagal membuat tiket.");
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {tickets.length > 0 && (
          <DateRangePicker align="start" today={today} allowAllTime value={range} onApply={setRange} note="menurut tanggal tiket dibuat" />
        )}
        {tickets.length > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums">{shown.length} tiket</span>
        )}
        {canWrite && (
        <div className="ml-auto">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger render={<Button className="gap-1.5"><Plus className="size-4" /> Tiket baru</Button>} />
            <DialogContent className="sm:max-w-lg">
              <DialogHeader><DialogTitle>Buat tiket bantuan</DialogTitle></DialogHeader>
              <div className="flex flex-col gap-4 py-2">
                <div className="flex flex-col gap-2"><Label htmlFor="t-subject">Subjek</Label><Input id="t-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ringkas masalah Anda" /></div>
                <div className="flex flex-col gap-2"><Label htmlFor="t-body">Pesan</Label><Textarea id="t-body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Jelaskan detailnya…" /></div>
              </div>
              <DialogFooter>
                <DialogClose render={<Button variant="outline">Batal</Button>} />
                <Button disabled={pending || !subject.trim() || !body.trim()} onClick={submit}>{pending ? "Mengirim…" : "Kirim"}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
        )}
      </div>

      <Card>
        <CardContent className="p-0">
          {tickets.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-muted-foreground">
              <LifeBuoy className="size-8" />
              <p className="text-sm">Belum ada tiket. Buat tiket bila butuh bantuan.</p>
            </div>
          ) : shown.length === 0 ? (
            <EmptyState
              kind="filter"
              title="Tidak ada tiket pada rentang ini"
              desc="Pilih rentang lain atau tampilkan semua waktu."
              action={{ label: "Semua waktu", onClick: () => setRange({ preset: "all", span: null }) }}
            />
          ) : (
            shown.map((t, i) => (
              <Link key={t.id} href={`/bantuan/${t.id}`} className={`flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40 ${i > 0 ? "border-t" : ""}`}>
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-2 break-words text-sm font-medium" title={t.subject}>{t.subject}</div>
                  <div className="text-xs text-muted-foreground tabular-nums">Dibuat {formatSpan(wibDay(t.createdAt), wibDay(t.createdAt))} · diperbarui {timeAgo(t.minutesAgo)}</div>
                </div>
                <TicketStatus status={t.status} />
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
