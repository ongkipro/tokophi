"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Bell, BellRing, Banknote, CheckCheck, LifeBuoy, MessageSquareWarning, PackageOpen, Settings, ShoppingBag, Star, Truck, UserPlus, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import { timeAgo } from "@tokophi/lib/format";
import { Button } from "@tokophi/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@tokophi/ui/sheet";
import { STATUS_TONES, type StatusTone } from "@tokophi/ui/admin/status-tones";
import { cn } from "@tokophi/ui/lib/utils";
import { diffFeed, isOrderEvent, markRead, parseRead, parseSound, soundFor, unreadOf, type Notif, type NotifFeed, type NotifKind } from "@/lib/notif-feed";
import { SOUND_KEY, armSound, playSound } from "@/lib/notif-sound";
import { useMounted, useStoredRaw } from "@/lib/use-stored";

/**
 * The Seller's notification centre: the bell, and behind it a LIST.
 *
 * Two families, kept visibly apart:
 *  · "Pesanan masuk": one row per order a buyer placed (an event, with a time);
 *  · "Perlu ditindak": standing tasks with a count (transfer to confirm, parcels to ship, low stock…).
 *
 * The feed is re-read every POLL_MS while the tab is visible. A poll that finds a NEW order plays the
 * order sound and shows a toast; a task whose count ROSE plays the softer one. Both are per-device
 * switches (Pengaturan, Notifikasi). The first load announces nothing.
 *
 * Read state is per device (localStorage). The badge counts unread rows, so opening the list and
 * pressing "Tandai semua dibaca" clears it until something new arrives.
 */
const POLL_MS = 45_000;
const HIT = "relative after:absolute after:-inset-1";

const KIND: Record<NotifKind, { icon: LucideIcon; tone: StatusTone }> = {
  order: { icon: ShoppingBag, tone: "good" },
  payment: { icon: Banknote, tone: "warn" },
  shipping: { icon: Truck, tone: "progress" },
  stock: { icon: PackageOpen, tone: "bad" },
  affiliate: { icon: UserPlus, tone: "info" },
  review: { icon: Star, tone: "info" },
  ticket: { icon: LifeBuoy, tone: "info" },
  courier: { icon: MessageSquareWarning, tone: "warn" },
};

type Filter = "semua" | "pesanan" | "tugas";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "semua", label: "Semua" },
  { key: "pesanan", label: "Pesanan masuk" },
  { key: "tugas", label: "Perlu ditindak" },
];

