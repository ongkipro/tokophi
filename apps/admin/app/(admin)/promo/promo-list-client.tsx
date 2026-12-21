"use client";

import * as React from "react";
import Link from "next/link";
import { Rocket, Pencil, ExternalLink, Copy, Check, Code2, Plus, CircleCheck, CirclePause, PanelsTopLeft } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { ProductThumb } from "@/components/admin/product-thumb";
import type { PromoListRow } from "@/lib/data/promo";
import type { LandingListRow } from "@/lib/data/landing";

import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { num } from "@tokophi/lib/format";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@tokophi/ui/table";

// On or off: glyph + word, never colour alone (UI-BOARD).
function PageStatus({ enabled }: { enabled: boolean }) {
  return enabled
    ? <StatusCell tone="good" icon={CircleCheck}>Aktif</StatusCell>
    : <StatusCell tone="neutral" icon={CirclePause}>Nonaktif</StatusCell>;
}

function PromoCard({ href, title, image, enabled, shareUrl, copied, onCopy, slug, product }: {
  href: string; title: string; image?: string | null; enabled: boolean; shareUrl: string;
  copied: boolean; onCopy: () => void; slug?: string; product?: string;
}) {
  return (
    <DataCard
      title={<Link href={href} className="block min-h-11 content-center font-medium wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-ring">{title}</Link>}
      lead={image ? <ProductThumb src={image} alt="" className="size-10 shrink-0" /> : undefined}
      badge={<PageStatus enabled={enabled} />}
      media={enabled && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="min-h-11" onClick={onCopy}>
            {copied ? <Check className="text-success" /> : <Copy />} {copied ? "Disalin" : "Salin link"}
          </Button>
          <Button variant="outline" className="min-h-11" nativeButton={false} render={<a href={shareUrl} target="_blank" rel="noreferrer" />}>
            <ExternalLink /> Buka halaman
          </Button>
        </div>
      )}
    >
      {slug && <DataRow label="Slug"><span className="wrap-anywhere">/lp/{slug}</span></DataRow>}
      {product && <DataRow label="Produk"><span className="wrap-anywhere">{product}</span></DataRow>}
    </DataCard>
  );
}

