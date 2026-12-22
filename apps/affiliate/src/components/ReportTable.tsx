import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";

export type ReportRow = { key: string; label: string; note?: string; href?: string; cells: string[] };

/** One dimension on the left, figures on the right, one totals row. Phones get the same rows as cards. */
export function ReportTable({ caption, head, columns, rows, total }: {
  caption: string;
  head: string;
  columns: string[];
  rows: ReportRow[];
  total: string[];
}) {
  const label = (r: ReportRow) => (
    <>
      {r.href ? <a href={r.href} className="font-medium underline-offset-4 wrap-anywhere hover:text-primary hover:underline">{r.label}</a> : <span className="font-medium wrap-anywhere">{r.label}</span>}
      {r.note && <span className="block text-xs text-muted-foreground wrap-anywhere">{r.note}</span>}
    </>
  );
  const card = (key: string, title: React.ReactNode, cells: string[]) => (
    <li key={key} className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 text-sm">
      <div>{title}</div>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2 tabular-nums">
        {columns.map((c, i) => <div key={c}><dt className="text-xs text-muted-foreground">{c}</dt><dd className="wrap-anywhere">{cells[i]}</dd></div>)}
      </dl>
    </li>
  );
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{head}</TableHead>
              {columns.map((c) => <TableHead key={c} scope="col" className="text-right">{c}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell className="whitespace-normal">{label(r)}</TableCell>
                {r.cells.map((v, i) => <TableCell key={columns[i]} className="text-right tabular-nums">{v}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="font-semibold">Total</TableCell>
              {total.map((v, i) => <TableCell key={columns[i]} className="text-right font-semibold tabular-nums">{v}</TableCell>)}
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      <ul aria-label={caption} role="list" className="flex flex-col gap-2 md:hidden">
        {card("total", <strong>Total</strong>, total)}
        {rows.map((r) => card(r.key, label(r), r.cells))}
      </ul>
    </>
  );
}
