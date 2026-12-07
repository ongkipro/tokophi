"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { SHIPPING_SERVICE } from "@tokophi/lib/provider-label";
import { toast } from "sonner";
import { ChevronDown, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Switch } from "@tokophi/ui/switch";
import { cn } from "@tokophi/ui/lib/utils";
import { useCan } from "@/components/admin/permissions";
import {
  getPlatformServices,
  getStoreServices,
  saveStoreServices,
  getCodEnabled,
  setCodEnabled,
  getStoreCodCouriers,
  saveStoreCodCouriers,
  type PlatformService,
} from "@/lib/actions/shipping";
import { courierName } from "@tokophi/lib/couriers";
import { COD_FEE_DISPLAY } from "@tokophi/lib/order-finance";
import { getShippingViaMengantar } from "@/lib/actions/mengantar";

// KiriminAja's own speed classes (the `group` on every rate). Grouping the page by them — rather
// than by courier — is what makes it read like a shipping menu instead of a vendor list: a seller
// thinks "I want next-day", not "I want JNE".
// Only the classes Mengantar SELLS (shipping-quote.ts MG_SELLABLE_KA_GROUPS). Same Day / Next Day /
// Kargo rows still exist in platform_couriers but can never reach checkout, so they are not offered
// here — a switch that changes nothing is a dead control (SHIP-CONFIG-1204).
const GROUPS: { key: string; label: string; desc: string }[] = [
  { key: "regular", label: "Reguler", desc: "Layanan standar, 1–3 hari tergantung tujuan." },
  { key: "economy", label: "Hemat", desc: "Ongkir termurah, waktu tempuh lebih lama." },
];
const SELLABLE = new Set(GROUPS.map((g) => g.key));

const key = (s: { courier: string; type: string }) => `${s.courier}:${s.type}`;

