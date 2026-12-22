import { IDR } from "@tokophi/lib/format";
import { BoardGroup } from "@tokophi/ui/admin/board-group";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import type { Commission } from "../data/affiliate";
import { dateId, stateText } from "../lib/view";
import { COMMISSION_STATE_META, COMMISSION_STATE_ORDER } from "./status-meta";

interface Props {
  rows: Commission[];
  showStore?: boolean;
  caption: string;
  /** One board group per commission state. The caller sets it only when `rows` is the WHOLE set
   *  (a single ledger page), so a group's count and total are the state's real count and total. */
  grouped?: boolean;
}

const storeLink = "inline-flex min-h-11 max-w-full items-center rounded-sm font-medium underline underline-offset-4 wrap-anywhere hover:text-primary";

function State({ row }: { row: Commission }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusCell tone={COMMISSION_STATE_META[row.state].tone}>{stateText(row)}</StatusCell>
      {row.state === "dibayar" && row.paidNote && (
        <span className="text-xs text-muted-foreground wrap-anywhere">Catatan: {row.paidNote}</span>
      )}
    </div>
  );
}

const sourceLabel = (source: string) => (source === "kode" ? "Kode" : "Link");

function Rows({ rows, showStore, caption }: Omit<Props, "grouped">) {
  return (
    <>
      <div className="hidden md:block">
        <Table className="table-fixed">
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-[16%] pl-4">Pesanan</TableHead>
              <TableHead scope="col" className="w-[15%]">Tanggal (WIB)</TableHead>
              {showStore && <TableHead scope="col">Toko</TableHead>}
              <TableHead scope="col" className="w-[15%] text-right">Nilai barang</TableHead>
              <TableHead scope="col" className="w-[17%] text-right">Komisi</TableHead>
              <TableHead scope="col" className="w-56 pr-4 pl-6">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.affiliateId}-${row.orderNumber}`}>
                <TableCell className="pl-4 whitespace-normal wrap-anywhere">
                  <code>{row.orderNumber}</code>
                  <span className="block text-xs text-muted-foreground">{sourceLabel(row.source)}</span>
                </TableCell>
                <TableCell className="tabular-nums">{dateId(row.placedAt)}</TableCell>
                {showStore && <TableCell className="whitespace-normal"><a className={storeLink} href={`/toko/${row.affiliateId}`}>{row.storeName}</a></TableCell>}
                <TableCell className="text-right tabular-nums">{IDR(row.baseIdr)}</TableCell>
                <TableCell className="text-right tabular-nums"><strong>{IDR(row.commissionIdr)}</strong>{row.rateNote && <span className="block whitespace-normal text-xs text-muted-foreground">{row.rateNote}</span>}</TableCell>
                <TableCell className="pr-4 pl-6"><State row={row} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul aria-label={caption} className="flex flex-col gap-2 p-2 md:hidden" role="list">
        {rows.map((row) => (
          <li key={`${row.affiliateId}-${row.orderNumber}`} className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <code className="font-semibold wrap-anywhere">{row.orderNumber}</code>
              <State row={row} />
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">{dateId(row.placedAt)} WIB · {sourceLabel(row.source)}</span>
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

export default function CommissionLedger({ rows, showStore, caption, grouped }: Props) {
  if (!grouped) return <div className="rounded-lg bg-card md:px-1 md:pb-2"><Rows rows={rows} showStore={showStore} caption={caption} /></div>;
  return (
    <div className="flex flex-col gap-3">
      {COMMISSION_STATE_ORDER.map((state) => {
        const own = rows.filter((r) => r.state === state);
        if (own.length === 0) return null;
        const { label, tone } = COMMISSION_STATE_META[state];
        // A cancelled commission is not money owed, so its group carries no total.
        return (
          <BoardGroup key={state} tone={tone} title={label} count={own.length} summary={state === "batal" ? undefined : IDR(own.reduce((s, r) => s + r.commissionIdr, 0))}>
            <Rows rows={own} showStore={showStore} caption={`${caption}: ${label}`} />
          </BoardGroup>
        );
      })}
    </div>
  );
}
