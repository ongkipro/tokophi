import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { PROMO_SOURCES, buildAffiliateLink } from "@tokophi/lib/affiliate";

/** Interactive custom product/promo link generator for `/toko/[id]`. `children` carries the Astro `<Icon>` slot. */
export default function LinkBuilder({
  baseOrigin,
  code,
  children,
}: {
  baseOrigin: string;
  code: string;
  children?: React.ReactNode;
}) {
  const [pathInput, setPathInput] = useState("");
  const [source, setSource] = useState("");
  const [campaign, setCampaign] = useState("");
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inputId = useId();
  const sourceId = useId();
  const campaignId = useId();
  const outId = useId();
  useEffect(() => () => clearTimeout(timer.current), []);

  const link = buildAffiliateLink(baseOrigin, code, pathInput, { source, campaign });

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(link);
      setStatus("Link promosi disalin.");
    } catch {
      const el = document.getElementById(outId);
      if (el) window.getSelection()?.selectAllChildren(el);
      setStatus("Salin link yang dipilih secara manual.");
    }
    timer.current = setTimeout(() => setStatus(""), 4000);
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-muted/50 p-3 sm:p-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={inputId}>Buat link promosi</Label>
        <Input
          id={inputId}
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          placeholder="mis. /produk/batik-parang atau tempel link halaman toko"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="h-11 bg-card text-base md:h-9 md:text-sm"
        />
        <p className="text-xs text-muted-foreground">
          Tempel alamat produk atau promo dari toko ini. Kosongkan untuk beranda toko.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={sourceId}>Dibagikan di</Label>
          <select
            id={sourceId}
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="h-11 w-full rounded-md border border-input bg-card px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9 md:text-sm"
          >
            <option value="">Tidak ditentukan</option>
            {PROMO_SOURCES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={campaignId}>Nama promosi (opsional)</Label>
          <Input
            id={campaignId}
            value={campaign}
            onChange={(e) => setCampaign(e.target.value)}
            maxLength={40}
            placeholder="mis. video review batik"
            className="h-11 bg-card text-base md:h-9 md:text-sm"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Tempat dan nama promosi ikut tercatat di pesanan, jadi Anda tahu promosi mana yang menghasilkan. Seller juga melihatnya.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <code id={outId} className="min-w-0 flex-1 text-sm wrap-anywhere">
          {link}
        </code>
        <Button type="button" variant="outline" className="min-h-11 shrink-0 bg-card sm:min-h-9" onClick={copy}>
          {children}
          Salin link
        </Button>
      </div>
      <p role="status" className="empty:sr-only text-xs text-muted-foreground">
        {status}
      </p>
    </div>
  );
}