export function JasaKirimCard() {
  const canWrite = useCan("settings:write");
  const [loading, setLoading] = React.useState(true);
  const [saving, start] = useActionTransition();

  const [services, setServices] = React.useState<PlatformService[]>([]);
  const [on, setOn] = React.useState<Record<string, boolean>>({});
  const [cod, setCod] = React.useState(false);
  const [codCourierOn, setCodCourierOn] = React.useState<Record<string, boolean>>({ spx: true });
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  const [viaMengantar, setViaMengantar] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      const [all, mine, codOn, savedCodCouriers, mg] = await Promise.all([
        getPlatformServices(),
        getStoreServices(),
        getCodEnabled(),
        getStoreCodCouriers().catch(() => ["spx"]),
        getShippingViaMengantar().catch(() => false),
      ]);
      if (!alive) return;
      const platform = all.filter((p) => SELLABLE.has(p.group));
      setViaMengantar(mg);
      setServices(platform);
      // First visit (nothing saved yet) → default every platform service ON, so a new store can
      // sell immediately instead of silently having zero shipping options at checkout.
      const picked = mine.length
        ? Object.fromEntries(mine.map((m) => [key(m), true]))
        : Object.fromEntries(platform.map((p) => [key(p), true]));
      setOn(picked);
      setCod(codOn);
      setCodCourierOn(Object.fromEntries(savedCodCouriers.map((c) => [c.toLowerCase(), true])));
      setOpen(Object.fromEntries(GROUPS.map((g) => [g.key, true])));
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const platformCouriers = React.useMemo(
    () => [...new Set(services.map((s) => s.courier.toLowerCase()))].sort(),
    [services],
  );
  const codCouriers = platformCouriers.filter((c) => codCourierOn[c]).map((c) => courierName(c));

  const save = () =>
    start(async () => {
      const picked = services.filter((s) => on[key(s)]).map((s) => ({ courier: s.courier, type: s.type }));
      if (!picked.length) {
        toast.error("Pilih minimal satu layanan — tanpa itu pembeli tidak bisa checkout.");
        return;
      }
      const pickedCodCouriers = platformCouriers.filter((c) => codCourierOn[c]);
      const [a, b, c] = await Promise.all([
        saveStoreServices(picked),
        setCodEnabled(cod),
        saveStoreCodCouriers(pickedCodCouriers),
      ]);
      if (a.ok && b.ok && c.ok) toast.success("Pengiriman disimpan.");
      else toast.error(a.error ?? b.error ?? c.error ?? "Gagal menyimpan.");
    });

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Memuat layanan dari {SHIPPING_SERVICE}…
        </CardContent>
      </Card>
    );
  }

  if (!services.length) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Belum ada layanan kirim yang diaktifkan platform. Hubungi TokoΦ.
        </CardContent>
      </Card>
    );
  }

  const activeServices = services.filter((s) => on[key(s)]).length;

  return (
    <div className="space-y-5">
      {/* ② Layanan kirim — the services the buyer may pick at checkout. */}
      <Card>
        <CardHeader>
          <CardTitle>
            <StepNo n={2} /> Layanan kirim
          </CardTitle>
          <CardDescription className="tabular-nums">
            {activeServices} dari {services.length} layanan ditawarkan di checkout. Ongkir dihitung dari alamat gudang ke kecamatan pembeli.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {GROUPS.map((g) => {
            const list = services.filter((s) => s.group === g.key);
            if (!list.length) return null;
            const activeCount = list.filter((s) => on[key(s)]).length;
            const isOpen = open[g.key];
            return (
              <div key={g.key} className="rounded-lg border">
                <button
                  type="button"
                  aria-expanded={!!isOpen}
                  onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))}
                  className="flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="min-w-0">
                    <span className="text-sm font-medium">{g.label}</span>{" "}
                    <span className="text-xs text-muted-foreground tabular-nums">· {activeCount}/{list.length} aktif · {g.desc}</span>
                  </span>
                  <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                </button>
                {isOpen && (
                  <ul className="divide-y border-t">
                    {list.map((s) => {
                      const k = key(s);
                      return (
                        <li key={k} className="flex min-h-12 items-center justify-between gap-3 px-3">
                          <label htmlFor={`svc-${k}`} className="min-w-0 text-sm">
                            <span className="font-medium">{courierName(s.courier)}</span>{" "}
                            <span className="text-muted-foreground">{s.name}</span>
                          </label>
                          <Switch id={`svc-${k}`} checked={!!on[k]} onCheckedChange={(v) => setOn((o) => ({ ...o, [k]: v }))} disabled={!canWrite} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* ③ COD — the store's switch + which couriers may collect cash. Locked with one sentence when the
          store is not shipping through its own Mengantar account (COD settles into that account). */}
      <Card>
        <CardHeader>
          <CardTitle>
            <StepNo n={3} /> Bayar di tempat (COD)
          </CardTitle>
          <CardDescription>
            Pembeli membayar tunai ke kurir. Uangnya, termasuk biaya COD {COD_FEE_DISPLAY.pct} yang dibayar pembeli, masuk ke saldo akun Mengantar toko.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!viaMengantar && (
            <p data-cod-locked className="rounded-lg border border-warning/30 bg-warning/[0.06] px-3 py-2.5 text-sm">
              COD belum berlaku di checkout karena akun Mengantar toko belum terhubung. Lihat kartu Akun Mengantar di bawah.
            </p>
          )}
          <div className="flex min-h-12 items-center justify-between gap-3 rounded-lg border px-3">
            <label htmlFor="cod-enabled" className="min-w-0 text-sm">
              <span className="font-medium">Terima COD</span>
              {cod && (
                <span className="block text-xs text-muted-foreground">
                  {codCouriers.length ? `Lewat ${codCouriers.join(", ")}.` : "Pilih minimal satu kurir COD."}
                </span>
              )}
            </label>
            <Switch id="cod-enabled" checked={cod} onCheckedChange={setCod} disabled={!canWrite || !platformCouriers.length || (!viaMengantar && !cod)} />
          </div>
          {cod && platformCouriers.length > 0 && (
            <fieldset className="rounded-lg border">
              <legend className="sr-only">Kurir yang boleh menagih COD</legend>
              <p className="border-b px-3 py-2 text-xs text-muted-foreground">
                Kurir yang boleh menagih COD. Di rute yang tidak dilayani kurirnya, pilihan COD tidak muncul di checkout.
              </p>
              <ul className="divide-y">
                {platformCouriers.map((c) => (
                  <li key={c} data-cod-courier={c} className="flex min-h-12 items-center justify-between gap-3 px-3">
                    <label htmlFor={`cod-courier-${c}`} className="text-sm font-medium">{courierName(c)}</label>
                    <Switch
                      id={`cod-courier-${c}`}
                      checked={!!codCourierOn[c]}
                      onCheckedChange={(v) => setCodCourierOn((prev) => ({ ...prev, [c]: v }))}
                      disabled={!canWrite}
                    />
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          {canWrite && (
            <div className="flex justify-end pt-1">
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" />} Simpan layanan & COD
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** The step number in the Pengiriman flow (1 Alamat gudang · 2 Layanan kirim · 3 COD). */
export function StepNo({ n }: { n: number }) {
  return (
    <span aria-hidden className="mr-2 inline-flex size-6 items-center justify-center rounded-full border text-xs font-semibold tabular-nums text-muted-foreground">
      {n}
    </span>
  );
}
