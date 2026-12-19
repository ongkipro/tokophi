"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";

import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@tokophi/ui/table";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from "@tokophi/ui/dialog";
import { cn } from "@tokophi/ui/lib/utils";
import { CircleCheck, CircleAlert } from "lucide-react";

import type { MengantarShareRuleRow, MengantarShareSummary, SellerFacts, StoreAccountRow, StrandedOrderRow, UnknownBookingRow } from "@/lib/mengantar-ops";
import { reconcileMengantarBooking, retryStoreMengantar, rotateStoreMengantar, saveMengantarShareRule } from "@/lib/actions";
import { accountView, summarize, type MgAccountView, type MgBucket, type MgReadinessStep, type MgTone } from "@/lib/mengantar-overview";
import { IDR } from "@tokophi/lib/format";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@tokophi/ui/tabs";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";
import type { CourierRow, PlatformCodState, ProviderStatus } from "@/lib/data";
import { KurirCod } from "./kurir-cod";

const TABS = ["kurir", "akun", "tindakan", "mengantar"] as const;
type PengirimanTab = (typeof TABS)[number];

const RECONCILE_REASON_MIN = 10;
const when = (d: Date | null) => (d ? new Date(d).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }) : "—");

const STATE_LABEL: Record<string, string> = {
  none: "Belum ada akun",
  pending: "Antre",
  registering: "Mendaftar",
  connected: "Terhubung",
  email_taken: "Email sudah dipakai",
  failed: "Ditolak",
  blocked: "Diblokir",
  rotating: "Ganti kunci",
};

// Glyph + word + colour, never colour alone.
const TONE: Record<MgTone, StatusTone> = {
  ok: "good",
  wait: "warn",
  problem: "bad",
  muted: "neutral",
};

type Filter = "semua" | "tindakan" | "terhubung";
const FILTERS: { id: Filter; label: string; match: (b: MgBucket) => boolean }[] = [
  { id: "semua", label: "Semua", match: () => true },
  { id: "tindakan", label: "Perlu tindakan", match: (b) => b === "waiting" || b === "problem" },
  { id: "terhubung", label: "Terhubung", match: (b) => b === "connected" },
];

