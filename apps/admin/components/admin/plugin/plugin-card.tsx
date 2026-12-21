"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, PauseCircle, Settings2, ShieldAlert, Link2Icon, PlugIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Alert, AlertDescription } from "@tokophi/ui/alert";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Switch } from "@tokophi/ui/switch";
import { useCan } from "@/components/admin/permissions";
import { useStoreHref } from "@/components/admin/store-context";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { ToggleRow } from "@/components/admin/pengaturan/toggle-row";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { AutolarisPluginCard } from "@/components/admin/plugin/autolaris-plugin-card";
import {
  getPluginCard,
  removePluginData,
  saveKelola,
  setKelolaLeads,
  setPluginActive,
  type PluginCardState,
} from "@/lib/actions/plugins";

// Toko Online → Plugin (`/plugin`, ADR 0021, KEL-001; was a Pengaturan section until PLUG-NAV 2026-11-16).
// Owner-only (`plugins:manage`): the actions are the boundary, this hides the card from roles that
// cannot use it. Every action answers `{ ok, message }`; the message is shown either way.
//
// Aktif / Nonaktif is ONE switch per plugin (semantics: `lib/plugins/registry.ts`). Nonaktif keeps the
// credential and history, so the Kelola card stays visible (read-only) while the plugin is off —
// the seller can see what is kept and what happens on re-activation. "Hapus koneksi" is the uninstall.

const fmt = (d: Date | string | null) =>
  d ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(d)) : "—";

/**
 * `view="list"` (`/plugin`): every plugin with its switch, nothing to type. Switching one on opens its
 * own page. `view="<id>"` (`/plugin/<id>`): that plugin's switch plus its connection and settings.
 * The split is PLUG-NAV-2 (owner 2026-12-19): configuration no longer stacks up under the list.
 */
