"use client";

import { useMemo } from "react";
import { Bell, Play, ShoppingBag, Volume2, BellIcon } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Label } from "@tokophi/ui/label";
import { Switch } from "@tokophi/ui/switch";
import { parseSound, type SoundPrefs } from "@/lib/notif-feed";
import { SOUND_KEY, armSound, playSound } from "@/lib/notif-sound";
import { useMounted, useStoredRaw } from "@/lib/use-stored";

/**
 * Pengaturan, Notifikasi: the two sounds and their volume.
 *
 * ⚠️ Per DEVICE, and the screen says so. The choice lives in this browser's localStorage, not on the
 * store: the phone in the packing room can ring while the laptop at the desk stays quiet.
 */
export function NotificationSettings() {
  const [raw, write] = useStoredRaw(SOUND_KEY);
  const prefs = useMemo(() => parseSound(raw), [raw]);
  const ready = useMounted();
  const update = (next: SoundPrefs) => write(JSON.stringify(next));
  const test = (kind: "order" | "other") => {
    armSound(); // the click is the user gesture browsers require before any sound
    playSound(kind, prefs, true);
  };

  const rows = [
    { key: "order" as const, icon: ShoppingBag, title: "Suara pesanan masuk", hint: "Dua nada naik, dua kali. Berbunyi saat pembeli membuat pesanan baru." },
    { key: "other" as const, icon: Bell, title: "Suara notifikasi lain", hint: "Satu nada pendek. Berbunyi saat ada tugas baru: transfer menunggu, stok menipis, tiket dibalas." },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle><BellIcon aria-hidden />Notifikasi</CardTitle>
        <CardDescription>
          Lonceng di kanan atas menampilkan pesanan masuk dan hal yang perlu ditindak, diperbarui kira-kira tiap 45 detik selama tab ini terbuka.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/50 px-3 py-3">
              <r.icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1 basis-48">
                <Label htmlFor={`sound-${r.key}`} className="text-sm font-medium">{r.title}</Label>
                <p className="text-sm text-muted-foreground">{r.hint}</p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => test(r.key)}>
                <Play aria-hidden className="size-4" /> Coba
              </Button>
              <Switch id={`sound-${r.key}`} checked={prefs[r.key]} disabled={!ready} onCheckedChange={(v) => update({ ...prefs, [r.key]: v })} />
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-2">
          <Label htmlFor="sound-volume" className="flex items-center gap-2 text-sm font-medium">
            <Volume2 aria-hidden className="size-4 text-muted-foreground" /> Volume
            <span className="font-normal text-muted-foreground tabular-nums">{Math.round(prefs.volume * 100)}%</span>
          </Label>
          <input
            id="sound-volume"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(prefs.volume * 100)}
            disabled={!ready}
            onChange={(e) => update({ ...prefs, volume: Number(e.target.value) / 100 })}
            className="h-9 w-full max-w-sm accent-primary"
          />
        </div>

        <p className="text-sm text-muted-foreground">
          Pengaturan ini tersimpan di perangkat ini saja. Browser baru bisa berbunyi setelah Anda mengeklik sesuatu di halaman, dan tab yang ditutup tidak berbunyi. Notifikasi untuk Anda lewat email atau WhatsApp belum tersedia.
        </p>
      </CardContent>
    </Card>
  );
}
