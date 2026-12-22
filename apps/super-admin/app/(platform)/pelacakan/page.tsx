import { AlertTriangle, CheckCircle2, CircleDashed, Radar, RefreshCw } from "lucide-react";
import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { getTrackingHealth } from "@/lib/data/tracking-health";
import { TRACKING_CHANNEL_LABEL, TRACKING_VERDICT_LABEL, trackingVerdict, type TrackingHealthRow, type TrackingVerdict } from "@/lib/tracking-health";
import { Card, CardContent } from "@tokophi/ui/card";
import { Badge } from "@tokophi/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@tokophi/ui/table";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { dateTimeShort, num } from "@tokophi/lib/format";

export const dynamic = "force-dynamic";

/**
 * `/pelacakan` — server-side conversion deliveries (Meta CAPI, GA4 Measurement Protocol, TikTok
 * Events API) for every store, last 7 days. Read-only.
 *
 * Until this screen `tracking_event_deliveries` had one reader per store (the seller's own
 * Pemasaran -> Pelacakan strip) and none across stores, so "is the conversion queue moving?" could
 * only be answered with SQL on the server.
 *
 * A verdict is never carried by colour alone: every badge has a glyph and a word.
 */
const VERDICT: Record<TrackingVerdict, { variant: "destructive" | "warning" | "success" | "outline"; Icon: typeof AlertTriangle }> = {
  attention: { variant: "destructive", Icon: AlertTriangle },
  retrying: { variant: "warning", Icon: RefreshCw },
  healthy: { variant: "success", Icon: CheckCircle2 },
  idle: { variant: "outline", Icon: CircleDashed },
  browser_only: { variant: "outline", Icon: CircleDashed },
};

function VerdictBadge({ row }: { row: TrackingHealthRow }) {
  const v = trackingVerdict(row);
  const { variant, Icon } = VERDICT[v];
  return (
    <Badge variant={variant} className="gap-1">
      <Icon aria-hidden className="size-3" /> {TRACKING_VERDICT_LABEL[v]}
    </Badge>
  );
}

const last = (r: TrackingHealthRow) =>
  r.lastDeliveredAt ? <time dateTime={r.lastDeliveredAt.toISOString()}>{dateTimeShort(r.lastDeliveredAt.getTime())}</time> : "—";

export default async function PelacakanPage() {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  const gate = await platformRouteGate("/pelacakan");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const rows = await getTrackingHealth();
  const trouble = rows.filter((r) => ["attention", "retrying"].includes(trackingVerdict(r))).length;

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Radar}
        title="Pelacakan"
        desc="Kiriman konversi sisi server ke Meta, Google, dan TikTok untuk setiap toko, 7 hari terakhir. Angka dari antrean TokoΦ, bukan dari platform iklannya."
      >
        <Badge variant="outline" className="w-fit tabular-nums">
          {num(rows.length)} saluran aktif{trouble ? ` · ${num(trouble)} bermasalah` : ""}
        </Badge>
      </PageHeader>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <EmptyState title="Belum ada toko yang menyalakan pelacakan" desc="Baris muncul begitu seller menyalakan Pixel atau event server di Pemasaran → Pelacakan." />
          ) : (
            <ResponsiveTable
              cards={rows.map((r) => (
                <DataCard
                  key={`${r.storeId}:${r.channel}`}
                  title={<span className="wrap-anywhere">{r.storeName}</span>}
                  badge={<VerdictBadge row={r} />}
                  href={`/toko/${r.storeId}`}
                  className="[&_a]:flex [&_a]:min-h-11 [&_a]:items-center"
                >
                  <DataRow label="Saluran">{TRACKING_CHANNEL_LABEL[r.channel]}{r.server ? "" : " (browser saja)"}</DataRow>
                  <DataRow label="Terkirim">{num(r.succeeded)}</DataRow>
                  <DataRow label="Antre">{num(r.queued)}{r.held ? ` · ${num(r.held)} menunggu bayar` : ""}</DataRow>
                  <DataRow label="Gagal">{num(r.failed + r.deadLetter)}{r.lastErrorCode ? ` · ${r.lastErrorCode}` : ""}</DataRow>
                  <DataRow label="Terakhir terkirim (WIB)">{last(r)}</DataRow>
                </DataCard>
              ))}
              table={
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Toko</TableHead>
                      <TableHead>Saluran</TableHead>
                      <TableHead className="text-right">Terkirim</TableHead>
                      <TableHead className="text-right">Antre</TableHead>
                      <TableHead className="text-right">Gagal</TableHead>
                      <TableHead>Terakhir terkirim (WIB)</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={`${r.storeId}:${r.channel}`}>
                        <TableCell className="text-sm"><a href={`/toko/${r.storeId}`} className="font-medium hover:underline">{r.storeName}</a></TableCell>
                        <TableCell className="text-sm">
                          {TRACKING_CHANNEL_LABEL[r.channel]}
                          {!r.server && <p className="text-xs text-muted-foreground">browser saja</p>}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">{num(r.succeeded)}</TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {num(r.queued)}
                          {r.held > 0 && <p className="text-xs text-muted-foreground">{num(r.held)} menunggu bayar</p>}
                        </TableCell>
                        <TableCell className="text-right text-sm tabular-nums">
                          {num(r.failed + r.deadLetter)}
                          {r.lastErrorCode && <p className="text-xs text-muted-foreground">{r.lastErrorCode}</p>}
                        </TableCell>
                        <TableCell className="text-sm tabular-nums">{last(r)}</TableCell>
                        <TableCell><VerdictBadge row={r} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              }
            />
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Gagal = sedang dicoba ulang atau sudah berhenti dicoba. Yang berhenti dicoba ditandai Perlu perhatian; seller bisa mengirim ulang dari Pemasaran → Pelacakan setelah memperbaiki tokennya. Menunggu bayar = pesanan prabayar yang belum lunas, bukan gangguan.
      </p>
    </div>
  );
}
