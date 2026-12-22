"use client";
import * as React from "react";
import { Bot, Copy, Unplug } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { endAssistant, getAssistants, type AssistantRow } from "@/lib/actions/assistants";

/** Pengaturan → Asisten AI: the address to connect with (null = this store may only end what it has), and every live connection with a way to end it. */
export function AssistantsCard({ url }: { url: string | null }) {
  const [rows, setRows] = React.useState<AssistantRow[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [ask, setAsk] = React.useState<AssistantRow | null>(null);
  const [pending, start] = useActionTransition();
  const load = React.useCallback(
    () => getAssistants().then((r) => { setRows(r ?? []); setFailed(false); }, () => setFailed(true)),
    [],
  );
  React.useEffect(() => { void load(); }, [load]);

  const copy = () =>
    (navigator.clipboard?.writeText(url ?? "") ?? Promise.reject()).then(
      () => toast.success("Alamat disalin."),
      () => toast.error("Gagal menyalin. Salin alamatnya secara manual."),
    );
  const confirm = () => {
    if (!ask) return;
    start(async () => {
      const r = await endAssistant(ask.id);
      if (r.ok) toast.success(`${ask.client} sudah diputus.`);
      else toast.error(r.error ?? "Gagal memutus.");
      setAsk(null);
      await load();
    });
  };

  return (
    <div className="space-y-5">
      {url && (
      <Card>
        <CardHeader>
          <CardTitle><Bot aria-hidden />Hubungkan asisten AI</CardTitle>
          <CardDescription>Tanya soal pesanan, stok, dan laporan toko langsung dari asisten AI Anda. Asisten hanya bisa membaca.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          <Label htmlFor="alamat-asisten">Alamat koneksi</Label>
          <div className="flex gap-2">
            <Input id="alamat-asisten" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
            <Button variant="outline" onClick={copy}><Copy aria-hidden /> Salin</Button>
          </div>
          <p className="text-xs text-muted-foreground">Tempel alamat ini di pengaturan konektor asisten AI, lalu masuk dan pilih izinnya.</p>
        </CardContent>
      </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Asisten terhubung</CardTitle>
          {!url && <CardDescription>Asisten AI sedang ditutup untuk toko ini. Koneksi di bawah tidak bisa membaca data; Anda bisa memutusnya.</CardDescription>}
        </CardHeader>
        <CardContent>
          {failed ? (
            <div className="flex items-center justify-between gap-3 text-sm">
              <p role="alert">Daftar gagal dimuat.</p>
              <Button variant="outline" size="sm" onClick={() => void load()}>Coba lagi</Button>
            </div>
          ) : rows === null ? (
            <p role="status" className="text-sm text-muted-foreground">Memuat…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada asisten yang terhubung.</p>
          ) : (
            <ul className="space-y-4">
              {rows.map((r) => (
                <li key={r.id} className="flex items-start gap-3">
                  <Bot aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words">{r.client}</p>
                    <p className="text-xs break-words text-muted-foreground">{r.access}</p>
                    <p className="text-xs break-words text-muted-foreground">
                      {[r.lastUsed, `dihubungkan ${r.connected}${r.person ? ` oleh ${r.person}` : ""}`].join(" · ")}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" disabled={pending} aria-label={`Putuskan ${r.client}`} onClick={() => setAsk(r)}>
                    <Unplug aria-hidden /> Putuskan
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <ConfirmDelete
        open={ask !== null}
        onOpenChange={(o) => !o && setAsk(null)}
        title={`Putuskan ${ask?.client ?? "asisten"}?`}
        description="Asisten ini langsung tidak bisa membaca data toko. Anda bisa menghubungkannya lagi kapan saja."
        confirmLabel="Ya, putuskan"
        onConfirm={confirm}
        pending={pending}
      />
    </div>
  );
}
