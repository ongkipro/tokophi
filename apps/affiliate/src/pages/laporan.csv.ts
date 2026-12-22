// Download behind "Unduh CSV" on /laporan: same session, same store and date range.
import type { APIRoute } from "astro";
import { db } from "@tokophi/db";
import { EXPORT_LIMIT, myExportRows } from "../data/report";
import { signInUrl } from "../lib/nav";
import { spanFromUrl, todayWib } from "../lib/range";
import { reportCsv } from "../lib/report-csv";

export const GET: APIRoute = async ({ locals, url, redirect }) => {
  if (!locals.account) return redirect(signInUrl(url));
  const span = spanFromUrl(url.searchParams, todayWib());
  const rows = await myExportRows(db, locals.account.id, span, url.searchParams.get("toko"));
  // Refuse rather than hand over a file that silently misses orders.
  if (rows.length > EXPORT_LIMIT)
    return new Response(`Lebih dari ${EXPORT_LIMIT} pesanan. Pilih rentang tanggal yang lebih pendek.`, { status: 413, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(reportCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="laporan-affiliate-${span.from}-${span.to}.csv"`,
    },
  });
};
