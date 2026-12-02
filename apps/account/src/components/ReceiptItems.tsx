import { IDR } from "@tokophi/lib/format";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";
import type { OrderLine } from "../data/orders";

// Render all table parts together: Astro slots would insert custom elements between table rows.
export default function ReceiptItems({ lines }: { lines: OrderLine[] }) {
  return (
    <Table className="table-fixed" aria-label="Produk dalam pesanan">
      <TableHeader>
        <TableRow><TableHead scope="col">Produk</TableHead><TableHead scope="col" className="w-28 text-right sm:w-36">Jumlah</TableHead></TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((l, i) => (
          <TableRow key={i}>
            <TableCell className="whitespace-normal wrap-anywhere"><strong className="font-medium">{l.title}</strong><span className="block text-muted-foreground tabular-nums">{l.qty} × {IDR(l.priceIdr)}</span></TableCell>
            <TableCell className="text-right tabular-nums whitespace-normal">{IDR(l.totalIdr)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
