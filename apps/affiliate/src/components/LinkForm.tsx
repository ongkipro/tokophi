import { useState } from "react";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { DEFAULT_PROMO_SOURCE, PROMO_SOURCES, buildAffiliateLink } from "@tokophi/lib/affiliate";
import type { LinkErrors } from "../data/report";
import { Glyph } from "./Glyph";

type Values = { store: string; name: string; source: string; path: string };
const field = "h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive pointer-coarse:h-11 pointer-coarse:text-base";

/** New tracking link: a plain form POST, with the finished link shown while typing. */
export default function LinkForm({ stores, values, errors }: {
  stores: { id: string; name: string; origin: string; code: string }[];
  values: Values;
  errors: LinkErrors;
}) {
  const [v, setV] = useState(values);
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((o) => ({ ...o, [k]: e.target.value }));
  const store = stores.find((s) => s.id === v.store);
  // A message is about the value that was sent: it goes away once the field changes.
  const bad = (k: keyof Values) => (v[k] === values[k] ? errors[k] : undefined);
  const err = (k: keyof Values) => bad(k) && <p id={`${k}-err`} className="text-sm text-destructive">{bad(k)}</p>;
  const aria = (k: keyof Values) => ({ id: k, name: k, "aria-invalid": !!bad(k), "aria-describedby": bad(k) ? `${k}-err` : undefined });
  return (
    <form method="post" noValidate className="flex flex-col gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="store">Toko</Label>
          <select {...aria("store")} value={v.store} onChange={set("store")} className={field}>
            {stores.length > 1 && <option value="">Pilih toko</option>}
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {err("store")}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="source">Dibagikan di</Label>
          <select {...aria("source")} value={v.source} onChange={set("source")} className={field}>
            <option value="">Pilih tempat</option>
            {PROMO_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            <option value={DEFAULT_PROMO_SOURCE}>Lainnya</option>
          </select>
          {err("source")}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <Label htmlFor="name">Nama promosi</Label>
        <Input {...aria("name")} value={v.name} onChange={set("name")} maxLength={40} autoComplete="off" placeholder="mis. Video review batik" className="pointer-coarse:h-11" />
        {err("name")}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <Label htmlFor="path">Halaman tujuan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
        <Input {...aria("path")} value={v.path} onChange={set("path")} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} placeholder="/produk/batik-parang atau tempel link dari toko" className="pointer-coarse:h-11" />
        {err("path") || <p className="text-xs text-muted-foreground">Kosongkan untuk beranda toko.</p>}
      </div>
      {store && (
        <div className="rounded-lg bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">Link Anda</p>
          <code className="text-sm wrap-anywhere">{buildAffiliateLink(store.origin, store.code, v.path, { source: v.source, campaign: v.name })}</code>
        </div>
      )}
      <Button type="submit" className="min-h-11 self-start"><Glyph name="link" />Buat link</Button>
    </form>
  );
}
