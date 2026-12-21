"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { useCan } from "@/components/admin/permissions";
import { getReturnWindow, saveReturnWindow } from "@/lib/actions/retur";
import { RotateCcwIcon } from "lucide-react";

export function ReturCard() {
  const canWrite = useCan("settings:write");
  const [loaded, setLoaded] = React.useState(false);
  const [days, setDays] = React.useState("");
  const [pending, start] = useActionTransition();

  React.useEffect(() => {
    getReturnWindow().then((d) => {
      setDays(d === null ? "" : String(d));
      setLoaded(true);
    });
  }, []);

  const save = () =>
    start(async () => {
      const r = await saveReturnWindow({ days });
      if (!r.ok) {
        toast.error(r.error ?? "Gagal menyimpan.");
        return;
      }
      setDays(r.days === null ? "" : String(r.days));
      toast.success(r.days === null ? "Kebijakan retur dikosongkan. Pembeli tidak melihat apa pun soal retur." : "Kebijakan retur disimpan.");
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle><RotateCcwIcon aria-hidden />Kebijakan retur</CardTitle>
        <CardDescription>
          Berapa hari kerja setelah barang diterima toko Anda menerima pengajuan retur. Angka ini ditampilkan ke pembeli di akun TokoΦ mereka pada pesanan yang sudah dikirim.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        <Label htmlFor="retur-hari">Jendela retur (hari kerja)</Label>
        <Input
          id="retur-hari"
          className="max-w-40 tabular-nums"
          inputMode="numeric"
          placeholder="mis. 7"
          value={days}
          onChange={(e) => setDays(e.target.value)}
          disabled={!canWrite || !loaded}
        />
        <p className="text-xs text-muted-foreground">
          2–90 hari kerja (PP 80/2019 Pasal 69 ayat 1 menetapkan batas paling sedikit 2 hari kerja sejak barang diterima). Kosongkan bila toko tidak menjanjikan jendela retur: pembeli tidak akan melihat keterangan retur. Pastikan angka ini sesuai kebijakan toko Anda, karena pembeli akan membacanya sebagai janji. Tombol pengajuan retur/komplain di akun pembeli hanya muncul bila toko memiliki nomor WhatsApp di Profil Toko.
        </p>
      </CardContent>
      {canWrite && (
        <CardFooter className="justify-end">
          <Button onClick={save} disabled={pending || !loaded}>{pending ? "Menyimpan…" : "Simpan Perubahan"}</Button>
        </CardFooter>
      )}
    </Card>
  );
}
