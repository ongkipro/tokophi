import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@tokophi/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import { cn } from "@tokophi/ui/lib/utils";
import { Glyph } from "./Glyph";

export type LinkItem = {
  key: string;
  /** null = a store's main link: it cannot be archived. */
  linkId: string | null;
  name: string;
  note: string;
  storeName: string;
  url: string;
  shareUrl: string;
  archived: boolean;
  /** false = the programme is not active, so the link credits nobody. */
  live: boolean;
  clicks: string;
  orders: string;
  commission: string;
};

/** Every tracking link with its results, and the three things to do with one: copy, share, archive. */
export default function LinkBoard({ items, showStore }: { items: LinkItem[]; showStore: boolean }) {
  const [copied, setCopied] = useState<{ key: string; ok: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(item: LinkItem) {
    clearTimeout(timer.current);
    let ok = true;
    try {
      await navigator.clipboard.writeText(item.url);
    } catch {
      ok = false;
    }
    setCopied({ key: item.key, ok });
    timer.current = setTimeout(() => setCopied(null), 4000);
  }

  const actions = (x: LinkItem) => (
    <div className="flex flex-wrap items-center gap-1 md:justify-end">
      {x.live && !x.archived && (
        <>
          <Button type="button" variant="secondary" size="sm" className="pointer-coarse:min-h-11" aria-label={`Salin link ${x.name} ${x.storeName}`} onClick={() => copy(x)}>
            <Glyph name="copy" />{copied?.key === x.key && copied.ok ? "Disalin" : "Salin"}
          </Button>
          <a className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "pointer-coarse:min-h-11")} href={x.shareUrl} target="_blank" rel="noopener noreferrer" aria-label={`Bagikan ${x.name} ke WhatsApp`}>
            <Glyph name="message" />WhatsApp
          </a>
        </>
      )}
      {x.linkId && (
        <form method="post">
          <input type="hidden" name="id" value={x.linkId} />
          <input type="hidden" name="arsip" value={x.archived ? "0" : "1"} />
          <Button type="submit" variant="ghost" size="sm" className="pointer-coarse:min-h-11" aria-label={`${x.archived ? "Aktifkan lagi" : "Arsipkan"} ${x.name}`}>
            <Glyph name={x.archived ? "archive-restore" : "archive"} />{x.archived ? "Aktifkan lagi" : "Arsipkan"}
          </Button>
        </form>
      )}
    </div>
  );
  const manual = (x: LinkItem) =>
    copied?.key === x.key && !copied.ok && <span className="mt-1 block text-xs wrap-anywhere">Browser menolak menyalin. Salin manual: <code>{x.url}</code></span>;
  const title = (x: LinkItem) => (
    <>
      <span className="font-medium wrap-anywhere">{x.name}</span>
      <span className="block text-xs text-muted-foreground wrap-anywhere">{x.note}{showStore && <span className="md:hidden"> · {x.storeName}</span>}</span>
      {manual(x)}
    </>
  );

  return (
    <>
      <p role="status" className="sr-only">{copied ? (copied.ok ? "Link disalin." : "Link tidak bisa disalin otomatis.") : ""}</p>
      <div className="hidden rounded-lg bg-card p-2 md:block">
        <Table>
          <TableCaption className="sr-only">Link promosi dan hasilnya</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Link</TableHead>
              {showStore && <TableHead scope="col">Toko</TableHead>}
              <TableHead scope="col" className="text-right">Klik</TableHead>
              <TableHead scope="col" className="text-right">Pesanan</TableHead>
              <TableHead scope="col" className="text-right">Komisi</TableHead>
              <TableHead scope="col"><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((x) => (
              <TableRow key={x.key}>
                <TableCell className="whitespace-normal">{title(x)}</TableCell>
                {showStore && <TableCell className="whitespace-normal wrap-anywhere">{x.storeName}</TableCell>}
                <TableCell className="text-right tabular-nums">{x.clicks}</TableCell>
                <TableCell className="text-right tabular-nums">{x.orders}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{x.commission}</TableCell>
                <TableCell>{actions(x)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul role="list" aria-label="Link promosi dan hasilnya" className="flex flex-col gap-2 md:hidden">
        {items.map((x) => (
          <li key={x.key} className="flex flex-col gap-3 rounded-lg bg-card p-4 text-sm">
            <div>{title(x)}</div>
            <dl className="grid grid-cols-3 gap-2 tabular-nums">
              <div><dt className="text-xs text-muted-foreground">Klik</dt><dd>{x.clicks}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Pesanan</dt><dd>{x.orders}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Komisi</dt><dd className="font-medium">{x.commission}</dd></div>
            </dl>
            {actions(x)}
          </li>
        ))}
      </ul>
    </>
  );
}