export function PromoListClient({ rows, landings }: { rows: PromoListRow[]; landings: LandingListRow[] }) {
  const [copied, setCopied] = React.useState<string | null>(null);
  const enabledCount = rows.filter((r) => r.enabled).length;

  function copy(url: string, id: string) {
    navigator.clipboard?.writeText(url).then(
      () => {
        setCopied(id);
        toast.success("Link disalin");
        setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
      },
      () => toast.error("Gagal menyalin link"),
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={PanelsTopLeft}
        title="Landing Page"
        desc="Ubah satu produk jadi halaman pesanan langsung (COD) — form, ongkir otomatis, dan checkout dalam satu halaman untuk dibagikan lewat iklan."
      />

      <Card>
        <CardContent className="p-0">
          <div className="flex items-center justify-between px-4 py-3 text-sm text-muted-foreground tabular-nums">
            <span className="font-medium text-foreground">Landing produk</span>
            <span>{num(rows.length)} produk · {num(enabledCount)} halaman aktif</span>
          </div>
          <ResponsiveTable
            table={
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[60%]">Produk</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.productId}>
                      <TableCell className="max-w-lg">
                        <div className="flex min-w-0 items-center gap-3">
                          <ProductThumb src={r.image ?? undefined} alt={r.name} className="h-10 w-10 shrink-0" />
                          <Link
                            href={`/promo/${r.productId}`}
                            className="line-clamp-2 min-w-0 flex-1 whitespace-normal break-words font-medium hover:underline"
                            title={r.name}
                          >
                            {r.name}
                          </Link>
                        </div>
                      </TableCell>
                      <TableCell>
                        <PageStatus enabled={r.enabled} />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {r.enabled && (
                            <>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => copy(r.shareUrl, r.productId)}
                                title="Salin link"
                                aria-label={`Salin link ${r.name}`}
                              >
                                {copied === r.productId ? <Check aria-hidden className="text-success" /> : <Copy aria-hidden />}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                nativeButton={false}
                                title="Buka halaman"
                                aria-label={`Buka halaman ${r.name}`}
                                render={<a href={r.shareUrl} target="_blank" rel="noreferrer" />}
                              >
                                <ExternalLink aria-hidden />
                              </Button>
                            </>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            nativeButton={false}
                            render={<Link href={`/promo/${r.productId}`} />}
                          >
                            <Pencil aria-hidden />
                            Atur
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="py-12 text-center text-muted-foreground">
                        <Rocket className="mx-auto mb-2 h-8 w-8 opacity-40" />
                        Belum ada produk aktif untuk dibuat halaman promo.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            }
            cards={rows.length ? rows.map((r) => (
              <PromoCard key={r.productId} href={`/promo/${r.productId}`} title={r.name} image={r.image} enabled={r.enabled} shareUrl={r.shareUrl} copied={copied === r.productId} onCopy={() => copy(r.shareUrl, r.productId)} />
            )) : <p className="p-6 text-center text-sm text-muted-foreground">Belum ada produk aktif untuk dibuat halaman promo.</p>}
          />
        </CardContent>
      </Card>

      {/* Landing HTML custom — paste-your-own-HTML landings (/lp/<slug>) */}
      <Card>
        <CardContent className="p-0">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Landing HTML Custom</span> — tempel HTML desain sendiri
            </div>
            <Button size="sm" nativeButton={false} render={<Link href="/promo/html/baru" />}>
              <Plus aria-hidden /> Buat baru
            </Button>
          </div>
          <ResponsiveTable
            table={<Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[36%]">Judul / Slug</TableHead>
                <TableHead className="w-[30%]">Produk</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {landings.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="max-w-sm">
                    <div className="flex items-center gap-3">
                      <Code2 className="h-5 w-5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/promo/html/${l.id}`}
                          className="line-clamp-2 whitespace-normal break-words font-medium hover:underline"
                          title={l.title}
                        >
                          {l.title}
                        </Link>
                        <div className="text-xs text-muted-foreground">/lp/{l.slug}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-xs"><span className="line-clamp-2 whitespace-normal break-words text-sm text-muted-foreground" title={l.productName}>{l.productName}</span></TableCell>
                  <TableCell>
                    <PageStatus enabled={l.enabled} />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      {l.enabled && (
                        <>
                          <Button variant="ghost" size="icon-sm" onClick={() => copy(l.shareUrl, l.id)} title="Salin link" aria-label={`Salin link ${l.title}`}>
                            {copied === l.id ? <Check aria-hidden className="text-success" /> : <Copy aria-hidden />}
                          </Button>
                          <Button variant="ghost" size="icon-sm" nativeButton={false} title="Buka halaman" aria-label={`Buka halaman ${l.title}`} render={<a href={l.shareUrl} target="_blank" rel="noreferrer" />}>
                            <ExternalLink aria-hidden />
                          </Button>
                        </>
                      )}
                      <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/promo/html/${l.id}`} />}>
                        <Pencil aria-hidden /> Atur
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {landings.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="py-10 text-center text-muted-foreground">
                    <Code2 className="mx-auto mb-2 h-8 w-8 opacity-40" />
                    Belum ada landing HTML. Klik &ldquo;Buat baru&rdquo; untuk menempel HTML kamu.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            </Table>}
            cards={landings.length ? landings.map((l) => (
              <PromoCard key={l.id} href={`/promo/html/${l.id}`} title={l.title} slug={l.slug} product={l.productName} enabled={l.enabled} shareUrl={l.shareUrl} copied={copied === l.id} onCopy={() => copy(l.shareUrl, l.id)} />
            )) : <p className="p-6 text-center text-sm text-muted-foreground">Belum ada landing HTML. Klik “Buat baru” untuk menempel HTML Anda.</p>}
          />
        </CardContent>
      </Card>
    </div>
  );
}
