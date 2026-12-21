"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ChevronRight, Loader2, Megaphone, CodeIcon, MegaphoneIcon } from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { num } from "@tokophi/lib/format";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { ToggleRow } from "@/components/admin/pengaturan/toggle-row";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { useStoreHref } from "@/components/admin/store-context";
import { useCan } from "@/components/admin/permissions";
import type { TrackingChannelKey, TrackingConfig, TrackingHealth } from "@/lib/data/tracking";
import { setTrackingChannel, setGoogleTagManager, setGoogleAdsServer, testGoogleAdsServer, retryTrackingDeliveries, testTrackingConnection, clearTrackingToken } from "@/lib/actions/tracking";
import { isGa4Id, normalizeGtmId } from "@/lib/gtm";
import { PLATFORM_PAGES } from "../platforms";

// ONE platform's settings, in the order a Seller sets them up: the id from the ad platform, then
// (optionally) the server-side token. Everything a Seller rarely needs — the test-event code, removing
// the stored token — sits under "Lanjutan", closed.
//
// Advanced matching is ALWAYS ON (owner ruling 2026-08-24) and has no control and no explainer here
// any more (owner 2026-12-20: "yang tidak perlu tidak usah … advanced matching buat default aja"):
// hashed email/phone ride every event on both the browser and server paths.

function Health({ health, channel, canWrite, ads }: { health: TrackingHealth; channel: TrackingChannelKey; canWrite: boolean; ads?: boolean }) {
  const router = useRouter();
  const [retrying, startRetry] = useActionTransition();
  const total = health.succeeded + health.queued + health.failed + health.deadLetter;
  if (total === 0) return null;
  const retry = () =>
    startRetry(async () => {
      const r = await retryTrackingDeliveries(channel, { ads: !!ads });
      if (r.ok) { toast.success(`${r.requeued ?? 0} konversi dimasukkan ke antrean lagi.`); router.refresh(); }
      else toast.error(r.error ?? "Gagal mengantre ulang.");
    });
  // Shown whether or not the server path is switched on: turning it off is the first thing a Seller
  // tries when something looks broken, and hiding the numbers then turns a fixable problem into a ticket.
  return (
    <div className="rounded-lg bg-muted/40 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-medium">Pengiriman 7 hari terakhir:</span>
        <span className="text-success">{num(health.succeeded)} terkirim</span>
        {health.queued > 0 && <span className="text-muted-foreground">{num(health.queued)} antre</span>}
        {health.holdingForPayment > 0 && <span className="text-muted-foreground">{num(health.holdingForPayment)} menunggu pembayaran</span>}
        {health.failed > 0 && <span className="text-warning">{num(health.failed)} dicoba ulang</span>}
        {health.deadLetter > 0 && <span className="text-destructive">{num(health.deadLetter)} gagal</span>}
      </div>
      {health.lastError && <p className="mt-1.5 line-clamp-2 text-muted-foreground">Kendala terakhir: {health.lastError}</p>}
      {/* Bounded to 7 hari — older than that and the ad platforms reject them anyway. */}
      {health.deadLetter > 0 && canWrite && (
        <Button size="sm" variant="outline" className="mt-2" onClick={retry} disabled={retrying}>
          {retrying && <Loader2 className="size-4 animate-spin" />} Coba kirim ulang
        </Button>
      )}
    </div>
  );
}

type AdsServer = { email: string | null; health: TrackingHealth | null };

export function PlatformSettings({
  platform,
  cfg,
  health,
  adsServer,
}: {
  platform: TrackingChannelKey;
  cfg: TrackingConfig | null;
  health: TrackingHealth | null;
  adsServer?: AdsServer;
}) {
  const page = PLATFORM_PAGES[platform];
  const storeHref = useStoreHref();
  const back = (
    <Button nativeButton={false} variant="ghost" size="sm" className="-ml-2 mb-2 gap-1.5 max-md:min-h-11" render={<Link href={storeHref("/pemasaran")} />}>
      <ArrowLeft className="size-4" aria-hidden /> Pemasaran
    </Button>
  );
  if (!cfg) {
    return (
      <div className="max-w-3xl">
        {back}
        <PageHeader icon={Megaphone} title={page.title} desc={page.desc} />
        {/* The roles' names as Pengaturan → Pengguna shows them. `integrations:write` is held by the owner and
            the advertiser (rbac-policy.ts); the old tab said "hanya Pemilik", which sent an Advertiser looking
            for permission they already had. */}
        <Card className="p-6 text-sm text-muted-foreground">
          Pengaturan {page.title} berisi kredensial toko, jadi hanya <span className="font-medium text-foreground">Pemilik</span> dan{" "}
          <span className="font-medium text-foreground">Advertiser</span> yang bisa melihat dan mengubahnya.
        </Card>
      </div>
    );
  }
  return (
    <div className="max-w-3xl">
      {back}
      <SettingsForm platform={platform} cfg={cfg} health={health} adsServer={adsServer} />
    </div>
  );
}

