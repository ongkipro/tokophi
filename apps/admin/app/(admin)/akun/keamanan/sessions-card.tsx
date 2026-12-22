"use client";
import * as React from "react";
import { History, Laptop, LogOut, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@tokophi/ui/badge";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { endDevice, endOtherDevices } from "@/lib/actions/sessions";
import type { SessionRow } from "@/lib/data/sessions";

const SHOWN = 8;

/** Connected devices, each of which can be signed out, above the sign-in history. */
export function SessionsCard({ rows }: { rows: SessionRow[] }) {
  const [pending, start] = useActionTransition();
  const [ask, setAsk] = React.useState<SessionRow | "others" | null>(null);
  const [all, setAll] = React.useState(false);
  const devices = rows.filter((r) => r.active).sort((a, b) => Number(b.current) - Number(a.current));
  // Offered even when no other device is listed: one that signed in before the list existed is ended too.
  const tracked = devices.some((d) => d.current);

  const confirm = () => {
    if (!ask) return;
    start(async () => {
      const r = ask === "others" ? await endOtherDevices() : await endDevice(ask.id);
      if (r.ok) toast.success(ask === "others" ? "Semua perangkat lain sudah keluar." : "Perangkat sudah keluar.");
      else toast.error(r.error ?? "Gagal.");
      setAsk(null);
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2"><Laptop aria-hidden className="size-4" /> Perangkat Tersambung</CardTitle>
          {tracked && <Button variant="outline" size="sm" disabled={pending} onClick={() => setAsk("others")}>Keluarkan yang lain</Button>}
        </CardHeader>
        <CardContent>
          {!tracked && <p className="text-sm text-muted-foreground not-last:mb-3">Perangkat ini masuk sebelum pencatatan dimulai. Keluar lalu masuk lagi agar tercatat.</p>}
          {devices.length > 0 && (
            <ul className="space-y-3">
              {devices.map((d) => {
                const Icon = d.mobile ? Smartphone : Laptop;
                return (
                  <li key={d.id} className="flex items-center gap-3">
                    <Icon aria-hidden className="size-5 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                        {d.device}
                        {d.current && <Badge variant="secondary">Perangkat ini</Badge>}
                      </div>
                      <div className="text-xs break-words text-muted-foreground">
                        {[d.current ? "Aktif sekarang" : `Aktif ${d.lastSeen}`, d.place].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    {!d.current && (
                      <Button variant="ghost" size="sm" disabled={pending} aria-label={`Keluarkan ${d.device}`} onClick={() => setAsk(d)}>
                        <LogOut aria-hidden /> <span className="max-sm:hidden">Keluarkan</span>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><History aria-hidden className="size-4" /> Riwayat Masuk</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada riwayat. Setiap kali Anda masuk akan tercatat di sini.</p>
          ) : (
            <ul className="space-y-3 text-sm">
              {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium">{r.device}</div>
                    <div className="text-xs break-words text-muted-foreground">{[r.method, r.place].filter(Boolean).join(" · ")}</div>
                  </div>
                  <div className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                    {r.signedInAt}
                    <div>{r.active ? "Tersambung" : "Sudah keluar"}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!all && rows.length > SHOWN && (
            <Button variant="ghost" size="sm" className="mt-3" onClick={() => setAll(true)}>Tampilkan {rows.length - SHOWN} lagi</Button>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Ada yang tidak Anda kenali? Keluarkan perangkatnya, lalu ganti kata sandi.</p>
        </CardContent>
      </Card>

      <ConfirmDelete
        open={ask !== null}
        onOpenChange={(o) => !o && setAsk(null)}
        title={ask === "others" ? "Keluarkan semua perangkat lain?" : `Keluarkan ${ask?.device ?? "perangkat"}?`}
        description="Perangkat itu harus masuk lagi untuk membuka Dashboard Seller. Perangkat yang Anda pakai sekarang tetap masuk."
        confirmLabel="Ya, keluarkan"
        onConfirm={confirm}
        pending={pending}
      />
    </div>
  );
}
