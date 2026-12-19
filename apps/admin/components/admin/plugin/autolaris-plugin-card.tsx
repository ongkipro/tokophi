"use client";
import * as React from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tokophi/ui/alert";
import { Badge } from "@tokophi/ui/badge";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Switch } from "@tokophi/ui/switch";
import { IDR } from "@tokophi/lib/format";
import {
  saveAutolaris,
  setAutolarisChannel,
  syncAutolaris,
  type PluginCardState,
} from "@/lib/actions/plugins";

const fmt = (d: Date | string | null) =>
  d
    ? new Intl.DateTimeFormat("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Jakarta",
      }).format(new Date(d))
    : "—";

const KIND_LABEL: Record<string, string> = {
  qris: "QRIS",
  va: "Virtual Account",
  ewallet: "E-Wallet",
  retail: "Gerai Retail",
};

function formatAccountFee(ch: PluginCardState["autolaris"]["availableChannels"][number]): string | null {
  if (ch.feeType === "flat" && ch.feeValue !== null) {
    return `Biaya akun AutoLaris: ${IDR(ch.feeValue)}`;
  }
  if (ch.feeType === "pct" && ch.feeValue !== null) {
    const pct = (ch.feeValue * 100).toLocaleString("id-ID", { maximumFractionDigits: 3 });
    return `Biaya akun AutoLaris: ${pct}%`;
  }
  return null;
}

