import { ScrollText, Search, X } from "lucide-react";
import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { getActivityLog, getStoreOptions } from "@/lib/data";
import { ACTIVITY_KINDS, ACTIVITY_KIND_LABEL, LOG_PAGE_SIZE, logHref, parseLogQuery } from "@/lib/activity-log";
import { ActivityIcon } from "@/components/bits";
import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@tokophi/ui/table";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { dateTimeShort, num, timeAgo } from "@tokophi/lib/format";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { ListPagination } from "@tokophi/ui/admin/list-pagination";

export const dynamic = "force-dynamic";

/**
 * `/log-sistem` — the platform's audit log (`platform_activity`), whole, filtered and paged.
 *
 * Until this screen the log had two readers: the dashboard's 8-row "Aktivitas Platform" card and the
 * 20-row "Aktivitas & audit" card on one store's detail. Every `logStore`/`logPlatform` line written
 * by an operator action — a password reset, a suspension, a VIP grant, a courier or channel toggle —
 * scrolled off the dashboard within a day and was then unreadable from any screen. An audit log
 * nobody can page through is a write-only table.
 *
 * Server-rendered on purpose, with the filter as a GET form and the pager as plain links: the state
 * IS the URL, so an operator can paste "every action on this store" into a ticket, and there is no
 * client bundle to hydrate over a table of text. Native `<select>` — AGENTS.md rules out the shadcn
 * `Select` here, and a form control the browser already ships needs no replacement.
 *
 * `select` styling mirrors `Input` (same tokens) so the row reads as one control group.
 */
const SELECT =
  "h-11 md:h-9 rounded-md border border-input bg-background px-3 text-base md:text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

export default async function LogSistemPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  // `platformGate(min)` inside each action stays the mutation boundary; this is additive.
  const gate = await platformRouteGate("/log-sistem");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const query = parseLogQuery(await searchParams);
  const [{ rows, total, page }, stores] = await Promise.all([getActivityLog(query), getStoreOptions()]);
  const filtered = Boolean(query.kind || query.storeId || query.q);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={ScrollText}
        title="Log Sistem"
        desc="Jejak audit platform: setiap tindakan operator dan peristiwa sistem, terbaru di atas. Tindakan pada satu toko juga tampil di halaman toko tersebut."
      >
        <p className="text-sm text-muted-foreground tabular-nums"><span className="font-medium text-foreground">{num(total)}</span> catatan{filtered ? " (tersaring)" : ""}</p>
      </PageHeader>

      {/* Filter — a GET form; the URL is the state. `page` is deliberately NOT carried: a new filter starts at page 1. */}
      <form method="get" action="/log-sistem" className="flex flex-wrap items-end gap-2" role="search" aria-label="Saring log">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Jenis
          <select name="kind" defaultValue={query.kind ?? ""} className={SELECT}>
            <option value="">Semua jenis</option>
            {ACTIVITY_KINDS.map((k) => (
              <option key={k} value={k}>{ACTIVITY_KIND_LABEL[k]}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Toko
          <select name="toko" defaultValue={query.storeId ?? ""} className={SELECT + " max-w-60"}>
            <option value="">Semua toko &amp; platform</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Cari teks
          <Input className="max-md:min-h-11" name="q" defaultValue={query.q} placeholder="mis. password, ditangguhkan, kurir…" maxLength={120} />
        </label>
        <Button type="submit" className="max-md:min-h-11" variant="outline"><Search data-icon="inline-start" /> Saring</Button>
        {filtered ? <Button nativeButton={false} className="max-md:min-h-11" variant="ghost" render={<a href="/log-sistem"><X data-icon="inline-start" aria-hidden /> Hapus filter</a>} /> : null}
      </form>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            filtered ? (
              <EmptyState kind="filter" title="Tidak ada catatan yang cocok" desc="Ubah saringan di atas, atau pakai Hapus filter." />
            ) : (
              <EmptyState title="Belum ada aktivitas tercatat" />
            )
          ) : (
            <ResponsiveTable
              cards={rows.map((r) => (
                <DataCard
                  key={r.id}
                  title={<span className="wrap-anywhere text-xs font-medium text-muted-foreground">{r.storeName ?? (r.storeId ? "Toko terhapus" : "Platform")}</span>}
                  badge={<StatusCell tone="neutral" weight="soft" className="[&>svg]:hidden">{ACTIVITY_KIND_LABEL[r.kind]}</StatusCell>}
                  href={r.storeId ? `/toko/${r.storeId}` : undefined}
                  className="[&_a]:flex [&_a]:min-h-11 [&_a]:items-center"
                  media={<p className="wrap-anywhere text-sm">{r.text}</p>}
                >
                  <DataRow label="Waktu (WIB)"><time dateTime={new Date(r.ts).toISOString()}>{dateTimeShort(r.ts)}</time></DataRow>
                </DataCard>
              ))}
              table={
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10"><span className="sr-only">Jenis</span></TableHead>
                    <TableHead>Catatan</TableHead>
                    <TableHead className="w-44">Toko</TableHead>
                    <TableHead className="w-44">Waktu (WIB)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell><ActivityIcon kind={r.kind} /></TableCell>
                      <TableCell className="whitespace-normal">
                        <p className="text-sm leading-snug">{r.text}</p>
                        <p className="text-xs text-muted-foreground">{ACTIVITY_KIND_LABEL[r.kind]}</p>
                      </TableCell>
                      <TableCell className="text-sm">
                        {r.storeId ? (
                          <a href={`/toko/${r.storeId}`} className="rounded-sm hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">{r.storeName ?? "Toko terhapus"}</a>
                        ) : (
                          <span className="text-muted-foreground">Platform</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm tabular-nums">
                        <time dateTime={new Date(r.ts).toISOString()}>{dateTimeShort(r.ts)}</time>
                        <p className="text-xs text-muted-foreground">{timeAgo(r.minutesAgo)}</p>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              }
            />
          )}
        </CardContent>
      </Card>

      {/* Real links: filters travel in the href, and the browser's own history handles back/forward. */}
      {total > LOG_PAGE_SIZE ? (
        <ListPagination
          page={page}
          total={total}
          pageSize={LOG_PAGE_SIZE}
          unit="catatan"
          hrefFor={(n) => logHref(query, n)}
          className="border-t-0 px-0 py-0"
        />
      ) : null}
    </div>
  );
}
