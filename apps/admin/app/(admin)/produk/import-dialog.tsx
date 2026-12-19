"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@tokophi/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@tokophi/ui/dialog";
import { IDR, num } from "@tokophi/lib/format";
import { exportCsv } from "@/lib/csv";
import { importProducts } from "@/lib/actions/products";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, IMPORT_TEMPLATE_ROWS, parseImport, type ImportItem, type ImportParse } from "@/lib/product-import";

// CSV import, first version: one row = one product with a single default variant, always a draft.
// The preview below is UX; `importProducts` validates every row again and writes all of them in one
// transaction, so a file goes in completely or not at all.
export function ImportProductsDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [fileName, setFileName] = React.useState("");
  const [fileError, setFileError] = React.useState("");
  const [parsed, setParsed] = React.useState<ImportParse | null>(null);
  const [pending, startTransition] = useActionTransition();

  const reset = () => { setFileName(""); setFileError(""); setParsed(null); };
  const onOpenChange = (next: boolean) => { if (!pending) { setOpen(next); if (!next) reset(); } };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Clear the input so picking the SAME file again (after fixing it) fires `change` again.
    e.target.value = "";
    reset();
    if (!file) return;
    setFileName(file.name);
    if (file.size > IMPORT_MAX_BYTES) { setFileError(`File terlalu besar (maksimal ${IMPORT_MAX_BYTES / 1024} KB).`); return; }
    const result = parseImport(await file.text());
    if (result.fatal) setFileError(result.fatal);
    else setParsed(result);
  };

  const rows = parsed?.rows ?? [];
  const bad = rows.filter((r) => r.errors.length);
  const good = rows.filter((r) => r.item).map((r) => r.item as ImportItem);
  const canImport = good.length > 0 && bad.length === 0 && !pending;

  const submit = () =>
    startTransition(async () => {
      // A gate refusal (role, read-only store) is toasted by useActionTransition; the dialog stays open.
      const res = await importProducts(good);
      if (!res.ok) { toast.error(res.error); return; }
      toast.success(`${num(res.count)} produk diimpor sebagai draf`);
      setOpen(false);
      reset();
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline"><Upload /> Impor</Button>} />
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Impor produk dari CSV</DialogTitle>
          <DialogDescription>
            Satu baris menjadi satu produk dan masuk sebagai draf. Maksimal {IMPORT_MAX_ROWS} produk per file. Varian dan foto ditambahkan setelahnya lewat halaman produk.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-0 flex-1 basis-60 gap-1.5 text-sm">
            <span className="font-medium">File CSV produk</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={onFile}
              disabled={pending}
              className="block w-full max-w-full text-sm file:mr-3 file:h-9 file:cursor-pointer file:rounded-md file:border file:border-input file:bg-background file:px-3 file:text-sm file:font-medium max-md:file:h-11"
            />
            <span className="text-xs text-muted-foreground">Kolom mengikuti template; maksimal {IMPORT_MAX_BYTES / 1024} KB.</span>
          </label>
          <Button variant="outline" onClick={() => exportCsv("template-impor-produk.csv", IMPORT_TEMPLATE_ROWS)}>
            <Download /> Unduh template
          </Button>
        </div>

        {fileError ? (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {fileName ? `${fileName}: ` : ""}{fileError}
          </p>
        ) : null}

        {parsed ? (
          <div className="grid gap-3">
            <p className="text-sm tabular-nums" aria-live="polite">
              <span className="font-medium">{num(rows.length)} baris dibaca.</span>{" "}
              {bad.length
                ? `${num(bad.length)} baris perlu diperbaiki. Perbaiki di file, lalu pilih ulang filenya.`
                : `Semua siap diimpor sebagai draf.`}
            </p>

            {bad.length ? (
              <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto text-sm">
                {bad.map((r) => (
                  <li key={r.line} className="rounded-md bg-muted/50 px-3 py-2">
                    <span className="font-medium tabular-nums">Baris {r.line}</span>
                    {r.name ? <span className="text-muted-foreground"> · {r.name}</span> : null}
                    <ul className="mt-0.5 text-destructive">
                      {r.errors.map((err) => <li key={err}>{err}</li>)}
                    </ul>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="max-h-56 overflow-auto rounded-md bg-muted/50">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">Nama</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Harga</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Stok</th>
                      <th scope="col" className="px-3 py-2 font-medium">Kategori</th>
                    </tr>
                  </thead>
                  <tbody>
                    {good.map((item, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2">{item.name}</td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{IDR(item.price)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{num(item.stock)}</td>
                        <td className="px-3 py-2 text-muted-foreground">{item.category || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Batal</Button>
          <Button onClick={submit} disabled={!canImport}>
            <Upload aria-hidden />
            {pending ? "Mengimpor…" : good.length && !bad.length ? `Impor ${num(good.length)} produk` : "Impor"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
