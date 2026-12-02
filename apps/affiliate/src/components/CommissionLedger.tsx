import { IDR } from "@tokophi/lib/format";
import { Badge } from "@tokophi/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import type { Commission } from "../data/affiliate";
import { STATE_LABEL, dateId, stateText } from "../lib/view";

interface Props {
  rows: Commission[];
  showStore?: boolean;
  caption: string;
}

const storeLink = "inline-flex min-h-11 max-w-full items-center rounded-sm font-medium underline underline-offset-4 wrap-anywhere";

export default function CommissionLedger({ rows, showStore, caption }: Props) {
  return (
    <>
      <div className="hidden rounded-lg border md:block">
        <Table>
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Pesanan</TableHead>
              <TableHead scope="col">Tanggal (WIB)</TableHead>
              {showStore && <TableHead scope="col">Toko</TableHead>}
              <TableHead scope="col" className="text-right">Nilai barang</TableHead>
              <TableHead scope="col" className="text-right">Komisi</TableHead>
              <TableHead scope="col">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.affiliateId}-${row.orderNumber}`}>
                <TableCell className="whitespace-normal wrap-anywhere"><code>{row.orderNumber}</code></TableCell>
                <TableCell className="tabular-nums">{dateId(row.placedAt)}</TableCell>
                {showStore && <TableCell className="whitespace-normal"><a className={storeLink} href={`/toko/${row.affiliateId}`}>{row.storeName}</a></TableCell>}
                <TableCell className="text-right tabular-nums">{IDR(row.baseIdr)}</TableCell>
                <TableCell className="text-right tabular-nums"><strong>{IDR(row.commissionIdr)}</strong>{row.rateNote && <span className="block whitespace-normal text-xs text-muted-foreground">{row.rateNote}</span>}</TableCell>
                <TableCell><Badge variant={STATE_LABEL[row.state].tone}>{stateText(row)}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul aria-label={caption} className="divide-y rounded-lg border md:hidden" role="list">
        {rows.map((row) => (
          <li key={`${row.affiliateId}-${row.orderNumber}`} className="flex flex-col gap-2 p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <code className="font-semibold wrap-anywhere">{row.orderNumber}</code>
              <Badge variant={STATE_LABEL[row.state].tone}>{stateText(row)}</Badge>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">{dateId(row.placedAt)} WIB</span>
            {showStore && <a className={storeLink} href={`/toko/${row.affiliateId}`}>{row.storeName}</a>}
            <dl className="grid grid-cols-2 gap-2 tabular-nums">
              <div className="min-w-0"><dt className="text-xs text-muted-foreground">Nilai barang</dt><dd className="wrap-anywhere">{IDR(row.baseIdr)}</dd></div>
              <div className="min-w-0 text-right"><dt className="text-xs text-muted-foreground">Komisi</dt><dd className="wrap-anywhere"><strong>{IDR(row.commissionIdr)}</strong>{row.rateNote && <span className="block text-xs text-muted-foreground">{row.rateNote}</span>}</dd></div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
