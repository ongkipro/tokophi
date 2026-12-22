"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Camera, ChevronRight, Lock, MessageSquareWarning, PackageX, Play, Plus, RotateCw, Send, ShieldCheck, Truck, Undo2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@tokophi/ui/dialog";
import { ItemPanel } from "@tokophi/ui/admin/item-panel";
import { Label } from "@tokophi/ui/label";
import { Skeleton } from "@tokophi/ui/skeleton";
import { Textarea } from "@tokophi/ui/textarea";
import { cn } from "@tokophi/ui/lib/utils";
import { IDR } from "@tokophi/lib/format";
import { CLAIM_LABEL, COURIER_TICKET_CATEGORIES, courierTicketTitle, TICKET_MESSAGE, TICKET_TYPE_LABEL, type CourierTicketDetail, type CourierTicketType } from "@tokophi/lib/courier-ticket";
import type { CourierCare } from "@/lib/courier-care";
import { createCourierTicket, loadCourierCare, loadCourierTicket, replyCourierTicket } from "@/lib/actions/courier-ticket";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { useCan } from "@/components/admin/permissions";
import { CourierPhotos } from "./courier-photos";
import { CourierTicketStatusCell } from "./courier-ticket-status";

const TIME = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
/** ISO from most couriers; JNE's history sends its own WIB text, which is shown as it came. */
const when = (at: string | null) => (at ? (Number.isNaN(Date.parse(at)) || !at.includes("T") ? at : TIME.format(new Date(at))) : "");
const FROM = { SELLER: "Anda", MENGANTAR: "Mengantar", EXPEDITION: "Kurir", SYSTEM: "Sistem" } as const;
const TYPE_ICON: Record<CourierTicketType, LucideIcon> = { order: Truck, damaged: PackageX, rts: Undo2 };
const CHIP = "min-h-9 rounded-full border px-3 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11";