export function NotificationCenter({ initial, storeId }: { initial: NotifFeed; storeId: string }) {
  const readKey = `tokophi.notif.read.${storeId}`;
  const [feed, setFeed] = useState<NotifFeed>(initial);
  const [readRaw, writeRead] = useStoredRaw(readKey);
  const [soundRaw, writeSound] = useStoredRaw(SOUND_KEY);
  const read = useMemo(() => parseRead(readRaw), [readRaw]);
  const sound = useMemo(() => parseSound(soundRaw), [soundRaw]);
  const muted = !sound.order && !sound.other;
  const mounted = useMounted();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("semua");
  // Minutes-ago needs "now". It is set when the list opens and on every poll, never during render,
  // so the server and the first client render agree.
  const [now, setNow] = useState<number | null>(null);
  const prev = useRef<NotifFeed | null>(initial);

  useEffect(() => {
    // Browsers allow sound only after a user gesture: arm on the first one.
    const arm = () => armSound();
    window.addEventListener("pointerdown", arm, { once: true });
    window.addEventListener("keydown", arm, { once: true });
    return () => {
      window.removeEventListener("pointerdown", arm);
      window.removeEventListener("keydown", arm);
    };
  }, []);

  // First time on this device: the orders already in the feed are history, not news. Without this a
  // seller's first visit would show a badge of fifteen "new" orders they shipped yesterday. Standing
  // tasks stay unread: they are still waiting whoever looks.
  useEffect(() => {
    if (mounted && readRaw === null) writeRead(JSON.stringify(markRead([], initial.items.filter(isOrderEvent).map((n) => n.id))));
    // Runs once per device and store; `initial` is the server's first feed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, readRaw]);

  const poll = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const res = await fetch("/api/admin/notifications", { cache: "no-store" });
      if (!res.ok) return; // 401 after sign-out, or a deploy in progress: keep what is on screen
      const next = (await res.json()) as NotifFeed;
      const d = diffFeed(prev.current, next);
      prev.current = next;
      setFeed(next);
      setNow(Date.now());
      // An order outranks a task; with the order sound switched off, a task that rose still gets its own.
      const kind = soundFor(d);
      if (kind === "order" && !playSound("order") && d.raised.length) playSound("other");
      else if (kind === "other") playSound("other");
      if (d.newOrders.length === 1) toast.success(d.newOrders[0].title, { description: d.newOrders[0].sub });
      else if (d.newOrders.length > 1) toast.success(`${d.newOrders.length} pesanan baru masuk`);
    } catch {
      // Offline or the request was cut: the next tick tries again.
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(poll, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void poll(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll]);

  const unread = useMemo(() => unreadOf(feed.items, read), [feed.items, read]);
  const unreadIds = useMemo(() => new Set(unread.map((n) => n.id)), [unread]);
  const shown = feed.items.filter((n) => filter === "semua" || (filter === "pesanan" ? n.kind === "order" : n.kind !== "order"));

  // Tasks first: they are what the seller can clear. Orders follow, newest on top.
  const sections = [
    { key: "tugas", label: "Perlu ditindak", items: shown.filter((n) => !isOrderEvent(n)) },
    { key: "pesanan", label: "Pesanan masuk", items: shown.filter(isOrderEvent) },
  ].filter((x) => x.items.length > 0);

  const persist = (next: string[]) => writeRead(JSON.stringify(next));
  const toggleMute = () => {
    const next = muted ? { ...sound, order: true, other: true } : { ...sound, order: false, other: false };
    writeSound(JSON.stringify(next));
    if (muted) { armSound(); playSound("other", next, true); }
  };

  const count = mounted ? unread.length : 0;
  const label = count > 0 ? `Notifikasi, ${count} belum dibaca` : "Notifikasi";

  return (
    <Sheet open={open} onOpenChange={(o) => { setOpen(o); if (o) setNow(Date.now()); }}>
      <SheetTrigger
        render={
          <Button variant="ghost" size="icon" className={HIT} aria-label={label}>
            {count > 0 ? <BellRing className="size-4" /> : <Bell className="size-4" />}
            {count > 0 && (
              <span aria-hidden="true" className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs leading-none font-semibold text-primary-foreground tabular-nums">
                {count > 9 ? "9+" : count}
              </span>
            )}
          </Button>
        }
      />
      <SheetContent side="right" data-slot="notification-center" className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="gap-1 px-5 pt-5 pb-3">
          <SheetTitle className="pr-8 text-lg">Notifikasi</SheetTitle>
          <SheetDescription>
            {feed.items.length === 0 ? "Belum ada apa-apa." : count > 0 ? `${count} belum dibaca dari ${feed.items.length}.` : "Semua sudah dibaca."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
          <div role="group" aria-label="Saring notifikasi" className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-0.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "h-8 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  filter === f.key ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {shown.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
              <Bell aria-hidden className="size-6 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {filter === "pesanan" ? "Belum ada pesanan masuk dalam 48 jam terakhir." : filter === "tugas" ? "Tidak ada yang perlu ditindak." : "Tidak ada notifikasi."}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {sections.map((sec) => (
                <section key={sec.key} aria-label={sec.label}>
                  {sections.length > 1 && <h3 className="px-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{sec.label}</h3>}
                  <ul className="flex flex-col gap-1">
                    {sec.items.map((n) => (
                      <li key={n.id}>
                        <Row n={n} unread={unreadIds.has(n.id)} now={now} onOpen={() => { persist(markRead(read, [n.id])); setOpen(false); }} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-muted/60 px-5 py-3">
          <Button variant="outline" size="sm" disabled={count === 0} onClick={() => persist(markRead(read, feed.items.map((n) => n.id)))}>
            <CheckCheck aria-hidden className="size-4" /> Tandai dibaca
          </Button>
          <Button variant="ghost" size="sm" aria-pressed={muted} onClick={toggleMute}>
            {muted ? <VolumeX aria-hidden className="size-4" /> : <Volume2 aria-hidden className="size-4" />}
            {muted ? "Suara mati" : "Suara nyala"}
          </Button>
          <Button variant="ghost" size="sm" className="ml-auto" nativeButton={false} render={<Link href="/pengaturan?section=notifikasi" onClick={() => setOpen(false)} />}>
            <Settings aria-hidden className="size-4" /> Atur
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Row({ n, unread, now, onOpen }: { n: Notif; unread: boolean; now: number | null; onOpen: () => void }) {
  const k = KIND[n.kind];
  const Icon = k.icon;
  const tone = STATUS_TONES[k.tone];
  const when = n.at && now !== null ? timeAgo(Math.max(0, (now - new Date(n.at).getTime()) / 60_000)) : null;
  return (
    <Link
      href={n.href}
      onClick={onOpen}
      data-kind={n.kind}
      data-unread={unread ? "true" : "false"}
      className={cn(
        "flex min-h-14 items-start gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        unread && "bg-muted/60",
      )}
    >
      {/* A bare icon in its kind's tone, not a tinted tile (design/admin-contract.json). */}
      <Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", tone.text)} />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm", unread ? "font-semibold" : "font-medium")}>{n.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{n.sub}</span>
        {when && <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">{when}</span>}
      </span>
      {unread && (
        <span className="mt-1.5 flex shrink-0 items-center">
          <span aria-hidden className="size-2 rounded-full bg-primary" />
          <span className="sr-only">Belum dibaca</span>
        </span>
      )}
    </Link>
  );
}
