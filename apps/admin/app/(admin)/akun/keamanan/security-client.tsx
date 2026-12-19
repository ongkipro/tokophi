"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { KeyRound } from "lucide-react";
import { changePassword, setup2FA, enable2FA, disable2FA, regenerate2FARecovery } from "@/lib/actions/security";
import { TwoFactorCard } from "@tokophi/ui/admin/two-factor-card";

export function SecurityClient({ email, twoFactor, recoveryLeft }: { email: string; twoFactor: boolean; recoveryLeft: number }) {
  const [pending, start] = useActionTransition();

  // change password
  const [cur, setCur] = React.useState("");
  const [nw, setNw] = React.useState("");
  const [conf, setConf] = React.useState("");
  const submitPw = () => {
    if (nw !== conf) return toast.error("Konfirmasi kata sandi tidak cocok.");
    start(async () => {
      const r = await changePassword(cur, nw);
      if (r.ok) {
        toast.success("Kata sandi diperbarui.");
        setCur(""); setNw(""); setConf("");
      } else toast.error(r.error ?? "Gagal.");
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* change password */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><KeyRound className="size-4 text-muted-foreground" /> Ubah Kata Sandi</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="cur">Kata sandi saat ini</Label>
            <Input id="cur" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nw">Kata sandi baru</Label>
            <Input id="nw" type="password" value={nw} onChange={(e) => setNw(e.target.value)} placeholder="Minimal 8 karakter" autoComplete="new-password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="conf">Ulangi kata sandi baru</Label>
            <Input id="conf" type="password" value={conf} onChange={(e) => setConf(e.target.value)} autoComplete="new-password" />
          </div>
          <div className="flex justify-end pt-1">
            <Button disabled={pending || !cur || !nw} onClick={submitPw}>Simpan</Button>
          </div>
        </CardContent>
      </Card>

      {/* 2FA — the shared card; the rules live in `@tokophi/db/second-factor`. */}
      <TwoFactorCard alsoGoogle email={email} enabled={twoFactor} recoveryLeft={recoveryLeft} actions={{ setup: setup2FA, enable: enable2FA, disable: disable2FA, regenerate: regenerate2FARecovery }} />
    </div>
  );
}
