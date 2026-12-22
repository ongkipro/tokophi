import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { IDR, num } from "@tokophi/lib/format";
import { formatSpan, matchPreset, wibDay } from "@tokophi/lib/date-range";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { PrintButton } from "@/components/admin/print-button";
import { getSession } from "@/lib/auth";
import { pickSpan } from "@/lib/day-span";
import { mayRead, readGate } from "@/lib/read-gate";
import { getAffiliateInvoice } from "@/lib/data/affiliate-invoice";
import { PeriodPicker } from "@/components/admin/keuangan/period-picker";

export const dynamic = "force-dynamic";

const LABEL = { belum_selesai: "Pesanan berjalan", ditahan: "Masa retur", siap: "Siap dibayar", dibayar: "Sudah dibayar", batal: "Batal" } as const;
const TONE = { belum_selesai: "neutral", ditahan: "warn", siap: "good", dibayar: "done", batal: "bad" } as const;

// Invoice Komisi: every order one affiliate brought in a period and what the store owes for it. Printable, and
// written to be SENT to the affiliate, so it carries no buyer data, no margin and no HPP.
export default async function InvoiceKomisiPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ dari?: string; sampai?: string }> }) {
  if (!(await getSession())) redirect("/login");
  if (!(await mayRead("finance:read"))) return readGate("finance:read");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const today = wibDay(new Date());
  const span = pickSpan(sp, today);
  const inv = await getAffiliateInvoice(id, span);
  if (!inv) notFound();
  const t = inv.totals;

  return (
    <div className="min-h-screen bg-muted/30 p-4 sm:p-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-[800px] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link href="/affiliate" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden /> Affiliate
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker span={span} preset={matchPreset(span, today)} today={today} />
            <PrintButton />
          </div>
        </div>

        <main className="rounded-lg border bg-background p-5 shadow-sm sm:p-10 print:border-0 print:p-0 print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-6">
            <div>
              <h1 className="text-2xl font-bold">Invoice Komisi</h1>
              <p className="text-sm text-muted-foreground">{formatSpan(span.from, span.to)} · menurut tanggal pesanan</p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-muted-foreground">Siap dibayar</p>
              <p className="text-2xl font-bold tabular-nums">{IDR(t.siap)}</p>
            </div>
          </div>

          <div className="grid gap-4 py-6 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Dari toko</p>
              <p className="font-semibold">{inv.storeName}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-muted-foreground">Untuk affiliate</p>
              <p className="font-semibold">{inv.name} · <span className="font-mono">{inv.code}</span></p>
              {inv.bank && <p className="text-muted-foreground">{inv.bank}</p>}
            </div>
          </div>

          {inv.lines.length === 0 ? (
            <p className="border-t py-10 text-center text-sm text-muted-foreground">Belum ada pesanan dari affiliate ini pada periode ini.</p>
          ) : (
            <>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y text-left text-xs text-muted-foreground">
                    <th className="py-2.5 font-medium">Pesanan</th>
                    <th className="hidden py-2.5 text-right font-medium sm:table-cell print:table-cell">Nilai barang</th>
                    <th className="hidden py-2.5 text-right font-medium sm:table-cell print:table-cell">Tarif</th>
                    <th className="py-2.5 text-right font-medium">Komisi</th>
                  </tr>
                </thead>
                <tbody>
                  {inv.lines.map((l) => (
                    <tr key={l.number} className="border-b align-top break-inside-avoid">
                      <td className="py-3">
                        <p className="font-mono text-xs font-medium">{l.number}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          {formatSpan(l.day, l.day)}
                          <span className="block sm:hidden print:hidden">{IDR(l.base)}{l.rate ? ` × ${l.rate}` : ""}</span>
                        </p>
                      </td>
                      <td className="hidden py-3 text-right tabular-nums sm:table-cell print:table-cell">{IDR(l.base)}</td>
                      <td className="hidden py-3 text-right tabular-nums sm:table-cell print:table-cell">{l.rate ?? "—"}</td>
                      <td className="py-3">
                        <div className="flex flex-col items-end gap-1 sm:flex-row-reverse sm:items-center sm:gap-3 print:flex-row-reverse print:items-center print:gap-3">
                          <p className={`font-medium tabular-nums sm:min-w-24 sm:text-right print:min-w-24 print:text-right ${l.state === "batal" ? "text-muted-foreground line-through" : ""}`}>{IDR(l.commission)}</p>
                          <StatusCell tone={TONE[l.state]} weight="soft">{LABEL[l.state]}</StatusCell>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <dl className="ml-auto mt-5 max-w-[320px] space-y-2 text-sm">
                <Total label={`Nilai barang (${num(t.orders)} pesanan)`} value={t.base} />
                <Total label="Total komisi" value={t.commission} />
                {t.dibayar > 0 && <Total label="Sudah dibayar" value={-t.dibayar} />}
                {t.ditahan > 0 && <Total label="Belum bisa dibayar" value={-t.ditahan} />}
                <div className="border-t pt-2"><Total label="Siap dibayar" value={t.siap} strong /></div>
              </dl>
            </>
          )}

          <p className="mt-8 border-t pt-4 text-xs text-muted-foreground">
            Komisi dihitung dari nilai barang setelah diskon, tanpa ongkir, biaya, dan pajak. Pesanan batal atau retur tidak dihitung. Pembayaran dilakukan langsung oleh toko.
          </p>
        </main>
      </div>
    </div>
  );
}

function Total({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "text-base font-bold" : ""}`}>
      <dt className={strong ? "" : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{value < 0 ? `−${IDR(-value)}` : IDR(value)}</dd>
    </div>
  );
}
