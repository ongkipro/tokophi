import { readGate } from "@/lib/read-gate";
import Link from "next/link";
import {
  Send,
  ArrowRight,
  ShoppingCart,
  CreditCard,
  Star,
  Repeat,
  CheckCircle2,
  BadgeCheck,
  MessagesSquare,
  SquareKanban,
} from "lucide-react";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { Widget } from "@tokophi/ui/admin/widget";
import { DistributionBar } from "@tokophi/ui/admin/distribution-bar";
import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { Button } from "@tokophi/ui/button";
import { IDR, num, waLink, fillTemplate } from "@tokophi/lib/format";
import { type FollowupType } from "@/lib/types/domain";
import { getLeads, getFollowups, getWaTemplates } from "@/lib/data/crm";
import { getStoreName } from "@/lib/data/store";
import { getSession } from "@/lib/auth";
import { LEAD_BOARD, LEAD_STAGE } from "@/components/admin/keuangan/board-status";
import { TileLink } from "@/components/admin/keuangan/tile-link";

// ---- follow-up type presentation ----
const FU_META: Record<
  FollowupType,
  { label: string; icon: typeof ShoppingCart }
> = {
  keranjang: {
    label: "Keranjang",
    icon: ShoppingCart,
  },
  pembayaran: {
    label: "Pembayaran",
    icon: CreditCard,
  },
  konfirmasi: {
    label: "Konfirmasi",
    icon: CheckCircle2,
  },
  pascabeli: {
    label: "Pasca-beli",
    icon: BadgeCheck,
  },
  repeat: {
    label: "Repeat",
    icon: Repeat,
  },
  ulasan: {
    label: "Ulasan",
    icon: Star,
  },
};

function dueLabel(dueDays: number) {
  if (dueDays === 0) return { text: "Hari ini", late: false };
  if (dueDays < 0) return { text: `Telat ${Math.abs(dueDays)} hari`, late: true };
  return { text: `${dueDays} hari lagi`, late: false };
}

export const dynamic = "force-dynamic";

