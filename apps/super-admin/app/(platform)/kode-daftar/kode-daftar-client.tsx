"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Plus, Power, PowerOff } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { ActiveBadge } from "@/components/bits";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@tokophi/ui/table";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { cn } from "@tokophi/ui/lib/utils";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { normalizeSignupCode } from "@tokophi/lib/signup-code";
import { BILLING } from "@tokophi/lib/billing";
import { IDR } from "@tokophi/lib/format";
import { createSignupCode, setSignupCodeActive } from "@/lib/actions";
import type { SignupCodeRow } from "@/lib/shipping-data";

const fmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });

export function KodeDaftarClient({ codes, signupBase }: { codes: SignupCodeRow[]; signupBase: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [discount, setDiscount] = useState(String(BILLING.SIGNUP_CODE_DISCOUNT_DEFAULT_IDR));
  const norm = normalizeSignupCode(code);
  const discountN = discount === "" ? 0 : Number(discount);
  const discountBad = !Number.isInteger(discountN) || discountN < 0 || discountN >= BILLING.MONTHLY_IDR;

  const run = (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      toast.success(r.message);
      after?.();
      router.refresh();
    });

  const copy = async (c: string) => {
    try {
      await navigator.clipboard.writeText(`${signupBase}?kode=${encodeURIComponent(c)}`);
      toast.success("Tautan daftar disalin.");
    } catch {
      toast.error("Tidak bisa menyalin — salin tautannya dari kolom kode.");
    }
  };

  const codeActions = (c: SignupCodeRow) => (
      <div className="flex flex-wrap justify-end gap-2">
        {c.active && (
          <Button variant="outline" size="sm" className="gap-1.5 max-md:min-h-11" onClick={() => copy(c.code)} aria-label={`Salin tautan daftar untuk ${c.code}`}>
            <Copy aria-hidden className="size-3.5" /> Tautan
          </Button>
        )}
        <Button variant="outline" size="sm" className="gap-1.5 max-md:min-h-11" disabled={pending} onClick={() => run(() => setSignupCodeActive(c.code, !c.active))}>
          {c.active ? <PowerOff aria-hidden className="size-3.5" /> : <Power aria-hidden className="size-3.5" />}
          {c.active ? "Nonaktifkan" : "Aktifkan"}
        </Button>
      </div>
  );

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Buat kode baru</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => createSignupCode(code, "mengantar", note, discount), () => {
                setCode("");
                setNote("");
              });
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="sc-code">Kode</Label>
                <Input
                  id="sc-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={32}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="MITRA-2026"
                  className="font-mono uppercase placeholder:normal-case"
                  aria-invalid={norm === null || undefined}
                  aria-describedby="sc-code-hint"
                />
                <p id="sc-code-hint" className={cn("text-xs", norm === null ? "text-destructive" : "text-muted-foreground")}>
                  3–32 karakter: huruf, angka, tanda minus. Disimpan huruf besar.
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sc-discount">Potongan tagihan pertama (Rp)</Label>
                <Input
                  id="sc-discount"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value.replace(/[^\d]/g, ""))}
                  inputMode="numeric"
                  maxLength={9}
                  autoComplete="off"
                  className="tabular-nums"
                  aria-invalid={discountBad || undefined}
                  aria-describedby="sc-discount-hint"
                />
                <p id="sc-discount-hint" className={cn("text-xs", discountBad ? "text-destructive" : "text-muted-foreground")}>
                  {discountBad
                    ? `Maksimal ${IDR(BILLING.MONTHLY_IDR - 1)} — harus di bawah harga bulanan.`
                    : discountN > 0
                      ? `Tagihan pertama: bulanan ${IDR(BILLING.MONTHLY_IDR - discountN)}, tahunan ${IDR(BILLING.ANNUAL_IDR - discountN)}. Sekali per toko; isi 0 bila tanpa potongan.`
                      : "Tanpa potongan — kode ini mencatat kohort pendaftaran."}
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Label htmlFor="sc-note">Catatan (opsional)</Label>
                <Input id="sc-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Mis. mitra gudang Surabaya" autoComplete="off" />
              </div>
            </div>
            <Button type="submit" className="gap-1.5 max-md:min-h-11" disabled={pending || !norm || discountBad}>
              <Plus aria-hidden className="size-4" />
              {pending ? "Menyimpan…" : "Buat kode"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="tabular-nums">Semua kode ({codes.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {codes.length === 0 ? (
            <EmptyState title="Belum ada kode daftar" />
          ) : (
            <ResponsiveTable
              cards={codes.map((c) => (
                <div key={c.code}>
                  <DataCard
                    title={<span className="wrap-anywhere font-mono text-sm font-medium">{c.code}</span>}
                    badge={<ActiveBadge active={c.active} />}
                  >
                    <DataRow label="Potongan" strong>{c.discountIdr > 0 ? `−${IDR(c.discountIdr)}` : "—"}</DataRow>
                    <DataRow label="Dipakai">{c.used} toko</DataRow>
                    <DataRow label="Dibuat">{fmt.format(c.createdAt)}</DataRow>
                    {c.note && <DataRow label="Catatan"><span className="wrap-anywhere">{c.note}</span></DataRow>}
                  </DataCard>
                  <div className="px-4 pb-3">{codeActions(c)}</div>
                </div>
              ))}
              table={
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kode</TableHead>
                    <TableHead className="text-right">Potongan tagihan pertama</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Dipakai</TableHead>
                    <TableHead>Catatan</TableHead>
                    <TableHead>Dibuat</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {codes.map((c) => (
                    <TableRow key={c.code} data-signup-code={c.code}>
                      <TableCell className="font-mono text-sm tabular-nums">{c.code}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.discountIdr > 0 ? `−${IDR(c.discountIdr)}` : "—"}</TableCell>
                      <TableCell>
                        <ActiveBadge active={c.active} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{c.used} toko</TableCell>
                      <TableCell className="max-w-[220px] truncate text-xs text-muted-foreground" title={c.note ?? undefined}>
                        {c.note ?? "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {fmt.format(c.createdAt)}
                        {c.createdBy ? ` · ${c.createdBy}` : ""}
                      </TableCell>
                      <TableCell className="text-right">
                        {codeActions(c)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              }
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