function Wrap({ list, children }: { list: boolean; children: React.ReactNode }) {
  if (list) return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-plugin-grid>{children}</div>;
  return (
    <Card>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function PluginCard({ view = "list" }: { view?: string }) {
  const canManage = useCan("plugins:manage");
  const router = useRouter();
  const storeHref = useStoreHref();
  const [card, setCard] = React.useState<PluginCardState | null>(null);
  const [loadError, setLoadError] = React.useState(false);
  const [busy, startBusy] = useActionTransition();
  const [url, setUrl] = React.useState("");
  const [secret, setSecret] = React.useState("");
  const [confirmRemoveId, setConfirmRemoveId] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    getPluginCard()
      .then((c) => { setCard(c); setLoadError(false); })
      .catch(() => setLoadError(true));
  }, []);
  React.useEffect(() => {
    if (canManage) load();
  }, [canManage, load]);

  if (!canManage) {
    return (
      <Card>
        <CardHeader>
          <CardTitle><PlugIcon aria-hidden />Plugin</CardTitle>
          <CardDescription>Hanya Pemilik toko yang dapat mengaktifkan plugin dan menyambungkan akunnya.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const run = (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) =>
    startBusy(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message, { duration: 10000 });
      if (r.ok) after?.();
      load();
      // The sidebar rows of active plugins are rendered by the server layout.
      router.refresh();
    });

  if (loadError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle><PlugIcon aria-hidden />Plugin</CardTitle>
          <CardDescription>Daftar plugin gagal dimuat. Muat ulang halaman ini.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  if (!card) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Memuat plugin…
        </CardContent>
      </Card>
    );
  }

  const k = card.kelola;
  const kelolaMeta = card.plugins.find((p) => p.id === "kelola");
  const autolarisMeta = card.plugins.find((p) => p.id === "autolaris");
  const removeTarget = confirmRemoveId ? card.plugins.find((p) => p.id === confirmRemoveId) : null;
  const isList = view === "list";
  const rows = isList ? card.plugins : card.plugins.filter((p) => p.id === view);

  return (
    <div className="space-y-4">
      {!isList && (
        <Button nativeButton={false} variant="ghost" size="sm" className="-ml-2 gap-1.5 max-md:min-h-11" render={<Link href={storeHref("/plugin")} />}>
          <ArrowLeft className="size-4" aria-hidden /> Semua plugin
        </Button>
      )}
      {/* The list is a gallery of plugin cards (owner 2026-12-19: "card, kayak instalasi plugin, bukan ngelis
          ke bawah", three columns); a plugin's own page shows its one row inside a card. */}
      <Wrap list={isList}>
          {rows.map((p) => {
            const switchId = `plugin-${p.id}-aktif`;
            return (
              <div
                key={p.id}
                data-plugin-card={p.id}
                className={
                  isList
                    ? "flex h-full flex-col gap-4 rounded-lg bg-card p-5"
                    : "flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
                }
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{p.name}</span>
                    {p.enabled ? (
                      <StatusCell tone="good">Aktif</StatusCell>
                    ) : (
                      <StatusCell tone="neutral" weight="soft">Nonaktif</StatusCell>
                    )}
                  </div>
                  {/* On the plugin's own page the header already carries this sentence. */}
                  {isList && <p className="text-sm text-muted-foreground">{p.description}</p>}
                  {!p.enabled && p.installed && p.disabledAt && (
                    <p className="text-xs text-muted-foreground">Dinonaktifkan {fmt(p.disabledAt)}.</p>
                  )}
                </div>
                <div className={isList ? "mt-auto flex min-h-8 flex-wrap items-center justify-between gap-3" : "flex shrink-0 flex-wrap items-center gap-3"}>
                  <div className="flex items-center gap-2">
                    {/* The NAME is fixed ("<plugin> aktif") and the switch's checked state carries on/off;
                        a label that read "Nonaktif" would announce "Nonaktif, switch, off" — two negatives. */}
                    <Switch
                      id={switchId}
                      aria-label={`${p.name} aktif`}
                      checked={p.enabled}
                      disabled={busy}
                      // Switched on from the list: go straight to the plugin's own page, where it is connected.
                      onCheckedChange={(on) => run(() => setPluginActive(p.id, on), () => { if (on && isList) router.push(storeHref(p.settingsHref)); })}
                    />
                    <span aria-hidden className="w-16 text-sm font-medium">
                      {p.enabled ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                  {isList && p.installed && (
                    <Button nativeButton={false} size="sm" variant="outline" className="gap-1.5 max-md:min-h-11" render={<Link href={storeHref(p.settingsHref)} />}>
                      <Settings2 className="size-4" aria-hidden /> Pengaturan
                    </Button>
                  )}
                  {!isList && p.installed && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      disabled={busy}
                      onClick={() => setConfirmRemoveId(p.id)}
                    >
                      Hapus koneksi
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
      </Wrap>

      {!isList && rows[0] && !rows[0].installed && (
        <p className="text-sm text-muted-foreground">Nyalakan saklar di atas untuk mulai menghubungkan plugin ini.</p>
      )}

      {view === "kelola" && kelolaMeta?.installed && !kelolaMeta.enabled && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PauseCircle className="size-4 text-muted-foreground" aria-hidden /> Kelola CRM — nonaktif
            </CardTitle>
            <CardDescription>
              Tidak ada pesanan atau keranjang yang dikirim ke Kelola selama plugin nonaktif.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              {k.configured ? (
                <>
                  Kredensial tetap tersimpan (<code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs">{k.maskedUrl}</code>)
                  beserta riwayat pengirimannya — aktifkan lagi tanpa perlu menempel ulang URL & secret.
                </>
              ) : (
                <>Belum ada kredensial yang tersimpan.</>
              )}
            </p>
            <p className="text-muted-foreground">
              Saat diaktifkan lagi, pesanan yang masuk selama nonaktif <strong className="font-medium text-foreground">tidak dikirim
              otomatis</strong>; bila perlu, kirim satu per satu lewat <em>Kirim ulang</em> di detail pesanan. Pesanan dari sebelum
              dinonaktifkan yang masih tertunda tetap dilanjutkan.
            </p>
          </CardContent>
        </Card>
      )}

      {view === "kelola" && kelolaMeta?.enabled && (
        <Card>
          <CardHeader>
            <CardTitle><Link2Icon aria-hidden />Koneksi</CardTitle>
            <CardDescription>
              Setiap pesanan COD dikirim ke Penjualan Kelola begitu dibuat; pesanan prabayar dikirim setelah lunas (paling
              lambat sekitar 15 menit). Status pesanan tetap diatur di TokoΦ.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {k.brokenAt && (
              <Alert variant="destructive">
                <AlertTriangle aria-hidden />
                <AlertDescription>
                  Kelola menolak kredensial toko ini sejak {fmt(k.brokenAt)}. Pengiriman dihentikan. Tempel ulang URL & secret
                  dari Kelola lalu simpan — pesanan yang tertunda akan dikirim otomatis.
                </AlertDescription>
              </Alert>
            )}
            {!k.encryptionReady && (
              <Alert variant="destructive">
                <AlertDescription>Server belum siap menyimpan kredensial terenkripsi. Hubungi tim TokoΦ.</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center gap-2 text-sm">
              {k.configured ? (
                <>
                  <CheckCircle2 className="size-4 text-success" aria-hidden />
                  <span>Terhubung ke</span>
                  <code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs">{k.maskedUrl}</code>
                  <span className="text-muted-foreground">sejak {fmt(k.connectedAt)}</span>
                </>
              ) : (
                <span className="text-muted-foreground">Belum terhubung — belum ada data yang dikirim.</span>
              )}
            </div>

            <form
              method="post"
              className="max-w-2xl space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => saveKelola({ url, secret }), () => setSecret(""));
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="kelola-url">URL webhook pesanan</Label>
                <Input
                  id="kelola-url"
                  inputMode="url"
                  autoComplete="off"
                  placeholder="https://kelolatim.com/api/public/toko/order/…"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  Di Kelola: Toko → Pengaturan → Toko & advertiser → hubungkan toko → salin URL & secret. Hanya URL
                  kelolatim.com yang diterima.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="kelola-secret">Secret</Label>
                <Input
                  id="kelola-secret"
                  type="password"
                  autoComplete="new-password"
                  placeholder={k.configured ? "Kosongkan untuk tetap memakai secret yang tersimpan" : ""}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  required={!k.configured}
                />
              </div>
              <Button type="submit" disabled={busy || !k.encryptionReady}>
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Simpan & tes koneksi
              </Button>
              <p className="text-xs text-muted-foreground">
                Kredensial hanya disimpan setelah Kelola menerimanya, dan tidak pernah ditampilkan lagi.
              </p>
            </form>

            <ToggleRow
              title="Kirim keranjang yang ditinggal"
              description="Pembeli yang mengisi nomor WhatsApp lalu meninggalkan checkout dikirim ke Data tertinggal Kelola untuk di-follow up CS."
              checked={k.pushLeads}
              disabled={busy || !k.configured}
              onCheckedChange={(on) => run(() => setKelolaLeads(on))}
            />

            {k.sync && k.configured && (
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                <div><dt className="text-muted-foreground">Terkirim (7 hari)</dt><dd className="tabular-nums font-medium">{k.sync.synced}</dd></div>
                <div><dt className="text-muted-foreground">Gagal, dicoba lagi</dt><dd className="tabular-nums font-medium">{k.sync.failing}</dd></div>
                <div><dt className="text-muted-foreground">Ditolak Kelola</dt><dd className="tabular-nums font-medium">{k.sync.gave_up}</dd></div>
                <div><dt className="text-muted-foreground">Dilewati (nonaktif)</dt><dd className="tabular-nums font-medium">{k.sync.skipped_off}</dd></div>
                <div><dt className="text-muted-foreground">Terakhir terkirim</dt><dd className="font-medium">{fmt(k.sync.last_synced_at)}</dd></div>
                {k.sync.lastError && (
                  <div className="col-span-full text-xs text-muted-foreground">
                    Galat terakhir ({k.sync.lastError.number}, {k.sync.lastError.attempts}× dicoba): {k.sync.lastError.last_error}
                  </div>
                )}
              </dl>
            )}

            <div className="flex gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Dengan menghubungkan Kelola, nama, nomor WhatsApp, dan alamat pembeli pada setiap pesanan — serta keranjang yang
                ditinggal bila diaktifkan — dikirim ke Kelola sebagai pemroses data toko Anda (UU PDP). Pastikan kebijakan
                privasi toko Anda menyebutkannya.
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {view === "autolaris" && <AutolarisPluginCard meta={autolarisMeta} state={card.autolaris} busy={busy} run={run} />}

      <ConfirmDelete
        open={confirmRemoveId !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmRemoveId(null);
        }}
        title={`Hapus koneksi ${removeTarget?.name ?? "plugin"}?`}
        description={
          confirmRemoveId === "autolaris"
            ? "API key AutoLaris, pengaturan channel, dan URL callback toko ini dihapus permanen, dan plugin dinonaktifkan. Pembayaran QRIS & Virtual Account langsung berhenti di checkout (Transfer Bank & COD tetap berjalan)."
            : "Kredensial dan riwayat pengiriman ke Kelola di toko ini dihapus permanen, dan plugin dinonaktifkan. Untuk memakainya lagi, aktifkan dan tempel ulang URL & secret. Data yang sudah ada di Kelola tidak terhapus."
        }
        confirmLabel="Ya, hapus koneksi"
        pending={busy}
        onConfirm={() => {
          const targetId = confirmRemoveId;
          if (!targetId) return;
          run(() => removePluginData(targetId), () => setConfirmRemoveId(null));
        }}
      />
    </div>
  );
}
