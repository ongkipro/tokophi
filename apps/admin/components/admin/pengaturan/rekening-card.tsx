"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Landmark, Loader2, Info, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { useCan } from "@/components/admin/permissions";
import { ToggleRow } from "@/components/admin/pengaturan/toggle-row";
import { getBankAccount, setManualTransferEnabled } from "@/lib/actions/rekening";
import { saveBankAccount } from "@/lib/actions/ledger";

// The store's bank account for receiving buyer bank transfers directly (SOM-1c, ADR 0023),
// shared with the legacy payout destination so both views never disagree.
//
// Each order snapshots `payments.transfer_destination` at order time (migration 0128), so editing
// these fields never rewrites instructions shown on past orders or past payout records.
export function RekeningCard() {
  const canWrite = useCan("settings:write");
  const [loading, setLoading] = React.useState(true);
  const [saving, start] = useActionTransition();
  const [toggling, startToggle] = useActionTransition();

  const [bankName, setBankName] = React.useState("");
  const [bankAccount, setBankAccount] = React.useState("");
  const [bankHolder, setBankHolder] = React.useState("");
  const [transferEnabled, setTransferEnabled] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      const b = await getBankAccount();
      if (!alive) return;
      setBankName(b.bankName ?? "");
      setBankAccount(b.bankAccount ?? "");
      setBankHolder(b.bankHolder ?? "");
      setTransferEnabled(Boolean(b.transferEnabled));
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const save = () =>
    start(async () => {
      const r = await saveBankAccount({ bankName, bankAccount, bankHolder });
      if (r.ok) {
        const refreshed = await getBankAccount();
        setTransferEnabled(Boolean(refreshed.transferEnabled));
        toast.success("Rekening berhasil disimpan.");
      } else {
        toast.error(r.error ?? "Gagal menyimpan rekening.");
      }
    });

  const toggleTransfer = (next: boolean) =>
    startToggle(async () => {
      const r = await setManualTransferEnabled(next);
      if (r.ok) {
        setTransferEnabled(Boolean(r.enabled));
        toast.success(
          r.enabled
            ? "Transfer Bank diaktifkan di checkout."
            : "Transfer Bank dimatikan dari checkout.",
        );
      } else {
        toast.error(r.error ?? "Gagal mengubah status Transfer Bank.");
      }
    });

  const filled = !!(bankName.trim() && bankAccount.trim() && bankHolder.trim());

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Landmark className="size-4 text-muted-foreground" /> Rekening untuk menerima transfer pembeli
        </CardTitle>
        <CardDescription>
          Pembeli yang memilih Transfer Bank di checkout akan mentransfer langsung ke rekening ini tanpa biaya admin.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Memuat…
          </div>
        ) : (
          <>
            {!filled && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>Isi rekening untuk menerima transfer pembeli di checkout.</span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rk-bank">Nama bank</Label>
                <Input id="rk-bank" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="BCA" disabled={!canWrite} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rk-no">Nomor rekening</Label>
                <Input
                  id="rk-no"
                  inputMode="numeric"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value.replace(/\D/g, ""))}
                  className="tabular-nums"
                  placeholder="1234567890"
                  disabled={!canWrite}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rk-an">Nama pemilik rekening</Label>
              <Input id="rk-an" value={bankHolder} onChange={(e) => setBankHolder(e.target.value)} disabled={!canWrite} />
              <p className="text-xs text-muted-foreground">
                Ditampilkan ke pembeli sebagai nama penerima transfer dan digunakan sebagai tujuan pencairan riwayat saldo.
              </p>
            </div>

            {filled && (
              <ToggleRow
                icon={<Landmark />}
                title="Terima Transfer Bank di checkout"
                description="Tampilkan pilihan Transfer Bank langsung ke rekening ini di halaman checkout toko."
                checked={transferEnabled}
                onCheckedChange={toggleTransfer}
                disabled={!canWrite || toggling}
              />
            )}

            <div className="flex items-start gap-2 rounded-lg border p-3 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>
                Setiap pesanan menyimpan salinan rekening saat pesanan dibuat, sehingga mengubah rekening di sini{" "}
                <span className="font-medium text-foreground">tidak mengubah</span> instruksi pada pesanan maupun riwayat pencairan sebelumnya.{" "}
                Ingin membuka pembayaran QRIS &amp; Virtual Account otomatis? Aktifkan{" "}
                <Link href="/plugin" className="font-medium text-foreground underline underline-offset-4">
                  AutoLaris Payment Gateway di Plugin
                </Link>
                .
              </span>
            </div>

            {canWrite && (
              <div className="flex justify-end">
                <Button onClick={save} disabled={saving}>
                  {saving && <Loader2 className="size-4 animate-spin" />} Simpan rekening
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
