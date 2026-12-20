"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Textarea } from "@tokophi/ui/textarea";
import { ChevronLeft, Send, CheckCheck, CircleDot, MessageSquareReply, CircleCheck } from "lucide-react";
import { replyTicket, closeTicket, markTicketSeen } from "@/lib/actions/support";
import type { TicketDetail } from "@/lib/data/support";
import { useCan } from "@/components/admin/permissions";
import { categoryLabel, MESSAGE_MAX } from "@tokophi/lib/support";
import { TicketStatus } from "../ticket-status";
import { cn } from "@tokophi/ui/lib/utils";

// `timeZone` is load-bearing: this is a "use client" component, so the string is formatted on the
// server (containers set no TZ → UTC) AND again in the browser (Asia/Jakarta) — a 7-hour disagreement
// is React error #418, the same bug that hit /produk. Pin the zone; do not drop it.
const time = (d: Date) => new Date(d).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

export function ThreadClient({ ticket }: { ticket: TicketDetail }) {
  const router = useRouter();
  const canWrite = useCan("support:write");
  const [pending, start] = useActionTransition();
  const [body, setBody] = React.useState("");
  const closed = ticket.status === "closed";
  const lastId = ticket.messages[ticket.messages.length - 1]?.id;

  // Opening the thread reads it (clears the unread dot + the bell). After render, never during it.
  React.useEffect(() => {
    void markTicketSeen(ticket.id);
  }, [ticket.id, lastId]);

  const send = () =>
    start(async () => {
      const r = await replyTicket(ticket.id, body);
      if (r.ok) { setBody(""); if (closed) toast.success("Tiket dibuka lagi."); router.refresh(); } else toast.error(r.error ?? "Gagal mengirim.");
    });
  const close = () =>
    start(async () => {
      const r = await closeTicket(ticket.id);
      if (r.ok) { toast.success("Tiket ditutup."); router.refresh(); }
      else toast.error(r.error ?? "Gagal menutup tiket.");
    });

  // Dibuat → Dibalas → Selesai. A step that has not happened is drawn hollow and says so.
  const steps = [
    { label: "Dibuat", at: ticket.createdAt, icon: CircleDot },
    { label: "Dibalas TokoΦ", at: ticket.firstReplyAt, icon: MessageSquareReply },
    { label: "Selesai", at: closed ? ticket.closedAt : null, icon: CircleCheck },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link href="/bantuan" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" /> Bantuan</Link>
        {!closed && canWrite && <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" disabled={pending} onClick={close}><CheckCheck className="size-4" /> Tandai selesai</Button>}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-bold tracking-tight break-words">{ticket.subject}</h1>
          <TicketStatus status={ticket.status} />
        </div>
        <p className="text-sm text-muted-foreground">{categoryLabel(ticket.category)}</p>
        <ol aria-label="Status tiket" className="flex flex-wrap gap-x-5 gap-y-1.5 pt-1 text-xs">
          {steps.map((s) => (
            <li key={s.label} className={cn("inline-flex items-center gap-1.5", s.at ? "text-foreground" : "text-muted-foreground")}>
              <s.icon aria-hidden className={cn("size-3.5", s.at ? "text-primary" : "opacity-50")} />
              <span className="font-medium">{s.label}</span>
              <span className="tabular-nums text-muted-foreground">{s.at ? time(s.at) : "belum"}</span>
            </li>
          ))}
        </ol>
      </div>

      <Card>
        <CardContent className="space-y-3 py-4">
          {ticket.messages.map((m) => {
            const mine = m.sender === "merchant";
            return (
              <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[85%] rounded-lg px-3.5 py-2 text-sm", mine ? "bg-primary text-primary-foreground" : "bg-muted")}>
                  <div className={cn("mb-0.5 text-xs", mine ? "text-primary-foreground/70" : "text-muted-foreground")}>{mine ? "Anda" : "TokoΦ Support"} · {time(m.createdAt)}</div>
                  <div className="whitespace-pre-wrap break-words">{m.body}</div>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {!canWrite ? (
        <p className="text-center text-sm text-muted-foreground">Peran Anda tidak dapat membalas tiket.</p>
      ) : (
        <div className="space-y-1.5">
          {closed && <p className="text-sm text-muted-foreground">Tiket ini sudah selesai. Membalas akan membukanya lagi.</p>}
          <div className="flex items-end gap-2">
            <Textarea rows={2} value={body} maxLength={MESSAGE_MAX} onChange={(e) => setBody(e.target.value)} placeholder="Tulis balasan…" aria-label="Balasan" className="min-h-11 flex-1" />
            <Button className="gap-1.5" disabled={pending || !body.trim()} onClick={send}><Send className="size-4" /> {closed ? "Kirim & buka lagi" : "Kirim"}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
