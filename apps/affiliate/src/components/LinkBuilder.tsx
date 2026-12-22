import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { buildAffiliateLink } from "../lib/nav";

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
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inputId = useId();
  const outId = useId();
  useEffect(() => () => clearTimeout(timer.current), []);

  const link = buildAffiliateLink(baseOrigin, code, pathInput);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(link);
      setStatus("Link produk disalin.");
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
        <Label htmlFor={inputId}>Buat link produk / halaman</Label>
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
          Tempel path produk atau promo dari toko ini untuk langsung membuat link dengan kode Anda.
        </p>
      </div>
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
