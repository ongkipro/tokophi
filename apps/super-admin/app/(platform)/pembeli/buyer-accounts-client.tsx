"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Ban, CircleCheck, CircleX, Power, PowerOff } from "lucide-react";
import { toast } from "sonner";
import { num } from "@tokophi/lib/format";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { Badge } from "@tokophi/ui/badge";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent } from "@tokophi/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@tokophi/ui/dialog";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { setBuyerAccountSuspended } from "@/lib/actions/buyer-accounts";
import type { BuyerAccountRow } from "@/lib/buyer-accounts";
import { refused } from "@/lib/refused";

type Row = Omit<BuyerAccountRow, "createdAt"> & { createdAt: string };

const fmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
const REASON_MIN = 5;
/** A closed account has no name or email left: the id is all there is to call it by. */
const who = (r: Row) => r.name ?? r.email ?? `Akun ${r.id.slice(0, 8)}`;

function Status({ status }: { status: Row["status"] }) {
  if (status === "active") return <Badge variant="success"><CircleCheck /> Aktif</Badge>;
  if (status === "suspended") return <Badge variant="destructive"><Ban /> Dinonaktifkan</Badge>;
  return <Badge variant="secondary"><CircleX /> Ditutup</Badge>;
}

function Stores({ row }: { row: Row }) {
  if (!row.stores.length) return <span className="text-xs text-muted-foreground">Belum terhubung ke toko</span>;
  return (
    <ul className="flex flex-wrap gap-1">
      {row.stores.map((s) => (
        <li key={s.id}>
          <Badge variant="outline" className="font-normal" render={<Link href={`/toko/${s.id}`} />}>{s.name}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function BuyerAccountsClient({ rows, filtered }: { rows: Row[]; filtered: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [target, setTarget] = useState<Row | null>(null);
  const [reason, setReason] = useState("");
  const suspending = target?.status === "active";

  const open = (r: Row) => {
    setReason("");
    setTarget(r);
  };
  const submit = () => {
    if (!target) return;
    start(async () => {
      const r = await setBuyerAccountSuspended(target.id, suspending, reason);
      const no = refused(r);
      if (no || !r.ok) return void toast.error(no ?? "Gagal.");
      toast.success(r.suspended ? `Akun dinonaktifkan. ${num(r.revokedSessions)} sesi dicabut.` : "Akun aktif lagi. Pemiliknya bisa masuk kembali.");
      setTarget(null);
      router.refresh();
    });
  };

  if (!rows.length)
    return (
      <Card>
        {filtered ? (
          <EmptyState kind="filter" title="Tidak ada akun yang cocok" desc="Coba kata kunci lain, atau pakai Hapus filter di atas." />
        ) : (
          <EmptyState title="Belum ada akun pembeli" desc="Akun muncul di sini setelah pembeli masuk ke Akun TokoΦ." />
        )}
      </Card>
    );

  const action = (r: Row, wide = false) =>
    r.status === "closed" ? null : (
      <Button size="sm" variant="outline" className={`${wide ? "h-11 w-full" : ""} ${r.status === "active" ? "text-destructive" : ""}`} disabled={busy} onClick={() => open(r)}>
        {r.status === "active" ? <><PowerOff /> Nonaktifkan</> : <><Power /> Aktifkan</>}
      </Button>
    );
  const identity = (r: Row) => (
    <div className="min-w-0">
      <p className="font-medium wrap-anywhere">{who(r)}</p>
      {r.email && r.name && <p className="text-xs text-muted-foreground wrap-anywhere">{r.email}</p>}
      <p className="font-mono text-xs text-muted-foreground">{r.id.slice(0, 8)}</p>
    </div>
  );

  return (
    <>
      <ul className="grid gap-3 md:hidden" aria-label="Akun pembeli">
        {rows.map((r) => (
          <li key={r.id}>
            <Card className="py-4">
              <CardContent className="grid gap-3 px-4">
                <div className="flex items-start justify-between gap-3">
                  {identity(r)}
                  <Status status={r.status} />
                </div>
                <Stores row={r} />
                <p className="text-xs text-muted-foreground tabular-nums">
                  {num(r.savedOrders)} pesanan tersimpan · {num(r.liveSessions)} sesi aktif · dibuat {fmt.format(new Date(r.createdAt))}
                </p>
                {action(r, true)}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Card className="hidden py-0 md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Akun</TableHead>
              <TableHead>Toko terhubung</TableHead>
              <TableHead className="text-right">Pesanan tersimpan</TableHead>
              <TableHead>Dibuat</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-4"><span className="sr-only">Aksi</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="max-w-64 whitespace-normal pl-4 align-top">{identity(r)}</TableCell>
                <TableCell className="max-w-72 whitespace-normal align-top"><Stores row={r} /></TableCell>
                <TableCell className="text-right align-top tabular-nums">{num(r.savedOrders)}</TableCell>
                <TableCell className="align-top text-sm">
                  {fmt.format(new Date(r.createdAt))}
                  <div className="text-xs text-muted-foreground tabular-nums">{num(r.liveSessions)} sesi aktif</div>
                </TableCell>
                <TableCell className="align-top"><Status status={r.status} /></TableCell>
                <TableCell className="pr-4 text-right align-top">{action(r)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={!!target} onOpenChange={(o) => !o && !busy && setTarget(null)}>
        <DialogContent className="sm:max-w-md">
          {target && (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <DialogHeader>
                <DialogTitle>{suspending ? "Nonaktifkan akun pembeli?" : "Aktifkan akun lagi?"}</DialogTitle>
                <DialogDescription>
                  <b className="wrap-anywhere">{target.email ?? who(target)}</b>{" "}
                  {suspending
                    ? "tidak bisa masuk lagi dan semua sesinya dicabut. Pesanan dan data di toko tidak berubah, dan ia tetap bisa belanja tanpa akun."
                    : "bisa masuk lagi dengan Google. Pesanan yang pernah disimpan tetap ada."}
                </DialogDescription>
              </DialogHeader>
              {suspending && (
                <div className="grid gap-2">
                  <Label htmlFor="suspend-reason">Alasan</Label>
                  <Input id="suspend-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="mis. akun dipakai orang lain" aria-describedby="suspend-reason-help" autoComplete="off" />
                  <p id="suspend-reason-help" className="text-xs text-muted-foreground">Minimal {REASON_MIN} karakter, tercatat di Log Sistem. Jangan tulis email atau nomor HP pembeli.</p>
                </div>
              )}
              <DialogFooter>
                <DialogClose render={<Button type="button" variant="outline" disabled={busy}>Batal</Button>} />
                <Button type="submit" variant={suspending ? "destructive" : "default"} disabled={busy || (suspending && reason.trim().length < REASON_MIN)}>
                  {busy ? "Menyimpan…" : suspending ? "Nonaktifkan" : "Aktifkan"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
