"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from "@tokophi/ui/dialog";
import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import { cn } from "@tokophi/ui/lib/utils";
import { Plus, LifeBuoy, ChevronRight, BookOpen, List, Truck, type LucideIcon } from "lucide-react";
import { createTicket } from "@/lib/actions/support";
import type { TicketRow } from "@/lib/data/support";
import { useCan } from "@/components/admin/permissions";
import { timeAgo } from "@tokophi/lib/format";
import { formatSpan, wibDay } from "@tokophi/lib/date-range";
import { MESSAGE_MAX, SUBJECT_MAX, TICKET_CATEGORIES, categoryLabel, type TicketCategory } from "@tokophi/lib/support";
import { TicketStatus, TICKET_UI } from "./ticket-status";
import { PANDUAN_URL } from "@/components/admin/panduan-card";

type Tab = "semua" | "open" | "answered" | "closed";
// Each tab carries its state's glyph (the same one its row cell shows); "Semua" is the List glyph,
// as on Pesanan, Diskon and Pembelian.
const TABS: { key: Tab; label: string; icon: LucideIcon }[] = [
  { key: "semua", label: "Semua", icon: List },
  { key: "open", label: TICKET_UI.open.label, icon: TICKET_UI.open.icon },
  { key: "answered", label: TICKET_UI.answered.label, icon: TICKET_UI.answered.icon },
  { key: "closed", label: TICKET_UI.closed.label, icon: TICKET_UI.closed.icon },
];

export function BantuanClient({ tickets, today }: { tickets: TicketRow[]; today: string }) {
  const canWrite = useCan("support:write");
  const [tab, setTab] = React.useState<Tab>("semua");
  // Every ticket of the store is already loaded (a store has few), so status + period filter here.
  // A ticket belongs to the WIB day it was OPENED; the row says both dates so that is visible.
  const [range, setRange] = React.useState<PickedRange>({ preset: "all", span: null });
  const inRange = range.span
    ? tickets.filter((t) => { const d = wibDay(t.createdAt); return d >= range.span!.from && d <= range.span!.to; })
    : tickets;
  const count = (k: Tab) => (k === "semua" ? inRange.length : inRange.filter((t) => t.status === k).length);
  const shown = tab === "semua" ? inRange : inRange.filter((t) => t.status === tab);
  const filtered = tab !== "semua" || !!range.span;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {tickets.length > 0 && (
          <DateRangePicker align="start" today={today} allowAllTime value={range} onApply={setRange} />
        )}
        <div className="ml-auto flex items-center gap-2">
          {/* Read first, ask second: most "how do I…" questions are already answered there. */}
          <Button variant="ghost" nativeButton={false} className="gap-1.5" render={<a href={PANDUAN_URL} target="_blank" rel="noreferrer" />}>
            <BookOpen aria-hidden className="size-4" /> Panduan
          </Button>
          {canWrite && <NewTicket />}
        </div>
      </div>

      <Card className="gap-0 py-0">
        {tickets.length > 0 && (
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="p-2">
            <TabStrip className="mx-0 px-0">
              <TabsList className="w-max">
                {TABS.map((t) => (
                  <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5 max-md:min-h-11">
                    <t.icon aria-hidden />
                    {t.label}
                    <span className="rounded-full bg-muted-foreground/15 px-1.5 py-px text-xs font-medium tabular-nums text-muted-foreground">{count(t.key)}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </TabStrip>
          </Tabs>
        )}
        {tickets.length === 0 ? (
          <EmptyState icon={LifeBuoy} title="Belum ada tiket" desc="Ada kendala? Buat tiket, tim TokoΦ Support membalas di sini." />
        ) : shown.length === 0 ? (
          <EmptyState
            kind="filter"
            title="Tidak ada tiket di filter ini"
            desc="Pilih tab atau rentang lain."
            action={filtered ? { label: "Tampilkan semua", onClick: () => { setTab("semua"); setRange({ preset: "all", span: null }); } } : undefined}
          />
        ) : (
          <div className="space-y-0.5 p-2 pt-0">
            {shown.map((t) => (
              <Link
                key={t.id}
                href={`/bantuan/${t.id}`}
                className="flex min-h-14 items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span aria-hidden className={cn("size-2 shrink-0 rounded-full", t.unread ? "bg-primary" : "bg-transparent")} />
                <div className="min-w-0 flex-1">
                  <div className={cn("line-clamp-2 break-words text-sm", t.unread ? "font-semibold" : "font-medium")} title={t.subject}>
                    {t.subject}
                    {t.unread && <span className="sr-only"> (balasan baru)</span>}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {categoryLabel(t.category)} · dibuat {formatSpan(wibDay(t.createdAt), wibDay(t.createdAt))} · diperbarui {timeAgo(t.minutesAgo)}
                  </div>
                </div>
                <TicketStatus status={t.status} />
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function NewTicket() {
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [open, setOpen] = React.useState(false);
  const canOrders = useCan("orders:read");
  const [category, setCategory] = React.useState<TicketCategory | null>(null);
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");

  const submit = () =>
    start(async () => {
      if (!category) return void toast.error("Pilih kategori masalahnya.");
      const r = await createTicket(subject, body, category);
      if (r.ok && r.id) {
        setOpen(false); setSubject(""); setBody(""); setCategory(null);
        toast.success("Tiket dibuat.");
        router.push(`/bantuan/${r.id}`);
      } else toast.error(r.error ?? "Gagal membuat tiket.");
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button className="gap-1.5"><Plus className="size-4" /> Tiket baru</Button>} />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Buat tiket bantuan</DialogTitle>
          <DialogDescription>Tim TokoΦ Support membalas di halaman ini dan lewat notifikasi.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 py-2">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Kategori</legend>
            <div role="radiogroup" aria-label="Kategori" className="flex flex-wrap gap-1.5">
              {TICKET_CATEGORIES.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={category === c.key}
                  onClick={() => setCategory(c.key)}
                  className={cn(
                    "h-9 rounded-full border px-3 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    category === c.key ? "border-primary/40 bg-primary/10 font-medium text-primary" : "border-border hover:bg-muted",
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
            {category === "pengiriman" && canOrders && (
              <Link href="/pesanan/tiket" className="mt-2 flex min-h-11 items-center gap-2 rounded-lg bg-info/10 px-3 py-2 text-sm text-info focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                <Truck aria-hidden className="size-4 shrink-0" />
                <span className="flex-1">Paket macet, rusak, atau hilang? Kirim lewat <span className="font-medium">Tiket Kurir</span>.</span>
                <ChevronRight aria-hidden className="size-4 shrink-0" />
              </Link>
            )}
          </fieldset>
          <div className="flex flex-col gap-2">
            <Label htmlFor="t-subject">Subjek</Label>
            <Input id="t-subject" value={subject} maxLength={SUBJECT_MAX} onChange={(e) => setSubject(e.target.value)} placeholder="Ringkas masalah Anda" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="t-body">Pesan</Label>
            <Textarea id="t-body" rows={5} value={body} maxLength={MESSAGE_MAX} onChange={(e) => setBody(e.target.value)} placeholder="Jelaskan detailnya: nomor pesanan, langkah yang dicoba, pesan error…" />
          </div>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Batal</Button>} />
          <Button disabled={pending || !category || !subject.trim() || !body.trim()} onClick={submit}>{pending ? "Mengirim…" : "Kirim"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
