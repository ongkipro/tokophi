"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import {
  Plus,
  Send,
  MoreHorizontal,
  MessageSquare,
  Camera,
  Music2,
  UserPlus,
  Store,
  Clock,
  Trash2,
  Loader2,
  Save,
  type LucideIcon,
  SquareKanban,
} from "lucide-react";
import { BoardColumns } from "@tokophi/ui/admin/board-columns";
import { BoardGroup } from "@tokophi/ui/admin/board-group";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { LEAD_BOARD, LEAD_STAGE } from "@/components/admin/keuangan/board-status";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { IDR, NO_FIGURE, share, waLink, fillTemplate } from "@tokophi/lib/format";
import {
  type Lead,
  type LeadStage,
  type LeadSource,
  type WaTemplate,
} from "@/lib/types/domain";

import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@tokophi/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@tokophi/ui/dropdown-menu";
import { useStoreName } from "@/components/admin/store-context";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useCan } from "@/components/admin/permissions";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { createLead, setLeadStage, deleteLead } from "@/lib/actions/crm";

// Board columns = `LEAD_BOARD` (kalah is off the board — still counted for the closing rate, and listed
// in its own folded group under the board so a lost lead can be found and moved back).
// All stages a lead can be moved to (the board's five + "kalah").
const ALL_STAGES: LeadStage[] = [...LEAD_BOARD, "kalah"];

const SOURCE_META: Record<
  LeadSource,
  { icon: LucideIcon; className: string }
> = {
  WhatsApp: { icon: MessageSquare, className: "text-success" },
  Instagram: { icon: Camera, className: "text-primary" },
  TikTok: { icon: Music2, className: "text-foreground" },
  Referral: { icon: UserPlus, className: "text-info" },
  Marketplace: { icon: Store, className: "text-warning" },
};

const SOURCES: LeadSource[] = [
  "WhatsApp",
  "Instagram",
  "TikTok",
  "Referral",
  "Marketplace",
];

function lastContactLabel(daysAgo: number): string {
  return daysAgo <= 0 ? "Hari ini" : `${daysAgo} hari lalu`;
}