export default async function CrmPage() {
  const denied = await readGate("customers:read");
  if (denied) return denied;
  const session = await getSession();
  const [LEADS, FOLLOWUPS, WA_TEMPLATES, storeName] = await Promise.all([
    getLeads(),
    getFollowups(),
    getWaTemplates(),
    session ? getStoreName(session.storeId) : Promise.resolve("Toko"),
  ]);
  // ---- derived data ----
  const dueToday = FOLLOWUPS.filter(
    (f) => f.dueDays <= 0 && f.status === "menunggu",
  ).sort((a, b) => a.dueDays - b.dueDays);

  const activeLeads = LEADS.filter(
    (l) => l.stage !== "menang" && l.stage !== "kalah",
  );
  const pipelineValue = activeLeads.reduce((a, l) => a + l.value_idr, 0);
  const wonCount = LEADS.filter((l) => l.stage === "menang").length;

  // ⚠️ "Menang", not "Menang bulan ini": the count is every lead in `menang`, with no date window —
  // `getLeads()` carries no won-at date to window it by. The old label claimed a month it never measured.
  const stats = [
    { label: "Perlu follow-up hari ini", value: num(dueToday.length), hint: "menunggu dikirim", href: "/crm/followup" },
    { label: "Prospek aktif", value: num(activeLeads.length), hint: "belum menang/kalah", href: "/crm/pipeline" },
    { label: "Nilai pipeline", value: IDR(pipelineValue, { compact: true }), hint: "estimasi prospek aktif", href: "/crm/pipeline" },
    { label: "Menang", value: num(wonCount), hint: "prospek jadi pembeli", href: "/crm/pipeline#tahap-menang" },
  ];

  // ---- pipeline split by stage (the board's five columns; `kalah` is off the board) ----
  const funnel = LEAD_BOARD.map((stage) => {
    const rows = LEADS.filter((l) => l.stage === stage);
    return { stage, count: rows.length, value: rows.reduce((a, l) => a + l.value_idr, 0) };
  });

  return (
    <div className="space-y-5">
      <PageHeader icon={MessagesSquare}
        title="CRM"
        desc="Kelola prospek dan follow-up pelanggan lewat WhatsApp."
      >
        <Button
          nativeButton={false}
          className="gap-2"
          render={<Link href="/crm/followup" />}
        >
          <Send aria-hidden className="size-4" /> Mulai follow-up
        </Button>
      </PageHeader>

      {/* stat cards — each opens the screen that lists its rows */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {stats.map((s) => (
          <TileLink key={s.label} href={s.href}>
            <KpiTile label={s.label} value={s.value} caption={s.hint} />
          </TileLink>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Widget icon={Send}
          id="followup-hari-ini"
          title="Perlu follow-up hari ini"
          note={<span className="tabular-nums">{num(dueToday.length)} prospek menunggu dihubungi</span>}
          className="lg:col-span-3"
          action={
            dueToday.length > 0 ? (
              <Button nativeButton={false} variant="ghost" size="sm" render={<Link href="/crm/followup" />}>
                Lihat semua <ArrowRight aria-hidden />
              </Button>
            ) : undefined
          }
        >
          {dueToday.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
              <CheckCircle2 aria-hidden className="size-8 text-success" />
              <p className="text-sm font-medium">Semua sudah ditindaklanjuti</p>
              <p className="text-xs text-muted-foreground">
                Tidak ada follow-up yang tertunda hari ini.
              </p>
            </div>
          ) : (
            <ul className="-mx-2 grid gap-1">
              {dueToday.slice(0, 5).map((f) => {
                const meta = FU_META[f.type];
                const due = dueLabel(f.dueDays);
                const tpl =
                  WA_TEMPLATES.find((t) => t.type === f.type) ?? WA_TEMPLATES[0];
                // `link: ""` — see `followup-client.tsx`. A follow-up row carries no checkout
                // session, so no recovery link exists here; without this an unknown `{{link}}` would
                // go out to a customer verbatim.
                // `tpl?.` — with every template deleted, `WA_TEMPLATES[0]` is undefined and `tpl.body`
                // threw during render: the whole /crm page went 500. `total` is mapped like
                // `followup-client.tsx` does, or `{{total}}` reached the buyer verbatim.
                const message = fillTemplate(tpl?.body ?? "", {
                  nama: f.customer,
                  produk: f.context,
                  no_pesanan: f.context,
                  total: f.context,
                  toko: storeName ?? "Toko",
                  link: "",
                });
                return (
                  <li
                    key={f.id}
                    className="flex min-w-0 items-center gap-3 rounded-lg px-2 py-2.5"
                  >
                    <meta.icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate text-sm font-medium">{f.customer}</span>
                        <span className="text-xs text-muted-foreground">{meta.label}</span>
                        <StatusCell tone={due.late ? "bad" : "warn"} weight="soft" className="tabular-nums">{due.text}</StatusCell>
                      </div>
                      {/* The context line carries the invoice number, its amount, or a day count —
                          30,95px of ink movement per row at 1440px, down a queue of follow-ups. */}
                      <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                        {f.context}
                      </p>
                    </div>
                    <Button
                      nativeButton={false}
                      size="sm"
                      className="shrink-0"
                      render={
                        <a
                          href={waLink(f.phone, message)}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                    >
                      <Send aria-hidden /> Kirim WA
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Widget>

        {/* Each stage is a segment AND a legend row; the row opens the pipeline board at that stage's
            column (an anchor, not a filter: the board has no per-stage filter). */}
        <Widget icon={SquareKanban}
          id="pipeline-ringkas"
          title="Pipeline ringkas"
          note="Sebaran prospek per tahap · nilai estimasi"
          className="lg:col-span-2"
          action={
            <Button nativeButton={false} variant="ghost" size="sm" render={<Link href="/crm/pipeline" />}>
              Lihat pipeline <ArrowRight aria-hidden />
            </Button>
          }
        >
          <DistributionBar
            LinkComponent={Link}
            format={num}
            columns={1}
            emptyLabel="Belum ada prospek."
            segments={funnel.map((f) => ({
              key: f.stage,
              label: `${LEAD_STAGE[f.stage].label} · ${IDR(f.value, { compact: true })}`,
              value: f.count,
              tone: LEAD_STAGE[f.stage].tone,
              icon: LEAD_STAGE[f.stage].icon,
              href: `/crm/pipeline#tahap-${f.stage}`,
            }))}
          />
        </Widget>
      </div>
    </div>
  );
}
