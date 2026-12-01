"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Badge } from "@tokophi/ui/badge";
import type { ProviderStatus } from "@/lib/data";
import { saveMengantarPartner, saveMengantarProductionOrigin } from "@/lib/actions";

// Mengantar Partner Business API (0116 / 0127 / SOM-9) — the PARTNER credential card.
// Every store ships via its own Mengantar seller account, registered by TokoΦ using this
// Partner credential. Owner-only forms are hidden from `admin` operators as a courtesy;
// `platformGate("owner")` inside the server action is the boundary.

type Env = "sandbox" | "production";

const SOURCE_LABEL: Record<"db" | "env" | "none", string> = {
  db: "tersimpan",
  env: "env (cadangan)",
  none: "tidak ada",
};

function PartnerForm({ env, encryptionAvailable }: { env: Env; encryptionAvailable: boolean }) {
  const router = useRouter();
  const [partnerId, setPartnerId] = useState("");
  const [secret, setSecret] = useState("");
  const [saving, startSave] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const save = () =>
    startSave(async () => {
      const r = await saveMengantarPartner(env, partnerId, secret);
      setResult(r);
      if (r.ok) {
        setSecret("");
        toast.success(r.message);
        router.refresh();
      } else toast.error(r.message);
    });
  const disabled = !encryptionAvailable || saving;
  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="min-w-0 basis-40">
        <Label htmlFor={`mg-partner-id-${env}`} className="sr-only">Partner ID {env}</Label>
        <Input id={`mg-partner-id-${env}`} autoComplete="off" spellCheck={false} placeholder="Partner ID" value={partnerId} onChange={(e) => setPartnerId(e.target.value)} disabled={disabled} />
      </div>
      <div className="min-w-0 flex-1 basis-56">
        <Label htmlFor={`mg-partner-secret-${env}`} className="sr-only">Partner secret (partner key) {env}</Label>
        <Input
          id={`mg-partner-secret-${env}`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={encryptionAvailable ? "Partner secret / partner key" : "INTEGRATION_TOKEN_KEY belum diset — tidak bisa disimpan"}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          disabled={disabled}
        />
      </div>
      <Button type="submit" size="sm" disabled={disabled || !partnerId.trim() || !secret.trim()}>
        {saving ? "Menguji & menyimpan…" : "Uji & simpan"}
      </Button>
      {result && !result.ok && <p className="basis-full text-xs text-red-600 dark:text-red-400">✕ {result.message}</p>}
    </form>
  );
}

// 0127: the production Partner API origin, typed in by the owner once Mengantar issues it.
function ProductionOriginForm({ stored }: { stored: string | null }) {
  const router = useRouter();
  const [origin, setOrigin] = useState(stored ?? "");
  const [saving, startSave] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const save = () =>
    startSave(async () => {
      const r = await saveMengantarProductionOrigin(origin);
      setResult(r);
      if (r.ok) {
        toast.success(r.message);
        router.refresh();
      } else toast.error(r.message);
    });
  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="min-w-0 flex-1 basis-64">
        <Label htmlFor="mg-partner-origin-production" className="text-xs text-muted-foreground">
          Origin Partner API production (dari Mengantar)
        </Label>
        <Input
          id="mg-partner-origin-production"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://….mengantar.com"
          value={origin}
          onChange={(e) => setOrigin(e.target.value)}
          disabled={saving}
        />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={saving || origin.trim() === (stored ?? "")}>
        {saving ? "Menyimpan…" : !origin.trim() && stored ? "Kosongkan" : "Simpan origin"}
      </Button>
      {result && !result.ok && <p className="basis-full text-xs text-red-600 dark:text-red-400">✕ {result.message}</p>}
    </form>
  );
}

export function MengantarKeys({ status, canEdit, encryptionAvailable }: { status: ProviderStatus["mengantar"]; canEdit: boolean; encryptionAvailable: boolean }) {
  return (
    <div className="mb-3 space-y-2" data-provider-keys="mengantar">
      <p className="text-xs text-muted-foreground">
        Mengantar Partner Business API — kredensial <b>Partner</b> per lingkungan. Dengan kredensial ini TokoΦ membuatkan akun Mengantar untuk
        setiap toko (email pemilik toko); ongkir dan booking (prepaid maupun COD) memakai kunci akun toko itu sendiri, dibayar dari saldo
        Mengantar toko. Lingkungan aktif: <b>{status.env}</b> (env MENGANTAR_ENV). Tersimpan terenkripsi, menang atas env container.{" "}
        <Link href="/pengiriman" className="font-medium text-primary underline-offset-2 hover:underline">
          Lihat kesiapan &amp; akun Mengantar tiap toko →
        </Link>
      </p>
      {!status.ready && status.why && (
        <p className="text-xs text-amber-700 dark:text-amber-400" data-mg-not-ready>
          Belum siap: {status.why}
        </p>
      )}
      {(["sandbox", "production"] as const).map((env) => {
        const slot = status.slots[env];
        return (
          <div key={env} className="rounded-lg border bg-background p-3" data-key-slot={`mengantar:partner:${env}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <KeyRound className="size-4 shrink-0 text-muted-foreground" />
                <span className="font-medium">Partner {env}</span>
                {status.env === env && <Badge variant="secondary" className="border-transparent bg-primary/12 text-primary">aktif</Badge>}
                <Badge variant="secondary" className="border-transparent bg-muted text-muted-foreground">{SOURCE_LABEL[slot.source]}</Badge>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{slot.partnerId ?? "—"}</code>
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs tabular-nums">{slot.secretMasked}</code>
              </div>
            </div>
            {!slot.originKnown && (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                Origin Partner API {env} belum diisi — pendaftaran akun toko di {env} belum bisa jalan.
              </p>
            )}
            {env === "production" && !status.productionOrigin.fixed && (
              <>
                {status.productionOrigin.stored && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Origin tersimpan: <code className="rounded bg-muted px-1 font-mono">{status.productionOrigin.stored}</code>
                  </p>
                )}
                {canEdit && <ProductionOriginForm stored={status.productionOrigin.stored} />}
              </>
            )}
            {canEdit && <PartnerForm env={env} encryptionAvailable={encryptionAvailable} />}
          </div>
        );
      })}
    </div>
  );
}
