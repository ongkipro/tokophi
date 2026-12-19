"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Switch } from "@tokophi/ui/switch";
import { Checkbox } from "@tokophi/ui/checkbox";
import { Label } from "@tokophi/ui/label";
import { Input } from "@tokophi/ui/input";
import { IDR } from "@tokophi/lib/format";
import { COD_FEE_DISPLAY } from "@tokophi/lib/order-finance";
import type { CourierRow, PlatformCodState, ProviderStatus } from "@/lib/data";
import { saveCouriers, savePlatformCod } from "@/lib/actions";
import { refused } from "@/lib/refused";
import { MengantarKeys } from "../pengaturan/mengantar-panel";

/**
 * Super Admin → Pengiriman → "Kurir & COD" (SHIP-CONFIG-1204): the platform's two shipping decisions on
 * one screen, each with its own Simpan.
 *   1. Which couriers Mengantar may offer to every store (`platform_couriers.enabled`).
 *   2. The platform COD policy (`platform_cod`): on/off, the cap, the provinces. It used to be a switch in
 *      "Pembayaran langganan" with no editor for the cap or provinces at all.
 * WHICH courier a store lets collect COD is the SELLER's choice (`store_settings.cod_couriers`), and
 * whether a route supports COD is Mengantar's live answer — neither is set here.
 */
export function KurirCod({
  couriers: initialCouriers,
  cod: initialCod,
  providers,
  isOwner,
}: {
  couriers: CourierRow[];
  cod: PlatformCodState;
  providers: ProviderStatus;
  isOwner: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [couriers, setCouriers] = useState(initialCouriers);
  const [codOn, setCodOn] = useState(initialCod.enabled);
  const [cap, setCap] = useState(String(initialCod.maxAmountIdr || ""));
  const [provinces, setProvinces] = useState<Set<string>>(new Set(initialCod.provinces));

  const save = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) =>
    startTransition(async () => {
      const r = await fn();
      const no = refused(r);
      if (no) return void toast.error(no);
      toast.success(ok);
      router.refresh();
    });

  const capNumber = Number(cap.replace(/\D/g, ""));
  const activeCount = couriers.filter((c) => c.on).length;

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Kurir</CardTitle>
          <CardDescription className="tabular-nums">{activeCount} dari {couriers.length} kurir ditawarkan ke semua toko.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <MengantarKeys status={providers.mengantar} canEdit={isOwner} encryptionAvailable={providers.encryptionAvailable} />
          <ul className="space-y-1">
            {couriers.map((c) => (
              <li key={c.key} className="flex min-h-12 items-center justify-between gap-3 rounded-lg bg-muted/50 px-3">
                <Label htmlFor={`ku-${c.key}`} className="font-medium">{c.name}</Label>
                <Switch
                  id={`ku-${c.key}`}
                  checked={c.on}
                  onCheckedChange={(v) => setCouriers((prev) => prev.map((x) => (x.key === c.key ? { ...x, on: v } : x)))}
                />
              </li>
            ))}
          </ul>
          <div className="flex justify-end">
            <Button disabled={pending} onClick={() => save(() => saveCouriers(couriers.map((c) => ({ key: c.key, on: c.on }))), "Kurir disimpan.")}>
              Simpan kurir
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>COD (bayar di tempat)</CardTitle>
          <CardDescription>
            Berlaku untuk semua toko yang menyalakan COD. Biaya COD {COD_FEE_DISPLAY.pct} termasuk PPN (min. {IDR(COD_FEE_DISPLAY.minIdr)}), dibayar pembeli.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex min-h-12 items-center justify-between gap-3 rounded-lg bg-muted/50 px-3">
            <Label htmlFor="cod-platform" className="font-medium">COD tersedia di platform</Label>
            <Switch id="cod-platform" checked={codOn} onCheckedChange={setCodOn} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cod-cap">Batas total pesanan</Label>
            <Input
              id="cod-cap"
              inputMode="numeric"
              value={cap}
              onChange={(e) => setCap(e.target.value.replace(/[^\d.]/g, ""))}
              disabled={!codOn}
              className="max-w-48 tabular-nums"
            />
            <p className="text-xs text-muted-foreground tabular-nums">
              {capNumber > 0 ? `${IDR(capNumber)} — ` : ""}dihitung dari total yang dibayar pembeli, termasuk ongkir dan biaya COD.
            </p>
          </div>

          <fieldset className="space-y-2" disabled={!codOn}>
            <legend className="text-sm font-medium tabular-nums">Provinsi tujuan ({provinces.size})</legend>
            <div className="grid max-h-72 grid-cols-1 gap-1 overflow-y-auto rounded-lg bg-muted/50 p-2 sm:grid-cols-2">
              {initialCod.allProvinces.map((p) => (
                <label key={p} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-muted">
                  <Checkbox
                    checked={provinces.has(p)}
                    onCheckedChange={(v) =>
                      setProvinces((prev) => {
                        const next = new Set(prev);
                        if (v) next.add(p);
                        else next.delete(p);
                        return next;
                      })
                    }
                  />
                  {p}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex justify-end">
            <Button
              disabled={pending}
              onClick={() => save(() => savePlatformCod({ enabled: codOn, maxAmountIdr: capNumber, provinces: [...provinces] }), "Pengaturan COD disimpan.")}
            >
              Simpan COD
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
