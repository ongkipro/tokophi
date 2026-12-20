"use client";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, Send, CheckCheck, RotateCcw, Store, Lock, ChevronDown, Check, ArrowUpRight, StickyNote } from "lucide-react";
import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Textarea } from "@tokophi/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@tokophi/ui/dropdown-menu";
import { cn } from "@tokophi/ui/lib/utils";
import { dateTimeShort } from "@tokophi/lib/format";
import { MESSAGE_MAX, TICKET_CATEGORIES, TICKET_PRIORITIES, categoryLabel, priorityLabel } from "@tokophi/lib/support";
import { assignTicket, markTicketSeenAdmin, replyTicketAdmin, setTicketStatus, setTicketTriage } from "@/lib/actions";
import { refused } from "@/lib/refused";
import type { PTicketDetail } from "@/lib/data";
import { TicketStatusBadge, TicketPriorityBadge } from "@/components/bits";

const time = (d: Date) => dateTimeShort(new Date(d).getTime());

function Picker({ label, value, options, onPick, disabled }: { label: string; value: string; options: { key: string; label: string }[]; onPick: (k: string) => void; disabled?: boolean }) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={disabled}
          render={
            <Button variant="outline" size="sm" className="w-full justify-between">
              <span className="truncate">{options.find((o) => o.key === value)?.label ?? "—"}</span>
              <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
            </Button>
          }
        />
        <DropdownMenuContent align="start" className="w-56">
          {options.map((o) => (
            <DropdownMenuItem key={o.key} onClick={() => o.key !== value && onPick(o.key)} className="justify-between">
              {o.label}
              {o.key === value && <Check aria-hidden className="size-4 text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function ThreadClient({ ticket, admins, viewerId, canAssignOthers }: {
  ticket: PTicketDetail;
  admins: { id: string; name: string }[];
  viewerId: string;
  canAssignOthers: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const closed = ticket.status === "closed";
  const lastId = ticket.messages[ticket.messages.length - 1]?.id;

  // Opening the thread reads it for the platform side. After render, never during it.
  useEffect(() => { void markTicketSeenAdmin(ticket.id); }, [ticket.id, lastId]);

  const run = (p: Promise<{ ok: boolean; error?: string }>, ok: string) => start(async () => {
    const no = refused(await p);
    if (no) return void toast.error(no);
    toast.success(ok);
    router.refresh();
  });
  const send = () => start(async () => {
    const r = await replyTicketAdmin(ticket.id, body, { internal });
    if (!r.ok) return void toast.error(r.error ?? "Gagal.");
    setBody("");
    toast.success(internal ? "Catatan internal disimpan." : "Balasan terkirim.");
    router.refresh();
  });

  // Assignee choices: support may take or release a ticket for themself only.
  const holder = ticket.assigneeId;
  const assigneeOptions = [
    { key: "", label: "Belum ditugaskan" },
    ...admins.filter((a) => canAssignOthers || a.id === viewerId).map((a) => ({ key: a.id, label: a.id === viewerId ? `${a.name} (saya)` : a.name })),
  ];
  const assignLocked = !canAssignOthers && holder !== null && holder !== viewerId;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link href="/tiket" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" /> Tiket</Link>
        {closed
          ? <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" disabled={pending} onClick={() => run(setTicketStatus(ticket.id, "open"), "Tiket dibuka lagi.")}><RotateCcw className="size-4" /> Buka lagi</Button>
          : <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" disabled={pending} onClick={() => run(setTicketStatus(ticket.id, "closed"), "Tiket ditutup.")}><CheckCheck className="size-4" /> Tutup tiket</Button>}
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-bold tracking-tight break-words">{ticket.subject}</h1>
          <TicketStatusBadge status={ticket.status} />
          <TicketPriorityBadge priority={ticket.priority} />
        </div>
        <p className="text-sm text-muted-foreground">
          {categoryLabel(ticket.category)} · dibuka {time(ticket.createdAt)}{ticket.closedAt && closed ? ` · selesai ${time(ticket.closedAt)}` : ""}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardContent className="space-y-3 py-4">
              {ticket.messages.map((m) => {
                const platform = m.sender === "platform";
                if (m.internal) {
                  return (
                    <div key={m.id} className="rounded-lg border border-dashed border-warning/50 bg-warning/5 px-3.5 py-2 text-sm">
                      <div className="mb-0.5 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <Lock aria-hidden className="size-3" /> Catatan internal — tidak terlihat Seller · {m.authorName ?? "Operator"} · {time(m.createdAt)}
                      </div>
                      <div className="whitespace-pre-wrap break-words">{m.body}</div>
                    </div>
                  );
                }
                return (
                  <div key={m.id} className={cn("flex", platform ? "justify-end" : "justify-start")}>
                    <div className={cn("max-w-[85%] rounded-lg px-3.5 py-2 text-sm", platform ? "bg-primary text-primary-foreground" : "bg-muted")}>
                      <div className={cn("mb-0.5 text-xs", platform ? "text-primary-foreground/70" : "text-muted-foreground")}>
                        {platform ? (m.authorName ? `${m.authorName} (TokoΦ)` : "TokoΦ") : ticket.storeName} · {time(m.createdAt)}
                      </div>
                      <div className="whitespace-pre-wrap break-words">{m.body}</div>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Composer. The mode switch is explicit and the box changes colour with it, so a note is
              never sent to a Seller by accident (and a reply never filed away as a note). */}
          <div className="space-y-2">
            <div role="radiogroup" aria-label="Jenis pesan" className="inline-flex rounded-lg bg-muted p-0.5 text-sm">
              {[{ v: false, label: "Balas ke Seller", icon: Send }, { v: true, label: "Catatan internal", icon: StickyNote }].map((o) => (
                <button
                  key={String(o.v)}
                  type="button"
                  role="radio"
                  aria-checked={internal === o.v}
                  onClick={() => setInternal(o.v)}
                  className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-3 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50", internal === o.v ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  <o.icon aria-hidden className="size-3.5" /> {o.label}
                </button>
              ))}
            </div>
            {closed && !internal && <p className="text-sm text-muted-foreground">Tiket selesai. Membalas akan menandainya Dibalas lagi.</p>}
            <div className="flex items-end gap-2">
              <Textarea
                rows={3}
                value={body}
                maxLength={MESSAGE_MAX}
                onChange={(e) => setBody(e.target.value)}
                aria-label={internal ? "Catatan internal" : "Balasan ke Seller"}
                placeholder={internal ? "Catatan untuk tim — Seller tidak melihat ini…" : `Balas ke ${ticket.storeName}…`}
                className={cn("min-h-11 flex-1", internal && "border-dashed border-warning/60 bg-warning/5")}
              />
              <Button className="gap-1.5" variant={internal ? "outline" : "default"} disabled={pending || !body.trim()} onClick={send}>
                {internal ? <StickyNote className="size-4" /> : <Send className="size-4" />} {internal ? "Simpan catatan" : "Kirim"}
              </Button>
            </div>
          </div>
        </div>

        {/* side panel — the store and the triage, beside the conversation it informs */}
        <aside className="space-y-4">
          <Card>
            <CardContent className="space-y-3 py-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-sm font-semibold"><Store aria-hidden className="size-4 text-muted-foreground" /> {ticket.storeName}</div>
                  <div className="truncate text-xs text-muted-foreground">{ticket.storeSlug}</div>
                </div>
                <Button variant="ghost" size="icon-sm" nativeButton={false} aria-label="Buka detail toko" render={<Link href={`/toko/${ticket.storeId}`} />}>
                  <ArrowUpRight aria-hidden />
                </Button>
              </div>
              {ticket.billing && (
                <div className="text-xs">
                  <span className="text-muted-foreground">Langganan: </span>
                  <span className="font-medium">{ticket.billing.label}</span>
                </div>
              )}
              {ticket.otherOpen.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">Tiket lain toko ini yang masih terbuka</div>
                  {ticket.otherOpen.map((o) => (
                    <Link key={o.id} href={`/tiket/${o.id}`} className="block truncate text-sm hover:underline">{o.subject}</Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-3 py-4">
              <Picker
                label="Prioritas"
                value={ticket.priority}
                options={[...TICKET_PRIORITIES].reverse().map((p) => ({ key: p.key, label: p.label }))}
                onPick={(k) => run(setTicketTriage(ticket.id, { priority: k }), `Prioritas: ${priorityLabel(k)}.`)}
                disabled={pending}
              />
              <Picker
                label="Kategori"
                value={ticket.category}
                options={TICKET_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))}
                onPick={(k) => run(setTicketTriage(ticket.id, { category: k }), `Kategori: ${categoryLabel(k)}.`)}
                disabled={pending}
              />
              <Picker
                label="Petugas"
                value={holder ?? ""}
                options={assignLocked ? [{ key: holder!, label: admins.find((a) => a.id === holder)?.name ?? "Petugas lain" }] : assigneeOptions}
                onPick={(k) => run(assignTicket(ticket.id, k || null), k ? "Tiket ditugaskan." : "Tiket dilepas.")}
                disabled={pending || assignLocked}
              />
              {assignLocked && <p className="text-xs text-muted-foreground">Dipegang petugas lain. Memindahkannya perlu peran admin.</p>}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