function Readiness({ steps, env }: { steps: MgReadinessStep[]; env: string }) {
  const canRegister = steps.every((s) => s.ok);
  return (
    <Card data-mg-readiness={canRegister ? "ready" : "blocked"}>
      <CardHeader>
        <CardTitle>Kesiapan multi-seller ({env})</CardTitle>
        <p className={cn("text-sm", canRegister ? "text-success" : "text-warning")}>
          {canRegister
            ? "Siap: TokoΦ bisa membuatkan akun Mengantar untuk setiap toko."
            : "Belum siap: akun Mengantar untuk toko baru belum bisa dibuat. Toko yang sudah terhubung tetap berjalan."}
        </p>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.key} data-mg-step={s.key} data-ok={s.ok} className="flex gap-2.5 rounded-lg bg-muted/50 p-3">
              {s.ok ? (
                <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              ) : (
                <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-medium">
                  <span className="sr-only">{s.ok ? "Selesai: " : "Belum: "}</span>
                  {i + 1}. {s.label}
                </div>
                <div className="text-xs text-muted-foreground">{s.detail}</div>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: MgTone }) {
  return (
    <div className="rounded-lg bg-card p-3">
      <div className={cn("text-2xl leading-none font-bold tabular-nums", value > 0 && tone === "problem" && "text-destructive", value > 0 && tone === "wait" && "text-warning")}>{value}</div>
      <div className="mt-1 text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

// Partner docs 2.1 — what Mengantar says about the seller account behind the store. Words, not colour alone.
const KYC_WORD: Record<string, string> = { verified: "KYC terverifikasi", pending: "KYC ditinjau", unverified: "KYC belum", rejected: "KYC ditolak" };
function SellerFactsLine({ f }: { f: SellerFacts[string] | undefined }) {
  if (!f) return null;
  const parts = [
    !f.active ? "dinonaktifkan Mengantar" : null,
    f.kycStatus ? KYC_WORD[f.kycStatus] : null,
    f.emailVerified === null ? null : `email ${f.emailVerified ? "✓" : "belum"}`,
    f.phoneVerified === null ? null : `HP ${f.phoneVerified ? "✓" : "belum"}`,
  ].filter(Boolean);
  if (!parts.length) return null;
  const bad = !f.active || f.kycStatus === "rejected";
  return <div className={cn("font-sans text-xs", bad ? "text-destructive" : "text-muted-foreground")} data-mg-kyc={f.kycStatus ?? "none"}>{parts.join(" · ")}</div>;
}

export function PengirimanClient({
  accounts,
  sellerFacts,
  unknown,
  stranded,
  shareRules,
  shareSummary,
  steps,
  env,
  isOwner,
  couriers,
  cod,
  providers,
  initialTab,
}: {
  accounts: StoreAccountRow[];
  /** Live partner seller list (KYC, email/phone verified, active); null = not available right now. */
  sellerFacts: SellerFacts | null;
  unknown: UnknownBookingRow[];
  stranded: StrandedOrderRow[];
  shareRules: MengantarShareRuleRow[];
  shareSummary: MengantarShareSummary;
  steps: MgReadinessStep[];
  env: string;
  isOwner: boolean;
  couriers: CourierRow[];
  cod: PlatformCodState;
  providers: ProviderStatus;
  initialTab?: string;
}) {
  const [tab, setTabState] = useState<PengirimanTab>(TABS.includes(initialTab as PengirimanTab) ? (initialTab as PengirimanTab) : "kurir");
  const setTab = (t: PengirimanTab) => {
    setTabState(t);
    const u = new URL(window.location.href);
    u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u);
  };
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [rotating, setRotating] = useState<StoreAccountRow | null>(null);
  const [rec, setRec] = useState<UnknownBookingRow | null>(null);
  const [mode, setMode] = useState<"adopt" | "release">("adopt");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [filter, setFilter] = useState<Filter>("semua");
  const [shareCourier, setShareCourier] = useState("jne");
  const [partnerBaseBps, setPartnerBaseBps] = useState("0");
  const [partnerExtraBps, setPartnerExtraBps] = useState("0");
  const [platformTakeBps, setPlatformTakeBps] = useState("1000");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const sum = summarize(accounts);
  const views = accounts.map((r) => ({ r, v: accountView(r) }));
  const match = FILTERS.find((f) => f.id === filter)!.match;
  const shown = views.filter(({ v }) => match(v.bucket));

  function run(fn: () => Promise<{ ok: boolean; message: string }>, done?: () => void) {
    startTransition(async () => {
      const r = await fn();
      // `done` closes the dialog and clears what was typed — only when the action went through.
      // It ran on failure too, so a refused "Adopsi" / "Lepas booking" threw away the reference
      // and the reason the operator had just entered.
      if (r.ok) {
        toast.success(r.message);
        done?.();
      } else toast.error(r.message);
      router.refresh();
    });
  }

  const accountActions = (r: StoreAccountRow, v: MgAccountView) => (
    <>
      {v.action === "rotate" && isOwner && (
        <Button size="sm" className="max-md:min-h-11" variant="outline" disabled={pending} onClick={() => setRotating(r)}>
          Perbarui kunci
        </Button>
      )}
      {v.action === "register" && (
        <Button size="sm" className="max-md:min-h-11" variant="outline" disabled={pending} onClick={() => run(() => retryStoreMengantar(r.storeId))}>
          {r.state === "none" ? "Daftarkan" : "Daftarkan ulang"}
        </Button>
      )}
    </>
  );

  const reconcileAction = (r: UnknownBookingRow) => (
    <Button
      size="sm"
      className="max-md:min-h-11"
      variant="outline"
      disabled={pending}
      onClick={() => {
        setRec(r);
        setMode("adopt");
        setReference("");
        setReason("");
      }}
    >
      Rekonsiliasi
    </Button>
  );

  const actionCount = unknown.length + stranded.length;
  return (
    <div className="space-y-5">
      {/* One menu for everything shipping (SHIP-CONFIG-1204). Tab state lives in the URL (?tab=) so a
          link from elsewhere ("Perlu tindakan") lands on the right tab. */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as PengirimanTab)}>
        <TabStrip>
          <TabsList className="w-max">
            <TabsTrigger value="kurir">Kurir & COD</TabsTrigger>
            <TabsTrigger value="akun">Akun toko</TabsTrigger>
            <TabsTrigger value="tindakan" className="gap-1.5">
              Perlu tindakan
              {actionCount > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-semibold text-white tabular-nums dark:text-background">{actionCount}</span>}
            </TabsTrigger>
            <TabsTrigger value="mengantar">Bagi hasil</TabsTrigger>
          </TabsList>
        </TabStrip>

      <TabsContent value="kurir" className="space-y-5">
        <KurirCod couriers={couriers} cod={cod} providers={providers} isOwner={isOwner} />
      </TabsContent>

      <TabsContent value="akun" className="space-y-5">
      <Readiness steps={steps} env={env} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" data-mg-summary>
        <Stat label="Toko di Mengantar" value={sum.onMengantar} />
        <Stat label="Terhubung" value={sum.connected} />
        <Stat label="Menunggu" value={sum.waiting} tone="wait" />
        <Stat label="Bermasalah" value={sum.problem} tone="problem" />
        <Stat label="Booking belum diketahui" value={unknown.length} tone="problem" />
        <Stat label="Pesanan tertahan" value={stranded.length} tone="problem" />
      </div>

      <Card>
        <CardHeader className="gap-3">
          <CardTitle>Akun Mengantar toko</CardTitle>
          {accounts.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Saring akun">
              {FILTERS.map((f) => {
                const n = views.filter(({ v }) => f.match(v.bucket)).length;
                return (
                  <Button key={f.id} size="sm" className="max-md:min-h-11" variant={filter === f.id ? "default" : "outline"} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                    {f.label} <span className="tabular-nums opacity-70">{n}</span>
                  </Button>
                );
              })}
            </div>
          )}
        </CardHeader>
        {accounts.length === 0 ? (
          <EmptyState title="Belum ada akun Mengantar toko" desc="Akun Mengantar dibuat otomatis saat toko mendaftar atau disetujui." />
        ) : shown.length === 0 ? (
          <EmptyState kind="filter" title="Tidak ada akun di saringan ini" desc="Pilih saringan lain untuk melihat akun Mengantar." />
        ) : (
          <ResponsiveTable
            cards={shown.map(({ r, v }) => (
              <div key={`${r.storeId}:${r.env}`}>
                <DataCard
                  href={`/toko/${r.storeId}`}
                  className="[&_a]:flex [&_a]:min-h-11 [&_a]:items-center"
                  title={<span className="wrap-anywhere text-sm font-medium">{r.storeName}</span>}
                  badge={<StatusCell tone={TONE[v.tone]}>{v.label}</StatusCell>}
                >
                  <DataRow label="Seller · partner">
                    <span className="wrap-anywhere font-mono text-xs">{r.sellerId ?? "—"} · {r.partnerId ?? "—"} · kunci {r.keyHint ? `…${r.keyHint}` : "—"}</span>
                    <SellerFactsLine f={r.sellerId ? sellerFacts?.[r.sellerId] : undefined} />
                  </DataRow>
                  <DataRow label="Diperbarui">{when(r.updatedAt)}</DataRow>
                  {v.hint && <DataRow label="Tindakan"><span className="wrap-anywhere">{v.hint}</span></DataRow>}
                </DataCard>
                {(v.action === "register" || (v.action === "rotate" && isOwner)) && (
                  <div className="flex justify-end px-4 pb-3">{accountActions(r, v)}</div>
                )}
              </div>
            ))}
            table={
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Toko</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Seller · partner</TableHead>
                  <TableHead>Yang perlu dilakukan</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(({ r, v }) => (
                  <TableRow key={`${r.storeId}:${r.env}`} data-mg-account={r.state} data-mg-bucket={v.bucket}>
                    <TableCell>
                      <Link href={`/toko/${r.storeId}`} className="font-medium hover:underline">
                        {r.storeName}
                      </Link>
                      <div className="text-xs text-muted-foreground">{when(r.updatedAt)}</div>
                    </TableCell>
                    <TableCell>
                      <StatusCell tone={TONE[v.tone]}>{v.label}</StatusCell>
                    </TableCell>
                    <TableCell className="font-mono text-sm tabular-nums">
                      {r.sellerId ?? "—"}
                      <div className="text-muted-foreground">
                        {r.partnerId ?? "—"} · kunci {r.keyHint ? `…${r.keyHint}` : "—"}
                      </div>
                      <SellerFactsLine f={r.sellerId ? sellerFacts?.[r.sellerId] : undefined} />
                    </TableCell>
                    <TableCell className="min-w-56 max-w-sm text-xs whitespace-normal text-muted-foreground">{v.hint ?? ""}</TableCell>
                    <TableCell className="text-right">
                      {accountActions(r, v)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            }
          />
        )}
      </Card>

      </TabsContent>

      <TabsContent value="tindakan" className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Hasil booking belum diketahui</CardTitle>
        </CardHeader>
        {unknown.length === 0 ? (
          <CardContent className="py-8 text-center text-sm text-muted-foreground">Tidak ada booking yang perlu direkonsiliasi.</CardContent>
        ) : (
          <ResponsiveTable
            cards={unknown.map((r) => (
              <div key={r.bookingId}>
                <DataCard
                  href={`/toko/${r.storeId}`}
                  className="[&_a]:flex [&_a]:min-h-11 [&_a]:items-center"
                  title={<span className="wrap-anywhere font-mono text-sm">{r.orderNumber}</span>}
                  badge={<StatusCell tone="warn">Belum diketahui</StatusCell>}
                >
                  <DataRow label="Toko"><span className="wrap-anywhere">{r.storeName}</span></DataRow>
                  <DataRow label="Layanan">{r.courier} · {r.serviceType}</DataRow>
                  <DataRow label="Sejak">{when(r.createdAt)}</DataRow>
                </DataCard>
                <div className="flex justify-end px-4 pb-3">{reconcileAction(r)}</div>
              </div>
            ))}
            table={
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Toko · pesanan</TableHead>
                  <TableHead>Layanan</TableHead>
                  <TableHead>Sejak</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unknown.map((r) => (
                  <TableRow key={r.bookingId}>
                    <TableCell>
                      <Link href={`/toko/${r.storeId}`} className="font-medium hover:underline">
                        {r.storeName}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{r.orderNumber}</div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.courier} · {r.serviceType}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{when(r.createdAt)}</TableCell>
                    <TableCell className="text-right">
                      {reconcileAction(r)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            }
          />
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pesanan Mengantar tanpa akun aktif</CardTitle>
          <p className="text-sm text-muted-foreground">
            Pesanan ini sudah dihitung lewat Mengantar (ongkirnya milik seller), tetapi akun Mengantar tokonya tidak bisa dipakai — belum
            bisa dibooking, atau tidak bisa dilacak. Pulihkan akun tokonya di atas (daftar ulang / perbarui kunci); jangan pindahkan
            pesanannya ke provider lain.
          </p>
        </CardHeader>
        {stranded.length === 0 ? (
          <CardContent className="py-8 text-center text-sm text-muted-foreground">Tidak ada pesanan yang tertahan.</CardContent>
        ) : (
          <ResponsiveTable
            cards={stranded.map((r) => (
              <DataCard
                key={r.orderNumber}
                href={`/toko/${r.storeId}`}
                className="[&_a]:flex [&_a]:min-h-11 [&_a]:items-center"
                title={<span className="wrap-anywhere font-mono text-sm">{r.orderNumber}</span>}
                badge={<StatusCell tone="warn">Tertahan</StatusCell>}
              >
                <DataRow label="Toko"><span className="wrap-anywhere">{r.storeName}</span></DataRow>
                <DataRow label="Akun">{r.sellerChanged ? "Dibooking dengan akun lama" : r.accountState ? (STATE_LABEL[r.accountState] ?? r.accountState) : "Belum ada akun"}</DataRow>
                <DataRow label="Pengiriman">{r.booked ? "Sudah dibooking — pelacakan berhenti" : "Belum dibooking"}</DataRow>
                <DataRow label="Sejak">{when(r.placedAt)}</DataRow>
              </DataCard>
            ))}
            table={
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Toko · pesanan</TableHead>
                  <TableHead>Akun Mengantar</TableHead>
                  <TableHead>Pengiriman</TableHead>
                  <TableHead>Sejak</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stranded.map((r) => (
                  <TableRow key={r.orderNumber}>
                    <TableCell>
                      <Link href={`/toko/${r.storeId}`} className="font-medium hover:underline">
                        {r.storeName}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{r.orderNumber}</div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {r.sellerChanged ? "Dibooking dengan akun lama" : r.accountState ? (STATE_LABEL[r.accountState] ?? r.accountState) : "Belum ada akun"}
                    </TableCell>
                    <TableCell className="text-sm">{r.booked ? "Sudah dibooking — pelacakan berhenti" : "Belum dibooking"}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{when(r.placedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            }
          />
        )}
      </Card>

      </TabsContent>

      <TabsContent value="mengantar" className="space-y-5">
      <Card data-mg-partner-share>
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Bagi Hasil Partner Mengantar</CardTitle>
            <StatusCell tone="warn" weight="soft">Estimasi</StatusCell>
          </div>
          <p className="text-xs text-muted-foreground">
            Perhitungan estimasi bagian platform dari diskon ongkir partner (basis poin; 100 bps = 1%, dibulatkan ke atas).
            Status tetap <strong>Estimasi</strong> sampai syarat tertulis dari Mengantar dikonfirmasi.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="text-xs text-muted-foreground">Booking tercatat</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{shareSummary.acceptedCount}</div>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="text-xs text-muted-foreground">Total bagian platform (Estimasi)</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{IDR(shareSummary.estimatedShareIdr)}</div>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="text-xs text-muted-foreground">Peringatan share negatif</div>
              <div className={cn("mt-1 text-lg font-semibold tabular-nums", shareSummary.negativeCount > 0 && "text-destructive")}>
                {shareSummary.negativeCount}
              </div>
            </div>
          </div>

          {shareRules.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Belum ada aturan basis poin yang disimpan. Bawaan 0 bps digunakan sampai Owner menyimpan konfigurasi per kurir.
            </p>
          ) : (
            <ResponsiveTable
              cards={shareRules.map((rule) => (
                <DataCard key={rule.id} title={<span className="font-mono text-sm uppercase">{rule.courier}</span>} badge={<StatusCell tone="neutral" weight="soft" className="[&>svg]:hidden">{rule.source}</StatusCell>}>
                  <DataRow label="Base (bps)"><span className="tabular-nums">{rule.partnerBaseBps}</span></DataRow>
                  <DataRow label="Extra (bps)"><span className="tabular-nums">{rule.partnerExtraBps}</span></DataRow>
                  <DataRow label="Platform (bps)" strong>{rule.platformTakeBps}</DataRow>
                  <DataRow label="Berlaku sejak">{when(rule.effectiveFrom)}</DataRow>
                </DataCard>
              ))}
              table={
                <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kurir</TableHead>
                    <TableHead className="text-right">Base (bps)</TableHead>
                    <TableHead className="text-right">Extra (bps)</TableHead>
                    <TableHead className="text-right">Platform (bps)</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Berlaku sejak</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shareRules.map((rule) => (
                    <TableRow key={rule.id}>
                      <TableCell className="font-mono text-sm tabular-nums uppercase">{rule.courier}</TableCell>
                      <TableCell className="text-right tabular-nums">{rule.partnerBaseBps}</TableCell>
                      <TableCell className="text-right tabular-nums">{rule.partnerExtraBps}</TableCell>
                      <TableCell className="text-right tabular-nums">{rule.platformTakeBps}</TableCell>
                      <TableCell>
                        <StatusCell tone="neutral" weight="soft" className="[&>svg]:hidden">{rule.source}</StatusCell>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{when(rule.effectiveFrom)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
                </div>
              }
            />
          )}

          {isOwner && (
            <div className="grid grid-cols-1 gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <Label htmlFor="mg-share-courier" className="text-xs">Kurir</Label>
                <Input id="mg-share-courier" value={shareCourier} onChange={(e) => setShareCourier(e.target.value)} placeholder="jne" className="h-9 font-mono text-xs" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mg-share-base" className="text-xs">Diskon base (bps)</Label>
                <Input id="mg-share-base" type="number" min={0} max={10000} value={partnerBaseBps} onChange={(e) => setPartnerBaseBps(e.target.value)} className="h-9 tabular-nums" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mg-share-extra" className="text-xs">Diskon extra (bps)</Label>
                <Input id="mg-share-extra" type="number" min={0} max={10000} value={partnerExtraBps} onChange={(e) => setPartnerExtraBps(e.target.value)} className="h-9 tabular-nums" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mg-share-take" className="text-xs">Bagian platform (bps)</Label>
                <Input id="mg-share-take" type="number" min={0} max={10000} value={platformTakeBps} onChange={(e) => setPlatformTakeBps(e.target.value)} className="h-9 tabular-nums" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mg-share-eff" className="text-xs">Berlaku (opsional)</Label>
                <Input id="mg-share-eff" type="datetime-local" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="h-9 text-xs" />
              </div>
              <div className="sm:col-span-2 lg:col-span-5">
                <Button
                  size="sm"
                  disabled={pending || !shareCourier.trim()}
                  onClick={() =>
                    run(() =>
                      saveMengantarShareRule({
                        courier: shareCourier,
                        partnerBaseBps: Number(partnerBaseBps),
                        partnerExtraBps: Number(partnerExtraBps),
                        platformTakeBps: Number(platformTakeBps),
                        effectiveFrom: effectiveFrom || null,
                        source: "estimasi",
                      }),
                    )
                  }
                >
                  Simpan aturan estimasi
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      </TabsContent>
      </Tabs>

      <Dialog open={!!rotating} onOpenChange={(o) => !o && setRotating(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Perbarui kunci Mengantar {rotating?.storeName}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Mengantar membuat kunci baru untuk akun toko ini dan kunci lama langsung mati. Kunci baru disimpan terenkripsi dan tidak pernah
            ditampilkan. Selama pembaruan berlangsung, booking toko ini menunggu sebentar.
          </p>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost">Batal</Button>} />
            <Button disabled={pending || !rotating} onClick={() => rotating && run(() => rotateStoreMengantar(rotating.storeId), () => setRotating(null))}>
              Perbarui kunci
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!rec} onOpenChange={(o) => !o && setRec(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rekonsiliasi booking {rec?.orderNumber}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Cari pesanan <span className="font-mono">{rec?.orderNumber}</span> di akun Mengantar toko (kolom tanda tujuan). Jika ada, tempel ORDER_ID atau resinya — data
            diambil ulang dari akun Mengantar toko. Jika tidak ada, lepas booking: pesanan bisa dibooking ulang.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant={mode === "adopt" ? "default" : "ghost"} onClick={() => setMode("adopt")}>
              Ada di Mengantar
            </Button>
            <Button size="sm" variant={mode === "release" ? "default" : "ghost"} onClick={() => setMode("release")}>
              Tidak ada di Mengantar
            </Button>
          </div>
          {mode === "adopt" && (
            <div className="space-y-1">
              <Label htmlFor="mg-ref">ORDER_ID atau resi</Label>
              <Input id="mg-ref" value={reference} onChange={(e) => setReference(e.target.value)} autoComplete="off" />
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="mg-reason">Alasan (wajib, min. {RECONCILE_REASON_MIN} karakter)</Label>
            <Textarea id="mg-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost">Batal</Button>} />
            <Button
              disabled={pending || !rec || reason.trim().length < RECONCILE_REASON_MIN || (mode === "adopt" && !reference.trim())}
              onClick={() =>
                rec &&
                run(
                  () => reconcileMengantarBooking(rec.bookingId, mode === "adopt" ? { reference, reason } : { notAtProvider: true, reason }),
                  () => setRec(null),
                )
              }
            >
              {mode === "adopt" ? "Adopsi dari Mengantar" : "Lepas booking"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
