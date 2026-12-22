"use client";
// Pengaturan → Notifikasi: the store's switch for order emails to buyers (0149). Per STORE, unlike the sounds above it.
import * as React from "react";
import { MailIcon, SendIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { useCan } from "@/components/admin/permissions";
import { ToggleRow } from "@/components/admin/pengaturan/toggle-row";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { getBuyerEmailSetting, sendBuyerEmailSample, setBuyerEmailEnabled } from "@/lib/actions/buyer-email";

export function BuyerEmailCard() {
  const canWrite = useCan("settings:write");
  const [state, setState] = React.useState<{ enabled: boolean; available: boolean } | null>(null);
  const [pending, start] = useActionTransition();

  React.useEffect(() => {
    getBuyerEmailSetting().then(setState);
  }, []);

  const toggle = (enabled: boolean) =>
    start(async () => {
      const r = await setBuyerEmailEnabled(enabled);
      if (!r.ok) {
        toast.error(r.error ?? "Gagal menyimpan.");
        return;
      }
      setState((s) => s && { ...s, enabled });
      toast.success(enabled ? "Email ke pembeli diaktifkan." : "Email ke pembeli dimatikan.");
    });

  const sample = () =>
    start(async () => {
      const r = await sendBuyerEmailSample();
      if (r.ok) toast.success(`Email contoh dikirim ke ${r.to}. Cek juga folder Spam.`);
      else toast.error(r.error);
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle><MailIcon aria-hidden />Email ke pembeli</CardTitle>
        <CardDescription>
          Pembeli yang mengisi email saat checkout menerima kabar pesanannya dari noreply@tokophi.com atas nama toko Anda.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <ToggleRow
          title="Kirim email status pesanan"
          description="Dikirim saat pesanan diterima, pembayaran diterima, paket dikirim, dan pesanan dibatalkan. Berlaku untuk pesanan berikutnya dari toko online."
          checked={state?.enabled === true}
          onCheckedChange={toggle}
          disabled={!canWrite || !state || pending || (!state.available && !state.enabled)}
        />
        {canWrite && state?.available && (
          <Button variant="outline" className="w-fit max-sm:h-11" onClick={sample} disabled={pending}>
            <SendIcon aria-hidden /> Kirim contoh ke email saya
          </Button>
        )}
        {state && !state.available && <p className="text-sm text-muted-foreground">Pengiriman email sedang tidak tersedia.</p>}
        {!canWrite && <p className="text-sm text-muted-foreground">Hanya Owner yang bisa mengubah pengaturan ini.</p>}
      </CardContent>
    </Card>
  );
}
