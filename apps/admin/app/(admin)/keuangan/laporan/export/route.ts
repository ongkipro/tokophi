import { wibDay } from "@tokophi/lib/date-range";
import { getSession } from "@/lib/auth";
import { pickSpan } from "@/lib/day-span";
import { getFinanceReportAll } from "@/lib/data/finance-report";
import { financeCsv } from "@/lib/finance-report-csv";

// Laporan Transaksi → CSV (FIN-REPORT-1220). Every order in the span — all pages, not the visible one.
//
// Gate: the SAME as /keuangan (signed-in Seller session; the read runs in `withCurrentTenant`, so RLS
// scopes it to the caller's store). There is no finance read capability in `rbac-policy.ts`; adding one
// is a follow-up recorded in the spec, deliberately not done here. The middleware already refuses an
// anonymous request; the explicit 401 below is so this route does not rely on that alone.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const url = new URL(req.url);
  const span = pickSpan(
    { dari: url.searchParams.get("dari") ?? undefined, sampai: url.searchParams.get("sampai") ?? undefined },
    wibDay(new Date()),
  );
  const rows = await getFinanceReportAll(span);
  return new Response(financeCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="laporan-transaksi-${span.from}_${span.to}.csv"`,
      "cache-control": "no-store",
    },
  });
}