export function AutolarisPluginCard({
  meta,
  state,
  busy,
  run,
}: {
  meta: PluginCardState["plugins"][number] | undefined;
  state: PluginCardState["autolaris"];
  busy: boolean;
  run: (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) => void;
}) {
  const [apiKey, setApiKey] = React.useState("");
  const [copiedUrl, setCopiedUrl] = React.useState(false);

  if (!meta?.installed) return null;

  const enabledSet = new Set(state.enabledChannelCodes);
  const enabledCount = state.availableChannels.filter((c) => enabledSet.has(c.code)).length;

  const copyCallback = async () => {
    if (!state.callbackUrlPreview) return;
    try {
      await navigator.clipboard.writeText(state.callbackUrlPreview);
      setCopiedUrl(true);
      toast.success("URL callback disalin.");
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      toast.error("Gagal menyalin URL — salin secara manual.");
    }
  };

  if (!meta.enabled) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <PauseCircle className="size-4 text-muted-foreground" aria-hidden /> AutoLaris Payment Gateway — nonaktif
          </CardTitle>
          <CardDescription>
            Channel QRIS & Virtual Account dari AutoLaris tidak ditampilkan di checkout selama plugin nonaktif.
            Transfer Bank dan COD tetap berjalan normal.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            {state.configured ? (
              <>
                API key tetap tersimpan terenkripsi (
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs">••••{state.keyLast4}</code>) beserta
                pengaturan channel Anda — aktifkan kembali tanpa perlu menempel ulang API key.
              </>
            ) : (
              <>Belum ada API key yang tersimpan.</>
            )}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="size-4" aria-hidden /> AutoLaris Payment Gateway
        </CardTitle>
        <CardDescription>
          Sambungkan akun AutoLaris milik toko Anda sendiri untuk membuka pembayaran QRIS & Virtual Account di
          checkout. Dana pembayaran dan settlement masuk langsung ke akun AutoLaris Anda (tanpa biaya admin TokoΦ).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {state.brokenAt && (
          <Alert variant="destructive">
            <AlertTriangle aria-hidden />
            <AlertTitle>API key AutoLaris ditolak sejak {fmt(state.brokenAt)}</AlertTitle>
            <AlertDescription>
              Channel QRIS & Virtual Account otomatis disembunyikan dari checkout (Transfer Bank & COD tetap berjalan).
              Tempel API key yang aktif lalu klik <strong>Simpan &amp; uji koneksi</strong>.
            </AlertDescription>
          </Alert>
        )}

        {!state.encryptionReady && (
          <Alert variant="destructive">
            <AlertTriangle aria-hidden />
            <AlertDescription>
              Server belum siap menyimpan kredensial terenkripsi. Hubungi tim TokoΦ.
            </AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap items-center gap-2 text-sm">
          {state.configured ? (
            <>
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              <span>
                Tersimpan (<code className="rounded bg-muted px-1.5 py-0.5 text-xs">••••{state.keyLast4}</code>)
              </span>
              <span className="text-muted-foreground">
                · diganti {fmt(state.keyRotatedAt ?? state.connectedAt)}
              </span>
              <Badge variant={enabledCount > 0 ? "success" : "secondary"}>
                {enabledCount}/{state.availableChannels.length} channel aktif
              </Badge>
            </>
          ) : (
            <span className="text-muted-foreground">
              Belum terhubung — pembeli hanya melihat Transfer Bank / COD sampai API key AutoLaris Anda disimpan.
            </span>
          )}
        </div>

        <form
          method="post"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveAutolaris({ apiKey }), () => setApiKey(""));
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="autolaris-api-key">API Key AutoLaris (akun milik toko Anda)</Label>
            <Input
              id="autolaris-api-key"
              type="password"
              autoComplete="new-password"
              placeholder={
                state.configured
                  ? "Tempel API key baru untuk mengganti yang tersimpan"
                  : "Tempel API key H2H dari dashboard seller.autolaris.com"
              }
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">
              Ambil API key dari dashboard <strong>seller.autolaris.com</strong>. Bila akun AutoLaris Anda mewajibkan
              IP allowlist, pastikan IP server produksi TokoΦ sudah ditambahkan di pengaturan API AutoLaris (hubungi
              dukungan TokoΦ bila membutuhkan alamat IP server terbaru).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy || !state.encryptionReady || !apiKey.trim()}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Simpan &amp; uji koneksi
            </Button>
            {state.configured && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => run(() => syncAutolaris())}
              >
                <RefreshCw className="size-4" aria-hidden /> Uji &amp; sinkronkan channel
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Uji koneksi membaca daftar channel aktif di akun Anda (tidak membuat tagihan). API key disimpan terenkripsi
            dan tidak pernah ditampilkan lagi.
          </p>
        </form>

        {state.configured && state.availableChannels.length > 0 && (
          <div className="space-y-3 border-t pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium">Channel pembayaran di checkout</h3>
                <p className="text-xs text-muted-foreground">
                  Pilih channel dari akun AutoLaris Anda yang ingin ditawarkan ke pembeli. Terakhir sinkron{" "}
                  {fmt(state.channelsSyncedAt)}.
                </p>
              </div>
            </div>
            <div className="divide-y rounded-lg border">
              {state.availableChannels.map((ch) => {
                const checked = enabledSet.has(ch.code);
                const feeHint = formatAccountFee(ch);
                return (
                  <div
                    key={ch.code}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{ch.label}</span>
                        <Badge variant="outline">{KIND_LABEL[ch.kind] ?? ch.kind}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {feeHint ? `${feeHint} · ` : ""}Rp0 biaya admin TokoΦ
                      </p>
                    </div>
                    <Switch
                      id={`autolaris-ch-${ch.code}`}
                      aria-label={`${ch.label} aktif di checkout`}
                      checked={checked}
                      disabled={busy}
                      onCheckedChange={(on) => run(() => setAutolarisChannel(ch.code, on))}
                    />
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Plugin ini khusus untuk payment gateway online (QRIS / VA / E-Wallet). Pengiriman dan COD diatur terpisah
              melalui Mengantar di <strong>Pengaturan → Pengiriman</strong>.
            </p>
          </div>
        )}

        {state.configured && state.callbackUrlPreview && (
          <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <ShieldCheck className="size-3.5 text-success" aria-hidden /> URL Callback per toko
              </span>
              <Button type="button" size="xs" variant="ghost" onClick={copyCallback}>
                {copiedUrl ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                {copiedUrl ? "Tersalin" : "Salin"}
              </Button>
            </div>
            <code className="block break-all rounded bg-background px-2 py-1 font-mono text-xs text-foreground">
              {state.callbackUrlPreview}
            </code>
            <p>
              TokoΦ mengirim URL callback bertanda tangan unik per tagihan dan memeriksa status otomatis via AutoLaris
              Advice setiap 15 menit (hanya melunasi pada status <code>00/PAID</code> dalam masa berlaku, dengan tombol
              cek status &amp; konfirmasi manual di detail pesanan).
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
