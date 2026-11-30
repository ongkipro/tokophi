"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { toast } from "sonner";
import { Loader2, Truck, RefreshCw, CheckCircle2, AlertTriangle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { useCan } from "@/components/admin/permissions";
import { IDR } from "@tokophi/lib/format";
import { connectMengantar, getMengantarCard, rotateMengantarKey, saveMengantarEmailAndConnect, type MengantarCardState } from "@/lib/actions/mengantar";
import { MengantarConsent } from "@/components/admin/mengantar-consent";

// Pengaturan → Pengiriman → "Akun Mengantar" (Mengantar Partner Business API). The store's own Mengantar
// account is created by TokoΦ with the owner's email — automatically at signup, or with one click here.
// The seller never sees or pastes a key (owner O7/O10). Owner-only (`settings:write`); the action is the
// boundary, this hides the card from roles that cannot use it. Seller copy may say "Mengantar" (O5).
//
// ADR 0019: ONLY for a store Super Admin (or a signup code) put on Mengantar. `getMengantarCard()` answers
// `null` for every other store and the card renders NOTHING — not even while loading, so a KiriminAja
// seller never sees a Mengantar title flash past (ADR 0004: no provider brand to KiriminAja sellers).

const STATE: Record<MengantarCardState["state"], { label: string; tone: string }> = {
  none: { label: "Belum terhubung", tone: "bg-muted text-muted-foreground" },
  pending: { label: "Dijadwalkan", tone: "bg-amber-100 text-amber-800" },
  registering: { label: "Sedang didaftarkan", tone: "bg-amber-100 text-amber-800" },
  connected: { label: "Terhubung", tone: "bg-emerald-100 text-emerald-800" },
  email_taken: { label: "Email sudah dipakai di Mengantar", tone: "bg-red-100 text-red-700" },
  failed: { label: "Perlu dilengkapi", tone: "bg-red-100 text-red-700" },
  blocked: { label: "Dinonaktifkan", tone: "bg-red-100 text-red-700" },
  rotating: { label: "Memperbarui kunci", tone: "bg-amber-100 text-amber-800" },
};

/** `onOpenAlamat` jumps to Pengaturan → Alamat (the page owns which section is open). */
export function MengantarCard({ onOpenAlamat }: { onOpenAlamat?: () => void } = {}) {
  const canOwn = useCan("settings:write");
  // undefined = still loading · null = this store is not on Mengantar (or the read failed) → render nothing.
  const [card, setCard] = React.useState<MengantarCardState | null | undefined>(undefined);
  const [busy, startBusy] = useActionTransition();
  const [altEmail, setAltEmail] = React.useState("");
  const [showAltEmail, setShowAltEmail] = React.useState(false);

  const load = React.useCallback(() => {
    getMengantarCard()
      .then((c) => {
        setCard(c);
        if (c?.requestedEmail) setAltEmail(c.requestedEmail);
      })
      .catch(() => setCard(null));
  }, []);
  React.useEffect(() => {
    if (canOwn) load();
  }, [canOwn, load]);

  if (!canOwn || !card) return null;

  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    startBusy(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message);
      else toast.message(r.message, { duration: 10000 });
      load();
    });

  const state = card.state;
  // Created by TokoΦ (Super Admin) or approved without the owner's click: the account waits for THEIR
  // agreement (`connectStoreMengantar`, partner docs) — a first-time connect, not a failed one.
  const awaitingConsent = state === "pending" && card.lastErrorCode === "awaiting_consent";
  const meta = awaitingConsent ? { label: "Perlu persetujuan", tone: "bg-amber-100 text-amber-800" } : STATE[state];
  const firstConnect = state === "none" || awaitingConsent;
  // No button that cannot work: `blocked` is always refused (`sellerConnectRefusal`), and a store still
  // waiting for TokoΦ's approval is parked again by `connectStoreMengantar` whatever the owner clicks.
  // `partner_id` NULL on a connected row = the owner's OWN Mengantar account, attached by the owner-run
  // `ops/mengantar-attach-own-key.ts` (O11) — not one TokoΦ registered: no "Lupa Password" email story, no key rotation.
  const ownAccount = state === "connected" && !card.partnerId;
  const awaitingApproval = state === "pending" && card.lastErrorCode === "awaiting_approval";
  // …and none while the platform cannot register accounts in this env at all (no Partner origin yet).
  const canConnect = card.canRegister && state !== "connected" && state !== "rotating" && state !== "blocked" && !awaitingApproval;
  return (
    <Card data-mengantar-card={state}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Truck className="size-4 text-muted-foreground" /> Akun Mengantar
          <Badge className={`border-transparent ${meta.tone}`}>{meta.label}</Badge>
        </CardTitle>
        <CardDescription>
          {ownAccount
            ? "Pengiriman non-COD tokomu memakai akun Mengantar milikmu sendiri."
            : "Pengiriman non-COD tokomu memakai akun Mengantar milik toko sendiri, dibuat oleh TokoΦ."}{" "}
          Ongkir ke kurir dibayar dari saldo Mengantar toko; pembayaran pesanan dari pembeli masuk langsung ke rekening toko.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <>
            {/* Whether checkout ACTUALLY quotes through Mengantar. "Terhubung" alone misled: a broken
                link below falls back silently (O6), right for the shopper, invisible to the seller.
                Glyph + words, never colour alone. */}
            <div
              data-mengantar-checkout={card.checkout.active ? "active" : card.checkout.fix ?? "platform"}
              className="flex items-start gap-2 rounded-lg border p-3"
            >
              {card.checkout.active ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
              ) : (
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
              )}
              <div className="min-w-0 space-y-1">
                <p className="font-medium">{card.checkout.active ? "Dipakai di checkout" : "Belum dipakai di checkout"}</p>
                <p className="text-xs text-muted-foreground">
                  {card.checkout.active
                    ? "Ongkir pesanan non-COD toko ini dihitung dan dikirim lewat Mengantar. COD tetap memakai pengiriman standar TokoΦ."
                    : card.checkout.reason}
                </p>
                {card.checkout.fix === "alamat" && onOpenAlamat && (
                  <Button size="sm" variant="outline" className="mt-1" onClick={onOpenAlamat}>
                    Buka Alamat Pengambilan
                  </Button>
                )}
              </div>
            </div>
            {state === "connected" && card.balance != null && card.balance <= 0 && (
              <p className="flex items-start gap-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Saldo Mengantar kosong. Pengiriman yang kamu buat tetap tercatat, tapi ongkirnya berstatus belum dibayar dan resi belum terbit
                sampai saldo diisi lalu ongkir dibayar dari halaman pesanan.
              </p>
            )}
            {state === "connected" && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                {!ownAccount && (
                  <>
                    <dt className="text-muted-foreground">Email akun</dt>
                    <dd className="min-w-0 truncate">{card.ownerEmail ?? "—"}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Saldo Mengantar</dt>
                <dd className="tabular-nums">{card.balance == null ? "—" : IDR(card.balance)}</dd>
              </dl>
            )}
            {state === "connected" && (
              <p className="text-xs text-muted-foreground">
                {ownAccount
                  ? "Isi saldo, lihat pengiriman, atau tarik dana di aplikasi Mengantar dengan akunmu sendiri."
                  : "Masuk ke aplikasi Mengantar lewat “Lupa Password” dengan email di atas untuk mengisi saldo, melihat pengiriman, atau menarik dana."}
              </p>
            )}
            <div data-mengantar-invoices className="space-y-2 rounded-lg border bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">Tagihan &amp; pencairan COD Mengantar</span>
                <Badge variant="outline" className="text-[11px]">Baca-saja</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Ringkasan saldo, tagihan ongkir, dan pencairan COD ditarik baca-saja dari akun Mengantar toko. Penarikan dana dilakukan langsung di dashboard Mengantar.
              </p>
              {state === "connected" && card.invoices && card.invoices.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-1.5 pr-3 font-medium">Referensi</th>
                        <th className="py-1.5 pr-3 font-medium">Jenis</th>
                        <th className="py-1.5 pr-3 font-medium">Status</th>
                        <th className="py-1.5 text-right font-medium">Nominal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {card.invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="py-1.5 pr-3 font-mono">{inv.code ?? inv.id}</td>
                          <td className="py-1.5 pr-3 text-muted-foreground">{inv.type ?? "—"}</td>
                          <td className="py-1.5 pr-3">
                            <Badge variant="outline" className="text-[11px]">{inv.status ?? "—"}</Badge>
                          </td>
                          <td className="py-1.5 text-right tabular-nums">{inv.amount == null ? "—" : IDR(inv.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {state === "connected"
                    ? card.suspended
                      ? "Sinkronisasi dijeda selama toko ditangguhkan."
                      : "Belum ada catatan tagihan atau pencairan COD dari Mengantar."
                    : "Hubungkan akun Mengantar untuk melihat ringkasan tagihan dan pencairan COD."}
                </p>
              )}
            </div>
            {awaitingConsent ? (
              <p className="text-xs text-muted-foreground">
                Akun Mengantar toko ini belum dibuat karena menunggu persetujuanmu sebagai pemilik toko. Tekan “Hubungkan Mengantar” — sekali saja.
              </p>
            ) : state === "email_taken" ? (
              <p className="text-xs text-destructive" data-mengantar-email-conflict>
                Email ini sudah terdaftar di Mengantar. Pakai email lain khusus untuk TokoΦ.
              </p>
            ) : (
              card.lastError && state !== "connected" && <p className="text-xs text-muted-foreground">{card.lastError}</p>
            )}
            {canConnect && (state === "email_taken" || showAltEmail) && (
              <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <Label htmlFor="mg-alt-email" className="text-xs">
                  Email khusus akun Mengantar
                </Label>
                <div className="flex flex-wrap gap-2">
                  <Input
                    id="mg-alt-email"
                    data-mengantar-email-input
                    type="email"
                    value={altEmail}
                    onChange={(e) => setAltEmail(e.target.value)}
                    placeholder="email-khusus@toko.id"
                    className="h-9 min-w-[200px] flex-1"
                  />
                  <Button
                    size="sm"
                    disabled={busy || state === "registering" || !altEmail.trim()}
                    onClick={() => run(() => saveMengantarEmailAndConnect(altEmail))}
                  >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                    Gunakan email ini &amp; hubungkan
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Email login TokoΦ-mu tetap sama; email ini hanya dipakai untuk mendaftarkan akun Mengantar baru milik tokomu.
                </p>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {canConnect && (
                <Button size="sm" disabled={busy || state === "registering"} onClick={() => run(connectMengantar)}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                  {firstConnect ? "Hubungkan Mengantar" : "Coba hubungkan lagi"}
                </Button>
              )}
              {canConnect && state !== "email_taken" && !showAltEmail && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setShowAltEmail(true)}>
                  Pakai email berbeda
                </Button>
              )}
              {/* Only an account TokoΦ registered (has a partner) can have its key regenerated from here. */}
              {state === "connected" && card.partnerId && (
                <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={() => run(rotateMengantarKey)}>
                  <RefreshCw className="size-3.5" /> Perbarui kunci akses
                </Button>
              )}
            </div>
            {/* The agreement sits next to EVERY button that can create the account (a retry can be the
                first successful registration too). */}
            {canConnect && <MengantarConsent action="connect" />}
            {state === "connected" && card.partnerId && (
              <p className="text-xs text-muted-foreground">
                Memakai webhook di aplikasi Mengantar? Setelah kunci diperbarui, perbarui juga secret webhook-mu di sana.
              </p>
            )}
        </>
      </CardContent>
    </Card>
  );
}
