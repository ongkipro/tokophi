"use client";

import * as React from "react";
import { Copy, Download, KeyRound, ShieldCheck, Smartphone } from "lucide-react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

/**
 * The 2FA card of an account's security screen — Seller `/akun/keamanan` and Super Admin
 * `/keamanan`. Domain-free: the four server actions arrive as props, so the same card drives the
 * `users` row and the `platform_admins` row (`@tokophi/db/second-factor` holds the rules).
 *
 * The one moment that matters is after "Aktifkan": the recovery codes exist in plaintext exactly
 * once, so they get their own state with copy + download, and the card stays on them until the
 * person says they kept them. Messages are inline (`role="status"` / `role="alert"`), not toasts —
 * a toast that fades is the wrong place for "save these ten codes".
 */
type Result = { ok: boolean; error?: string };
export type TwoFactorActions = {
  setup: () => Promise<Result & { qr?: string; secret?: string }>;
  enable: (code: string) => Promise<Result & { recoveryCodes?: string[] }>;
  disable: (code: string) => Promise<Result>;
  regenerate: (code: string) => Promise<Result & { recoveryCodes?: string[] }>;
};

export function TwoFactorCard({
  email,
  enabled: initialEnabled,
  recoveryLeft: initialLeft,
  alsoGoogle = false,
  required = false,
  actions,
  fileName = "kode-cadangan-tokophi.txt",
}: {
  email: string;
  enabled: boolean;
  recoveryLeft: number;
  /** This surface also signs in with Google, and the code is asked there too (Seller only). */
  alsoGoogle?: boolean;
  /** The account's role requires 2FA (Super Admin owner): says so, and warns before disabling. */
  required?: boolean;
  actions: TwoFactorActions;
  fileName?: string;
}) {
  const [pending, start] = React.useTransition();
  const [enabled, setEnabled] = React.useState(initialEnabled);
  const [left, setLeft] = React.useState(initialLeft);
  const [setup, setSetup] = React.useState<{ qr: string; secret: string } | null>(null);
  const [codes, setCodes] = React.useState<string[] | null>(null);
  const [code, setCode] = React.useState("");
  const [msg, setMsg] = React.useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const run = (fn: () => Promise<void>) => {
    setMsg(null);
    start(fn);
  };
  const fail = (r: Result, fallback: string) => setMsg({ tone: "err", text: r.error ?? fallback });

  const beginSetup = () =>
    run(async () => {
      const r = await actions.setup();
      if (r.ok && r.qr && r.secret) setSetup({ qr: r.qr, secret: r.secret });
      else fail(r, "Gagal memulai 2FA.");
    });
  const confirmEnable = () =>
    run(async () => {
      const r = await actions.enable(code);
      if (r.ok && r.recoveryCodes) {
        setEnabled(true);
        setSetup(null);
        setCode("");
        setCodes(r.recoveryCodes);
        setLeft(r.recoveryCodes.length);
      } else fail(r, "Kode salah.");
    });
  const doDisable = () => {
    if (required && !window.confirm("Peran Anda mewajibkan 2FA. Setelah dinonaktifkan, Anda harus mengaktifkannya lagi sebelum bisa memakai panel. Lanjutkan?")) return;
    run(async () => {
      const r = await actions.disable(code);
      if (r.ok) {
        setEnabled(false);
        setCode("");
        setLeft(0);
        setMsg({ tone: "ok", text: "2FA dinonaktifkan." });
      } else fail(r, "Kode salah.");
    });
  };
  const doRegenerate = () =>
    run(async () => {
      const r = await actions.regenerate(code);
      if (r.ok && r.recoveryCodes) {
        setCode("");
        setCodes(r.recoveryCodes);
        setLeft(r.recoveryCodes.length);
      } else fail(r, "Kode salah.");
    });

  const text = codes ? `Kode cadangan 2FA TokoΦ untuk ${email}\nSetiap kode hanya bisa dipakai sekali.\n\n${codes.join("\n")}\n` : "";
  const copy = () => navigator.clipboard.writeText(text).then(() => setMsg({ tone: "ok", text: "Kode disalin." }), () => setMsg({ tone: "err", text: "Gagal menyalin — unduh berkasnya saja." }));
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-muted-foreground" aria-hidden /> Autentikasi 2 Langkah
          {enabled ? <Badge variant="success">Aktif</Badge> : required ? <Badge variant="warning">Wajib</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Kode 6 angka dari aplikasi autentikator (Google Authenticator, Authy, 1Password) diminta setiap masuk ke{" "}
          <span className="font-medium text-foreground">{email}</span>
          {alsoGoogle ? ", termasuk saat masuk dengan Google." : "."}
          {required && " Peran Anda mewajibkannya."}
        </p>

        {codes && (
          <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/5 p-3">
            <p className="text-sm font-medium">Simpan kode cadangan ini sekarang</p>
            <p className="text-xs text-muted-foreground">
              Pakai satu kode kalau ponsel Anda hilang. Setiap kode hanya berlaku sekali, dan kode ini tidak akan ditampilkan lagi.
            </p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm tabular-nums" aria-label="Kode cadangan">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="gap-1.5" onClick={copy}>
                <Copy className="size-3.5" aria-hidden /> Salin
              </Button>
              <Button variant="outline" size="sm" className="gap-1.5" onClick={download}>
                <Download className="size-3.5" aria-hidden /> Unduh .txt
              </Button>
              <Button size="sm" className="ml-auto" onClick={() => setCodes(null)}>
                Sudah saya simpan
              </Button>
            </div>
          </div>
        )}

        {!enabled && !setup && (
          <Button variant="outline" className="gap-1.5" disabled={pending} onClick={beginSetup}>
            <Smartphone className="size-4" aria-hidden /> Aktifkan 2FA
          </Button>
        )}

        {!enabled && setup && (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">1. Pindai QR ini di aplikasi autentikator:</p>
            {/* A data: URL from the server — `next/image` would add nothing, and this package stays framework-light. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={setup.qr} alt="QR 2FA" width={180} height={180} className="rounded-md border" />
            <p className="text-xs text-muted-foreground">
              Atau masukkan kunci manual: <span className="break-all font-mono font-medium text-foreground">{setup.secret}</span>
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="tf-code">2. Masukkan 6 angka dari aplikasi</Label>
              <Input
                id="tf-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={12}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\s+/g, ""))}
                placeholder="000000"
                className="font-mono tracking-widest"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={pending} onClick={() => { setSetup(null); setCode(""); }}>Batal</Button>
              <Button disabled={pending || code.replace(/\s/g, "").length !== 6} onClick={confirmEnable}>Verifikasi &amp; Aktifkan</Button>
            </div>
          </div>
        )}

        {enabled && !codes && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <KeyRound className="size-3.5" aria-hidden /> Kode cadangan tersisa: <span className="font-medium text-foreground tabular-nums">{left}</span>
              {left <= 2 && <span className="text-warning">— buat ulang sebelum habis.</span>}
            </p>
            <Label htmlFor="tf-manage" className="text-xs font-normal text-muted-foreground">
              Kode dari aplikasi autentikator (untuk menonaktifkan, kode cadangan juga bisa)
            </Label>
            <Input
              id="tf-manage"
              autoComplete="one-time-code"
              maxLength={12}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\s+/g, ""))}
              placeholder="000000"
              className="font-mono tracking-widest"
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={pending || code.replace(/\s/g, "").length !== 6} onClick={doRegenerate}>Buat ulang kode cadangan</Button>
              <Button variant="outline" className="text-destructive hover:text-destructive" disabled={pending || code.replace(/\s/g, "").length < 6} onClick={doDisable}>Nonaktifkan</Button>
            </div>
          </div>
        )}

        {msg && (
          <p role={msg.tone === "err" ? "alert" : "status"} className={msg.tone === "err" ? "text-sm text-destructive" : "text-sm text-success"}>
            {msg.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