/** Order page: the courier's delivery photos and this parcel's courier tickets, read live from the store's Mengantar account. */
export function CourierCareCard({ orderNumber, delivered }: { orderNumber: string; delivered: boolean }) {
  const canWrite = useCan("orders:write");
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("tiket");
  const [care, setCare] = React.useState<CourierCare | null>(null);
  // `?buat=1` comes from Tiket Kurir → Buat tiket: the form opens as soon as the free types are known.
  const [creating, setCreating] = React.useState(params.get("buat") === "1");

  const load = React.useCallback(
    () =>
      loadCourierCare(orderNumber)
        .then(setCare)
        .catch(() => setCare({ proofs: [], tickets: null, canOpen: [], error: "Data kurir belum bisa dimuat. Coba lagi sebentar." })),
    [orderNumber],
  );
  React.useEffect(() => { void load(); }, [load]);
  const show = (id: string | null) => router.replace(id ? `?tiket=${encodeURIComponent(id)}` : `/pesanan/${encodeURIComponent(orderNumber)}`, { scroll: false });

  const closeForm = () => { setCreating(false); if (params.has("buat")) show(null); };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle><ShieldCheck aria-hidden />Bukti & tiket kurir</CardTitle>
        {canWrite && !!care?.canOpen.length && (
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setCreating(true)}><Plus className="size-4" /> Buat tiket</Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!care ? (
          <div aria-busy="true" aria-label="Memuat data kurir" className="flex gap-2"><Skeleton className="size-20" /><Skeleton className="size-20" /></div>
        ) : (
          <>
            {care.proofs.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {care.proofs.map((p, i) => (
                  <li key={i} className="w-20">
                    <a href={p.photo ?? p.video!} target="_blank" rel="noopener noreferrer" aria-label={`Buka ${p.photo ? "foto" : "video"} bukti ${i + 1}`} className="block overflow-hidden rounded-lg border focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                      {p.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a provider link, not one of our assets
                        <img src={p.photo} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-20 object-cover" />
                      ) : (
                        <span className="grid size-20 place-items-center bg-muted"><Play aria-hidden className="size-6 text-muted-foreground" /></span>
                      )}
                    </a>
                    <span className="mt-1 block text-xs text-muted-foreground tabular-nums">{when(p.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              delivered && !care.error && <p className="flex items-center gap-2 text-muted-foreground"><Camera aria-hidden className="size-4 shrink-0" /> Kurir belum mengirim foto bukti.</p>
            )}

            {care.tickets?.map((t) => {
              const Icon = TYPE_ICON[t.type];
              return (
                <button key={t.id} type="button" onClick={() => show(t.id)} className="flex min-h-14 w-full items-center gap-2.5 rounded-lg bg-muted/50 px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                  <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words">{courierTicketTitle(t)}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">{t.claim ? CLAIM_LABEL[t.claim] : when(t.updatedAt)}</span>
                  </span>
                  <CourierTicketStatusCell status={t.status} />
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
            {care.tickets?.length === 0 && <p className="flex items-center gap-2 text-muted-foreground"><MessageSquareWarning aria-hidden className="size-4 shrink-0" /> Belum ada tiket ke kurir.</p>}

            {care.error && (
              <div className="flex items-center justify-between gap-2">
                <p className="text-muted-foreground">{care.error}</p>
                <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => { setCare(null); void load(); }}><RotateCw className="size-4" /> Coba lagi</Button>
              </div>
            )}
          </>
        )}
      </CardContent>
      {creating && canWrite && !!care?.canOpen.length && <NewTicket orderNumber={orderNumber} types={care.canOpen} onClose={closeForm} onDone={() => { closeForm(); void load(); }} />}
      {openId && <Thread key={openId} orderNumber={orderNumber} ticketId={openId} canWrite={canWrite} onClose={() => show(null)} onChanged={() => void load()} />}
    </Card>
  );
}

function Choice<T extends string | boolean>({ legend, options, value, onPick }: { legend: string; options: { key: T; label: string }[]; value: T | null; onPick: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div role="radiogroup" aria-label={legend} className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={String(o.key)} type="button" role="radio" aria-checked={value === o.key} onClick={() => onPick(o.key)} className={cn(CHIP, value === o.key ? "border-primary/40 bg-primary/10 font-medium text-primary" : "border-border hover:bg-muted")}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function NewTicket({ orderNumber, types, onClose, onDone }: { orderNumber: string; types: CourierTicketType[]; onClose: () => void; onDone: () => void }) {
  const [pending, start] = useActionTransition();
  const [type, setType] = React.useState<CourierTicketType>(types[0]);
  const [category, setCategory] = React.useState<string | null>(null);
  const [received, setReceived] = React.useState<boolean | null>(null);
  const [message, setMessage] = React.useState("");
  const [photos, setPhotos] = React.useState<string[]>([]);
  const [uploading, setUploading] = React.useState(false);
  const short = TICKET_MESSAGE.createMin - message.trim().length;
  const ready = short <= 0 && (type !== "order" || !!category) && (type !== "damaged" || received !== null);

  const submit = () =>
    start(async () => {
      const r = await createCourierTicket(orderNumber, { type, category: category ?? undefined, packageReceived: received ?? undefined, message, attachments: photos });
      if (!r.ok) {
        toast.error(r.error);
        if (r.code === "TICKET_ALREADY_EXISTS") onDone();
        return;
      }
      if (r.late) toast.warning("Tiket terkirim, tapi sudah lewat batas waktu klaim. Kurir bisa menolaknya.");
      else toast.success("Tiket terkirim ke Mengantar.");
      onDone();
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{types.length > 1 ? "Tiket ke kurir" : TICKET_TYPE_LABEL[type]}</DialogTitle>
          <DialogDescription>Dijawab tim Mengantar dan kurir. Balasannya muncul di pesanan ini.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {types.length > 1 && <Choice legend="Jenis" options={types.map((t) => ({ key: t, label: TICKET_TYPE_LABEL[t] }))} value={type} onPick={setType} />}
          {type === "order" && <Choice legend="Kendala" options={[...COURIER_TICKET_CATEGORIES]} value={category} onPick={setCategory} />}
          {type === "damaged" && <Choice legend="Paketnya sampai?" options={[{ key: true, label: "Sampai, barang rusak" }, { key: false, label: "Tidak sampai" }]} value={received} onPick={setReceived} />}
          <div className="space-y-2">
            <Label htmlFor="ct-message">Pesan</Label>
            <Textarea id="ct-message" rows={4} maxLength={TICKET_MESSAGE.max} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={type === "order" ? "Contoh: penerima minta dikirim ulang besok setelah jam 13.00." : "Jelaskan kondisi paket dan isinya."} aria-describedby="ct-hint" />
            <p id="ct-hint" className="text-xs text-muted-foreground tabular-nums">{short > 0 ? `Kurang ${short} karakter lagi` : `${message.trim().length} / ${TICKET_MESSAGE.max}`}</p>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Foto <span className="font-normal text-muted-foreground">(opsional)</span></p>
            <CourierPhotos orderNumber={orderNumber} urls={photos} onChange={setPhotos} busy={uploading} setBusy={setUploading} />
          </div>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Batal</Button>} />
          <Button disabled={pending || uploading || !ready} onClick={submit}>{pending ? "Mengirim…" : "Kirim tiket"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Thread({ orderNumber, ticketId, canWrite, onClose, onChanged }: { orderNumber: string; ticketId: string; canWrite: boolean; onClose: () => void; onChanged: () => void }) {
  const [pending, start] = useActionTransition();
  const [ticket, setTicket] = React.useState<CourierTicketDetail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState("");
  const [photos, setPhotos] = React.useState<string[]>([]);
  const [uploading, setUploading] = React.useState(false);

  const load = React.useCallback(
    () =>
      loadCourierTicket(orderNumber, ticketId)
        .then((r) => { if (r.ok) { setTicket(r.ticket); setError(null); } else setError(r.error); })
        .catch(() => setError("Percakapan belum bisa dimuat. Coba lagi sebentar.")),
    [orderNumber, ticketId],
  );
  React.useEffect(() => { void load(); }, [load]);

  const send = () =>
    start(async () => {
      if (!ticket) return;
      const r = await replyCourierTicket(orderNumber, { type: ticket.type, message, attachments: photos });
      // A lost answer may still have stored the reply: re-read the thread, keep the draft.
      if (!r.ok) { toast.error(r.error); if (r.code === "UNKNOWN") await load(); return; }
      setMessage(""); setPhotos([]);
      await load();
      onChanged();
    });

  return (
    <ItemPanel
      open
      onOpenChange={(o) => !o && onClose()}
      title={ticket ? courierTicketTitle(ticket) : "Tiket kurir"}
      description={<span className="tabular-nums">Tiket {ticketId}</span>}
      footer={
        !ticket || !canWrite ? undefined : ticket.locked ? (
          <p className="flex w-full items-center gap-2 text-sm text-muted-foreground"><Lock aria-hidden className="size-4 shrink-0" /> Klaim disetujui penuh, tiket terkunci.</p>
        ) : (
          <div className="w-full space-y-2">
            {ticket.claim === "Disapproved" && <p className="text-sm text-muted-foreground">Membalas akan mengajukan banding atas klaim ini.</p>}
            <Textarea rows={2} maxLength={TICKET_MESSAGE.max} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Tulis balasan…" aria-label="Balasan" className="bg-background" />
            <div className="flex items-end justify-between gap-2">
              <CourierPhotos orderNumber={orderNumber} urls={photos} onChange={setPhotos} busy={uploading} setBusy={setUploading} />
              <Button className="gap-1.5" disabled={pending || uploading || message.trim().length < TICKET_MESSAGE.replyMin} onClick={send}><Send className="size-4" /> {pending ? "Mengirim…" : "Kirim"}</Button>
            </div>
          </div>
        )
      }
    >
      {ticket ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <CourierTicketStatusCell status={ticket.status} />
            {ticket.claim && <span className="text-muted-foreground">{CLAIM_LABEL[ticket.claim]}{ticket.claimAmount ? ` · nilai ${IDR(ticket.claimAmount)}` : ""}</span>}
          </div>
          {ticket.pastDeadline && <p className="text-sm text-warning">Klaim ini lewat batas waktu kurir, jadi bisa ditolak.</p>}
          {ticket.messages.map((m, i) => {
            const mine = m.from === "SELLER";
            return (
              <div key={i} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[85%] rounded-lg px-3.5 py-2 text-sm", mine ? "bg-primary text-primary-foreground" : "bg-muted")}>
                  <div className={cn("mb-0.5 text-xs", mine ? "text-primary-foreground/70" : "text-muted-foreground")}>{FROM[m.from]} · {when(m.at)}</div>
                  <div className="break-words whitespace-pre-wrap">{m.text}</div>
                  {m.attachments.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-x-3">
                      {m.attachments.map((u, n) => (
                        <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 text-xs font-medium underline underline-offset-2"><Camera aria-hidden className="size-3.5" /> Lampiran {n + 1}</a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : error ? (
        <div className="space-y-3 text-sm text-muted-foreground"><p>{error}</p><Button size="sm" variant="outline" className="gap-1.5" onClick={() => void load()}><RotateCw className="size-4" /> Coba lagi</Button></div>
      ) : (
        <div aria-busy="true" aria-label="Memuat percakapan" className="space-y-3"><Skeleton className="h-16 w-4/5" /><Skeleton className="ml-auto h-16 w-4/5" /></div>
      )}
    </ItemPanel>
  );
}