function SettingsForm({ platform, cfg, health, adsServer }: { platform: TrackingChannelKey; cfg: TrackingConfig; health: TrackingHealth | null; adsServer?: AdsServer }) {
  const page = PLATFORM_PAGES[platform];
  const canWrite = useCan("integrations:write");
  // A GTM container runs arbitrary script on the shop — owner-only (`integrations:script`), so an
  // Advertiser sees the id but cannot change it.
  const canScript = useCan("integrations:script");
  const router = useRouter();
  const isGoogle = platform === "google";
  // A platform never set up starts switched ON: typing the id and pressing Simpan is "connect".
  const neverSet = !cfg.pixelId && !cfg.enabled;
  const [enabled, setEnabled] = React.useState(cfg.enabled || neverSet);
  // Google Ads alone stores its `AW-…` id as the tag id (see `save`); that is not a GA4 Measurement ID,
  // so the GA4 field shows empty for it. A legacy row with `AW-` and no destination keeps showing it.
  const adsOnlyTag = isGoogle && /^AW-/i.test(cfg.pixelId) && !!cfg.adsSendTo;
  const [pixelId, setPixelId] = React.useState(adsOnlyTag ? "" : cfg.pixelId);
  const [adsSendTo, setAdsSendTo] = React.useState(cfg.adsSendTo);
  const [capiEnabled, setCapiEnabled] = React.useState(cfg.capiEnabled);
  const [capiToken, setCapiToken] = React.useState(""); // blank = keep the stored token
  const [testCode, setTestCode] = React.useState(cfg.testEventCode);
  // A DRAFT, not a copy: untouched (`null`) it shows what the server holds now, so a refresh after
  // another tab removed the container shows it removed instead of offering to put it back.
  const [gtmDraft, setGtmDraft] = React.useState<string | null>(null);
  const gtm = gtmDraft ?? cfg.gtmContainerId;
  const [saving, start] = useActionTransition();
  const [testing, startTest] = useActionTransition();
  const [confirmClear, setConfirmClear] = React.useState(false);
  React.useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 5000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  // Google's server path is GA4 Measurement Protocol — no GA4 id (Ads alone), no server path.
  const serverOk = !isGoogle || isGa4Id(pixelId);
  const live = cfg.enabled && !!cfg.pixelId;
  const serverLive = live && cfg.capiEnabled && cfg.capiConfigured;

  const save = () =>
    start(async () => {
      // Google Ads alone still needs the Google tag on the page; its id is the `AW-…` half of the
      // conversion destination, so a Seller who runs only Ads does not have to type it twice.
      const id = isGoogle && !pixelId && adsSendTo ? adsSendTo.split("/")[0] : pixelId;
      const r = await setTrackingChannel({
        channel: platform,
        enabled: enabled && !!id,
        pixelId: id,
        capiEnabled: capiEnabled && serverOk,
        testEventCode: page.testCode ? testCode : "",
        adsSendTo: isGoogle ? adsSendTo : undefined,
        // A secret typed before the id was changed to an Ads-only `AW-` one is not sent with it.
        capiToken: serverOk && capiToken.trim() ? capiToken.trim() : undefined,
      });
      if (r.ok) { toast.success(`${page.title} disimpan.`); setCapiToken(""); router.refresh(); }
      else toast.error(r.error ?? "Gagal menyimpan.");
    });

  // GTM saves ON ITS OWN, never piggybacked on the GA4/Ads save: a stale form (a second tab) must not
  // switch the Google tag back on while setting GTM, nor put back a container another tab removed.
  const [savingGtm, startGtm] = useActionTransition();
  const saveGtm = () =>
    startGtm(async () => {
      if (normalizeGtmId(gtm) === null) { toast.error("ID container Google Tag Manager harus berbentuk GTM-XXXXXXX."); return; }
      const g = await setGoogleTagManager(gtm);
      if (!g.ok) { toast.error(g.error ?? "Gagal menyimpan Google Tag Manager."); return; }
      setGtmDraft(null);
      toast.success(g.gtm ? "Google Tag Manager disimpan." : "Google Tag Manager dilepas.");
      router.refresh();
    });

  const test = () =>
    startTest(async () => {
      const r = await testTrackingConnection(platform);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });

  // Two-step: a removed token cannot be restored from inside TokoΦ, and prepaid conversions stop with it.
  const clearToken = () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    setConfirmClear(false);
    startTest(async () => {
      const r = await clearTrackingToken(platform);
      if (r.ok) { toast.success("Token server dihapus."); router.refresh(); }
      else toast.error(r.error ?? "Gagal menghapus token.");
    });
  };

  return (
    <>
      <PageHeader icon={Megaphone} title={page.title} desc={page.desc}>
        {live ? (
          <StatusCell tone="good">{serverLive ? "Pixel + server aktif" : "Aktif"}</StatusCell>
        ) : (
          <StatusCell tone="neutral" weight="soft">Belum terhubung</StatusCell>
        )}
      </PageHeader>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{isGoogle ? "Google Analytics 4" : "Pixel"}</CardTitle>
            <CardDescription>Ambil dari {page.idWhere}.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`${platform}-pixel`}>{page.idLabel}</Label>
              <Input id={`${platform}-pixel`} value={pixelId} onChange={(e) => setPixelId(e.target.value.trim())} placeholder={page.idHint} disabled={!canWrite} />
            </div>
            <ToggleRow
              title={isGoogle ? "Pasang tag Google di toko" : "Pasang di toko"}
              description={isGoogle
                ? "Satu tag untuk GA4 dan Google Ads. Matikan untuk menghentikan keduanya tanpa menghapus pengaturan."
                : "Kunjungan, keranjang, dan pembelian dicatat dari browser pembeli. Matikan untuk berhenti sementara."}
              checked={enabled}
              onCheckedChange={setEnabled}
              disabled={!canWrite}
            />
          </CardContent>
        </Card>

        {/* Google Ads is a SEPARATE destination from GA4 — a different id and a per-action label; GA4's
            `purchase` alone records nothing in Google Ads. */}
        {isGoogle && (
          <Card id="google-ads" className="scroll-mt-20">
            <CardHeader>
              <CardTitle className="text-base"><MegaphoneIcon aria-hidden />Google Ads</CardTitle>
              <CardDescription>
                Ambil dari Google Ads → Tujuan → Konversi → pilih konversi pembelian → Tag (gabungan ID konversi dan label).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1.5">
              <Label htmlFor="ads-send-to">Tujuan konversi</Label>
              <Input id="ads-send-to" value={adsSendTo} onChange={(e) => setAdsSendTo(e.target.value.trim())} placeholder="AW-123456789/AbC-D_efGh" disabled={!canWrite} />
              <p className="text-xs text-muted-foreground">Kalau Anda hanya memakai Google Ads, kosongkan Measurement ID di atas.</p>
              {adsServer && <AdsServerSection cfg={cfg} adsServer={adsServer} canWrite={canWrite} />}
            </CardContent>
          </Card>
        )}

        {/* Seller GTM (0140, MKT-GTM). For OTHER tags only: GA4, Google Ads, Meta and TikTok are already
            sent by TokoΦ, and the same tag inside the container would count every purchase twice. */}
        {isGoogle && (
          <Card id="google-tag-manager" className="scroll-mt-20">
            <CardHeader>
              <CardTitle className="text-base"><CodeIcon aria-hidden />Google Tag Manager</CardTitle>
              <CardDescription>
                Opsional, untuk tag lain seperti Hotjar atau Microsoft Clarity. Ambil dari Google Tag Manager → Workspace → ID container.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="gtm-container">ID container</Label>
                <Input id="gtm-container" value={gtm} onChange={(e) => setGtmDraft(e.target.value.trim())} placeholder="GTM-XXXXXXX" disabled={!canScript || savingGtm} />
                {!canScript && (
                  <p className="text-xs text-muted-foreground">Hanya Pemilik yang bisa mengubah Google Tag Manager, karena container bisa menjalankan script apa pun di toko.</p>
                )}
              </div>
              {canScript && (
                <Button variant="outline" className="max-md:min-h-11" onClick={saveGtm} disabled={savingGtm || gtm.toUpperCase() === cfg.gtmContainerId}>
                  {savingGtm ? "Menyimpan…" : gtm || !cfg.gtmContainerId ? "Simpan container" : "Lepas container"}
                </Button>
              )}
              <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                Jangan pasang tag GA4, Google Ads, Meta, atau TikTok di container ini. TokoΦ sudah mengirimnya, jadi pembelian akan terhitung dua kali.
              </p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pelacakan server · {page.serverName}</CardTitle>
            <CardDescription>
              Dikirim dari server TokoΦ, tahan ad-blocker. Pesanan prabayar (VA/QRIS) hanya terhitung lewat jalur
              ini, saat pembayarannya terkonfirmasi; pesanan COD terhitung begitu masuk.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ToggleRow
              title={`Kirim lewat ${page.serverName}`}
              description={serverOk ? undefined : "Butuh Measurement ID GA4 (G-…) di atas. Google Ads saja tidak punya jalur server di sini."}
              checked={capiEnabled && serverOk}
              onCheckedChange={setCapiEnabled}
              disabled={!canWrite || !serverOk}
            />
            {capiEnabled && serverOk && (
              <div className="space-y-1.5">
                <Label htmlFor={`${platform}-capi`}>{page.tokenLabel}</Label>
                <Input
                  id={`${platform}-capi`}
                  type="password"
                  value={capiToken}
                  onChange={(e) => setCapiToken(e.target.value)}
                  placeholder={cfg.capiConfigured ? "•••••••• (tersimpan — isi untuk mengganti)" : "Tempel di sini"}
                  disabled={!canWrite}
                  autoComplete="off"
                />
                <p className="text-xs text-muted-foreground">Ambil dari {page.tokenWhere}. Disimpan terenkripsi.</p>
                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {/* Tests the STORED token, not the box: paste → test → save used to answer "no token" next to a
                        filled field, and the Seller regenerated a good token at the platform. */}
                    <Button size="sm" variant="outline" onClick={test} disabled={testing || !cfg.capiConfigured}>
                      {testing && <Loader2 className="size-4 animate-spin" />} Uji koneksi
                    </Button>
                    {!cfg.capiConfigured && <span className="text-xs text-muted-foreground">Simpan dulu, baru bisa diuji.</span>}
                  </div>
                )}
              </div>
            )}
            {health && <Health health={health} channel={platform} canWrite={canWrite} />}
          </CardContent>
        </Card>

        {(page.testCode || cfg.capiConfigured) && (
          <details className="group rounded-lg border bg-card">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden /> Lanjutan
            </summary>
            <div className="space-y-4 border-t px-4 py-4">
              {page.testCode && (
                <div className="space-y-1.5">
                  <Label htmlFor={`${platform}-testcode`}>Kode uji</Label>
                  <Input id={`${platform}-testcode`} value={testCode} onChange={(e) => setTestCode(e.target.value.trim())} placeholder="cth. TEST12345" disabled={!canWrite} />
                  {/* Not a sandbox: events carrying a test code still count — saying otherwise invites a
                      Seller to pollute their own dataset while "just testing". */}
                  <p className="text-xs text-muted-foreground">
                    Event server muncul di {page.testCode.where}. Event tetap terkirim dan tetap terhitung — kosongkan saat sudah live.
                  </p>
                </div>
              )}
              {cfg.capiConfigured && canWrite && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">Hapus token server yang tersimpan. Pesanan prabayar berhenti terhitung.</p>
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={clearToken} disabled={testing}>
                    {confirmClear ? "Yakin hapus?" : "Hapus token"}
                  </Button>
                </div>
              )}
            </div>
          </details>
        )}

        {canWrite && (
          <div className="flex justify-end">
            <Button onClick={save} disabled={saving} className="max-md:min-h-11">
              {saving && <Loader2 className="size-4 animate-spin" />} Simpan
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

// Google Ads from the server (TRACK-ENGINE T1): TokoΦ sends each purchase to Google Ads through the Data
// Manager API too, with the SAME transaction id as the tag, so Google keeps one. Saved ON ITS OWN, like
// GTM: these two ids are not part of the tag form, and a stale tag form must not clear them.
function AdsServerSection({ cfg, adsServer, canWrite }: { cfg: TrackingConfig; adsServer: AdsServer; canWrite: boolean }) {
  const router = useRouter();
  const [customerId, setCustomerId] = React.useState(cfg.adsCustomerId);
  const [actionId, setActionId] = React.useState(cfg.adsConversionActionId);
  const [saving, start] = useActionTransition();
  const [testing, startTest] = useActionTransition();
  const stored = !!cfg.adsCustomerId && !!cfg.adsConversionActionId;
  const dirty = customerId !== cfg.adsCustomerId || actionId !== cfg.adsConversionActionId;

  const save = () =>
    start(async () => {
      const r = await setGoogleAdsServer({ customerId, conversionActionId: actionId });
      if (!r.ok) { toast.error(r.error ?? "Gagal menyimpan."); return; }
      toast.success(customerId || actionId ? "Kiriman server Google Ads disimpan." : "Kiriman server Google Ads dimatikan.");
      router.refresh();
    });
  const test = () =>
    startTest(async () => {
      const r = await testGoogleAdsServer();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });

  return (
    <div id="google-ads-server" className="mt-4 space-y-3 rounded-lg bg-muted/50 p-4">
      <div>
        <div className="text-sm font-medium">Kirim juga lewat server</div>
        <p className="text-xs text-muted-foreground">
          Pembelian tetap sampai ke Google Ads walau tag di browser pembeli diblokir. Google menghitungnya sekali,
          karena nomor pesanannya sama dengan yang dikirim tag.
        </p>
      </div>
      {!adsServer.email ? (
        <p className="text-xs text-muted-foreground">Belum tersedia di toko ini. Kami akan memberi tahu begitu bisa dipakai.</p>
      ) : (
        <>
          <ol className="list-decimal space-y-2 pl-4 text-xs text-muted-foreground">
            <li>
              Di Google Ads, buka Admin → Akses dan keamanan, lalu tambahkan email ini sebagai pengguna dengan akses
              Standar:
              <code className="mt-1 block break-all rounded bg-background px-2 py-1 font-mono text-[0.8rem] text-foreground">{adsServer.email}</code>
            </li>
            <li>ID pelanggan ada di kanan atas Google Ads (10 angka, misalnya 123-456-7890).</li>
            <li>
              ID tindakan konversi: buka konversi pembelian di Tujuan → Konversi. Angkanya ada di alamat halaman, setelah
              <span className="font-mono"> ctId=</span>.
            </li>
          </ol>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ads-customer-id">ID pelanggan</Label>
              <Input id="ads-customer-id" inputMode="numeric" value={customerId} onChange={(e) => setCustomerId(e.target.value.trim())} placeholder="123-456-7890" disabled={!canWrite || saving} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ads-action-id">ID tindakan konversi</Label>
              <Input id="ads-action-id" inputMode="numeric" value={actionId} onChange={(e) => setActionId(e.target.value.trim())} placeholder="1234567890" disabled={!canWrite || saving} />
            </div>
          </div>
          {canWrite && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" className="max-md:min-h-11" onClick={save} disabled={saving || !dirty}>
                {saving && <Loader2 className="size-4 animate-spin" />} {customerId || actionId || !stored ? "Simpan kiriman server" : "Matikan kiriman server"}
              </Button>
              <Button variant="ghost" className="max-md:min-h-11" onClick={test} disabled={testing || !stored || dirty}>
                {testing && <Loader2 className="size-4 animate-spin" />} Uji koneksi
              </Button>
            </div>
          )}
          {adsServer.health && <Health health={adsServer.health} channel="google" canWrite={canWrite} ads />}
        </>
      )}
    </div>
  );
}
