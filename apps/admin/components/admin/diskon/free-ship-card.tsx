"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Switch } from "@tokophi/ui/switch";
import { Loader2, Save, TruckIcon } from "lucide-react";
import { IDR } from "@tokophi/lib/format";
import { useCan } from "@/components/admin/permissions";
import { getFreeShip, setFreeShip } from "@/lib/actions/shipping";

/**
 * Gratis ongkir otomatis — a PROMOTION, so it lives on Diskon (SHIP-CONFIG-1204), not in shipping
 * settings where sellers did not look for it. Same columns and actions as before
 * (`store_settings.free_ship_enabled/min_idr`, `getFreeShip`/`setFreeShip`); only its home moved.
 */
export function FreeShipCard() {
  const canWrite = useCan("settings:write");
  const [loaded, setLoaded] = React.useState(false);
  const [on, setOn] = React.useState(false);
  const [min, setMin] = React.useState("");
  const [saving, start] = useActionTransition();

  React.useEffect(() => {
    getFreeShip().then((fs) => {
      setOn(fs.enabled);
      setMin(fs.minIdr ? String(fs.minIdr) : "");
      setLoaded(true);
    });
  }, []);

  const minIdr = Number(min || 0);
  const save = () =>
    start(async () => {
      const r = await setFreeShip({ enabled: on, minIdr });
      if (r.ok) toast.success(on ? "Gratis ongkir otomatis aktif." : "Gratis ongkir otomatis dimatikan.");
      else toast.error("Gagal menyimpan.");
    });

  return (
    <Card className="mb-5">
      <CardHeader>
        <CardTitle><TruckIcon aria-hidden />Gratis ongkir otomatis</CardTitle>
        <CardDescription>Ongkir jadi Rp0 di checkout saat belanja mencapai batas, tanpa kode voucher.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-4">
        <div className="flex min-h-11 items-center gap-3">
          <Switch id="free-ship-on" checked={on} onCheckedChange={setOn} disabled={!loaded || !canWrite} />
          <label htmlFor="free-ship-on" className="text-sm font-medium">Aktif</label>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="free-ship-min" className="text-sm font-medium">Minimum belanja <span className="font-normal text-muted-foreground">(opsional)</span></label>
          <div className="relative w-44">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
            <Input
              id="free-ship-min"
              inputMode="numeric"
              autoComplete="off"
              aria-describedby="free-ship-hint"
              value={min}
              onChange={(e) => setMin(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="0"
              className="pl-8 tabular-nums"
              disabled={!loaded || !canWrite || !on}
            />
          </div>
        </div>
        <p id="free-ship-hint" className="min-h-11 flex-1 basis-56 content-center text-xs text-muted-foreground tabular-nums">
          {!on ? "Mati — ongkir dihitung normal." : minIdr > 0 ? `Belanja mulai ${IDR(minIdr)} dapat gratis ongkir.` : "Semua pesanan dapat gratis ongkir."}
        </p>
        {canWrite && (
          <Button onClick={save} disabled={!loaded || saving}>
            {saving ? <Loader2 aria-hidden className="animate-spin" /> : <Save aria-hidden />}
            {saving ? "Menyimpan…" : "Simpan"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