export function PipelineClient({ leads: LEADS, templates }: { leads: Lead[]; templates: WaTemplate[] }) {
  const storeName = useStoreName();
  const leadWaHref = (lead: Lead): string => {
    // `link: ""` — see `followup-client.tsx`. A lead has no checkout session, so there is no recovery
    // link to mint; `fillTemplate` would otherwise pass an unknown `{{link}}` through verbatim.
    const msg = fillTemplate(templates[0]?.body ?? "", {
      nama: lead.name,
      produk: "",
      no_pesanan: "",
      total: "",
      toko: storeName,
      link: "",
    });
    return waLink(lead.phone, msg);
  };
  const active = LEADS.filter(
    (l) => l.stage !== "menang" && l.stage !== "kalah",
  );
  const activeValue = active.reduce((sum, l) => sum + l.value_idr, 0);
  const wonCount = LEADS.filter((l) => l.stage === "menang").length;
  const lost = LEADS.filter((l) => l.stage === "kalah");
  const lostCount = lost.length;
  // A closing rate needs closed deals to divide by. With none it was `0`, rendered "0%" — a
  // measurement of "you close nothing" on a pipeline where nothing has been decided yet.
  const closingRate =
    wonCount + lostCount > 0
      ? share((wonCount / (wonCount + lostCount)) * 100, 0)
      : NO_FIGURE;

  return (
    <div>
      <PageHeader icon={SquareKanban}
        title="Pipeline"
        desc="Pantau prospek dari chat pertama sampai closing."
      >
        <AddLeadDialog />
      </PageHeader>

      {/* Summary strip */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile label="Prospek aktif" value={String(active.length)} />
        <KpiTile label="Nilai pipeline" value={IDR(activeValue, { compact: true })} />
        <KpiTile label="Menang" value={String(wonCount)} />
        <KpiTile label="Tingkat closing" value={closingRate} caption="menang ÷ (menang + kalah)" />
      </div>

      {/* Kanban board (UI-BOARD B4 "Papan"): one column per stage, a lead moves through its menu, which
          offers only the other stages. The column's anchor (`#tahap-<stage>`) is what the CRM overview's
          stage legend links to; it rides in `summary` because a board column takes no id of its own. */}
      <BoardColumns
        emptyLabel="Belum ada prospek"
        columns={LEAD_BOARD.map((stage) => {
          const leads = LEADS.filter((l) => l.stage === stage);
          const total = leads.reduce((sum, l) => sum + l.value_idr, 0);
          return {
            key: stage,
            title: LEAD_STAGE[stage].label,
            tone: LEAD_STAGE[stage].tone,
            count: leads.length,
            summary: (
              <>
                <span id={`tahap-${stage}`} className="block scroll-mt-24" aria-hidden />
                Estimasi {IDR(total, { compact: true })}
              </>
            ),
            children: leads.map((lead) => <LeadCard key={lead.id} lead={lead} waHref={leadWaHref(lead)} />),
          };
        })}
      />

      {lost.length > 0 && (
        <BoardGroup
          tone={LEAD_STAGE.kalah.tone}
          title={LEAD_STAGE.kalah.label}
          count={lost.length}
          summary={IDR(lost.reduce((sum, l) => sum + l.value_idr, 0), { compact: true })}
          defaultOpen={false}
          className="mt-4"
        >
          <div className="grid gap-2 px-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
            {lost.map((lead) => <LeadCard key={lead.id} lead={lead} waHref={leadWaHref(lead)} tinted />)}
          </div>
        </BoardGroup>
      )}
    </div>
  );
}

function LeadCard({ lead, waHref, tinted }: { lead: Lead; waHref: string; tinted?: boolean }) {
  const { icon: SourceIcon, className: sourceClass } = SOURCE_META[lead.source];
  const canWrite = useCan("crm:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const move = (stage: LeadStage) =>
    start(async () => {
      try {
        await setLeadStage(lead.id, stage);
        toast.success(`${lead.name} dipindah ke ${LEAD_STAGE[stage].label}.`);
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal memindah tahap — coba lagi."));
      }
    });
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const del = () =>
    start(async () => {
      try {
        await deleteLead(lead.id);
        toast.success("Prospek dihapus.");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menghapus — coba lagi."));
      } finally {
        setConfirmOpen(false);
      }
    });
  return (
    <>
    <Card className={`gap-0 py-0 ${tinted ? "bg-muted/50 shadow-none" : "shadow-xs"}`}>
      <CardContent className="flex flex-col gap-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-2 min-w-0 flex-1 break-words font-medium leading-tight" title={lead.name}>{lead.name}</p>
          <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-muted px-2 text-xs text-muted-foreground">
            <SourceIcon aria-hidden className={`size-3.5 ${sourceClass}`} />
            {lead.source}
          </span>
        </div>

        <p className="text-sm font-semibold tabular-nums">
          {IDR(lead.value_idr)}
        </p>

        {/* "38 hari lalu" — 5,77px of ink movement per card at 1440px, across a Kanban column of
            twelve cards that all re-render together when a lead is dragged. */}
        <p className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
          <Clock aria-hidden className="size-3.5" />
          Terakhir kontak: {lastContactLabel(lead.lastContactDaysAgo)}
        </p>

        {lead.note && (
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {lead.note}
          </p>
        )}

        <div className="mt-1 flex items-center justify-between gap-2">
          <Button
            size="sm"
            nativeButton={false}
            className="max-sm:h-10"
            render={
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            <Send aria-hidden />
            Kirim WA
          </Button>

          {canWrite && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-sm" className="max-sm:size-10" aria-label={`Aksi prospek ${lead.name}`} disabled={pending}>
                  <MoreHorizontal aria-hidden />
                </Button>
              }
            />
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Pindah ke tahap</DropdownMenuLabel>
              {ALL_STAGES.filter((s) => s !== lead.stage).map((s) => {
                const Icon = LEAD_STAGE[s].icon;
                return (
                  <DropdownMenuItem key={s} onClick={() => move(s)}>
                    <Icon aria-hidden /> {LEAD_STAGE[s].label}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setConfirmOpen(true)}><Trash2 aria-hidden /> Hapus</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
        </div>
      </CardContent>
    </Card>
    {/* `deleteLead` is a hard DELETE of the lead row; `wa_messages.lead_id` is a plain FK (no
        cascade), so a lead with logged WA messages is refused by Postgres → the generic error toast. */}
    <ConfirmDelete
      open={confirmOpen}
      onOpenChange={setConfirmOpen}
      title="Hapus prospek?"
      description={`Prospek ${lead.name} dihapus permanen dari pipeline, termasuk catatannya. Data pelanggan di menu Pelanggan tidak ikut terhapus; prospek yang sudah punya riwayat pesan WA tidak bisa dihapus.`}
      onConfirm={del}
      pending={pending}
    />
    </>
  );
}

function AddLeadDialog() {
  const canWrite = useCan("crm:write");
  const [open, setOpen] = React.useState(false);
  const [source, setSource] = React.useState<LeadSource>("WhatsApp");
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [nilai, setNilai] = React.useState("");
  const [note, setNote] = React.useState("");
  const router = useRouter();
  const [pending, start] = useActionTransition();

  const save = () =>
    start(async () => {
      try {
        await createLead({
          name,
          phone,
          source,
          valueIdr: Number(nilai.replace(/\D/g, "")) || 0,
          note,
        });
        toast.success("Prospek ditambahkan.");
        setName(""); setPhone(""); setNilai(""); setNote(""); setSource("WhatsApp");
        setOpen(false);
        router.refresh();
      } catch (e) {
        toast.error(refusalOr(e, e instanceof Error ? e.message : "Gagal menambah prospek."));
      }
    });

  if (!canWrite) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <Plus aria-hidden />
            Tambah prospek
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Tambah prospek</DialogTitle>
          <DialogDescription>
            Catat prospek baru dari chat, DM, atau referral.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="lead-nama">Nama</Label>
            <Input id="lead-nama" placeholder="mis. Rina Wijaya" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lead-wa">Nomor WhatsApp (opsional)</Label>
            <Input
              id="lead-wa"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="mis. 6281234567890"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <span id="lead-sumber" className="text-sm leading-none font-medium">Sumber</span>
            <div role="group" aria-labelledby="lead-sumber" className="flex flex-wrap gap-1.5">
              {SOURCES.map((s) => {
                const { icon: Icon, className } = SOURCE_META[s];
                const selected = s === source;
                return (
                  <Button
                    key={s}
                    type="button"
                    size="sm"
                    variant={selected ? "secondary" : "outline"}
                    aria-pressed={selected}
                    onClick={() => setSource(s)}
                  >
                    <Icon aria-hidden className={`size-3.5 ${className}`} />
                    {s}
                  </Button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lead-nilai">Estimasi nilai (opsional)</Label>
            <Input
              id="lead-nilai"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Rupiah, angka saja — mis. 450000"
              value={nilai}
              onChange={(e) => setNilai(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lead-catatan">Catatan (opsional)</Label>
            <Textarea
              id="lead-catatan"
              placeholder="mis. Tanya stok kaos ukuran XL"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline">Tutup</Button>} />
          <Button disabled={pending || !name.trim()} onClick={save}>
            {pending ? <Loader2 aria-hidden className="animate-spin" /> : <Save aria-hidden />}
            {pending ? "Menyimpan…" : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
