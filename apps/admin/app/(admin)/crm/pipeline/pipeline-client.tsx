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
  type LucideIcon,
} from "lucide-react";

import { PageHeader } from "@/components/admin/page-header";
import { IDR, NO_FIGURE, share, waLink, fillTemplate } from "@tokophi/lib/format";
import {
  type Lead,
  type LeadStage,
  type LeadSource,
  type WaTemplate,
} from "@/lib/types/domain";

import { Card, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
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
import { ConfirmDelete } from "@/components/admin/confirm-delete";
import { createLead, setLeadStage, deleteLead } from "@/lib/actions/crm";

// Board columns (kalah is intentionally excluded — still counted for closing rate).
const COLUMNS: { stage: LeadStage; title: string; accent: string }[] = [
  { stage: "baru", title: "Baru", accent: "bg-slate-400" },
  { stage: "dihubungi", title: "Dihubungi", accent: "bg-blue-500" },
  { stage: "nego", title: "Negosiasi", accent: "bg-amber-500" },
  { stage: "closing", title: "Closing", accent: "bg-violet-500" },
  { stage: "menang", title: "Menang", accent: "bg-emerald-500" },
];

// All stages a lead can be moved to (COLUMNS + the off-board "kalah").
const ALL_STAGES: { stage: LeadStage; title: string }[] = [
  ...COLUMNS.map((c) => ({ stage: c.stage, title: c.title })),
  { stage: "kalah", title: "Kalah" },
];

const SOURCE_META: Record<
  LeadSource,
  { icon: LucideIcon; className: string }
> = {
  WhatsApp: { icon: MessageSquare, className: "text-emerald-600" },
  Instagram: { icon: Camera, className: "text-pink-500" },
  TikTok: { icon: Music2, className: "text-foreground" },
  Referral: { icon: UserPlus, className: "text-blue-500" },
  Marketplace: { icon: Store, className: "text-orange-500" },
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
  const lostCount = LEADS.filter((l) => l.stage === "kalah").length;
  // A closing rate needs closed deals to divide by. With none it was `0`, rendered "0%" — a
  // measurement of "you close nothing" on a pipeline where nothing has been decided yet.
  const closingRate =
    wonCount + lostCount > 0
      ? share((wonCount / (wonCount + lostCount)) * 100, 0)
      : NO_FIGURE;

  return (
    <div>
      <PageHeader
        title="Pipeline"
        desc="Pantau prospek dari chat pertama sampai closing."
      >
        <AddLeadDialog />
      </PageHeader>

      {/* Summary strip */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryStat label="Prospek aktif" value={String(active.length)} />
        <SummaryStat
          label="Nilai pipeline"
          value={IDR(activeValue, { compact: true })}
        />
        <SummaryStat label="Menang" value={String(wonCount)} />
        <SummaryStat label="Tingkat closing" value={closingRate} />
      </div>

      {/* Kanban board */}
      <div className="-mx-1 flex gap-4 overflow-x-auto px-1 pb-2">
        {COLUMNS.map((col) => {
          const leads = LEADS.filter((l) => l.stage === col.stage);
          const total = leads.reduce((sum, l) => sum + l.value_idr, 0);
          return (
            <div key={col.stage} className="flex min-w-[260px] flex-1 flex-col">
              <div className="overflow-hidden rounded-t-xl">
                <div className={`h-1 w-full ${col.accent}`} />
              </div>
              <div className="flex items-center justify-between gap-2 rounded-b-none border-x border-t bg-muted/40 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{col.title}</span>
                  <Badge variant="secondary">{leads.length}</Badge>
                </div>
                <span className="text-xs font-medium tabular-nums text-muted-foreground">
                  {IDR(total, { compact: true })}
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-3 rounded-b-xl border-x border-b bg-muted/20 p-3">
                {leads.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Belum ada prospek
                  </p>
                ) : (
                  leads.map((lead) => <LeadCard key={lead.id} lead={lead} waHref={leadWaHref(lead)} />)
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="py-0">
      <CardContent className="px-4 py-3">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-bold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}

function LeadCard({ lead, waHref }: { lead: Lead; waHref: string }) {
  const { icon: SourceIcon, className: sourceClass } = SOURCE_META[lead.source];
  const canWrite = useCan("crm:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const move = (stage: LeadStage) =>
    start(async () => {
      try {
        await setLeadStage(lead.id, stage);
        toast.success(`${lead.name} dipindah ke ${stage}.`);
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
    <Card className="gap-0 py-0 shadow-xs transition-shadow hover:shadow-md">
      <CardContent className="flex flex-col gap-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-2 min-w-0 flex-1 break-words font-medium leading-tight" title={lead.name}>{lead.name}</p>
          <Badge variant="outline" className="shrink-0 gap-1 font-normal">
            <SourceIcon className={`size-3 ${sourceClass}`} />
            {lead.source}
          </Badge>
        </div>

        <p className="text-sm font-semibold tabular-nums">
          {IDR(lead.value_idr)}
        </p>

        {/* "38 hari lalu" — 5,77px of ink movement per card at 1440px, across a Kanban column of
            twelve cards that all re-render together when a lead is dragged. */}
        <p className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
          <Clock className="size-3" />
          Terakhir kontak: {lastContactLabel(lead.lastContactDaysAgo)}
        </p>

        {lead.note && (
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {lead.note}
          </p>
        )}

        <div className="mt-1 flex items-center justify-between gap-2">
          <Button
            size="xs"
            nativeButton={false}
            className="bg-emerald-600 text-white hover:bg-emerald-700"
            render={
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            <Send />
            WA
          </Button>

          {canWrite && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-xs" aria-label="Aksi prospek" disabled={pending}>
                  <MoreHorizontal />
                </Button>
              }
            />
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Pindah ke tahap</DropdownMenuLabel>
              {ALL_STAGES.filter((s) => s.stage !== lead.stage).map((s) => (
                <DropdownMenuItem key={s.stage} onClick={() => move(s.stage)}>{s.title}</DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setConfirmOpen(true)}>Hapus</DropdownMenuItem>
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
            <Plus />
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
            <Input id="lead-nama" placeholder="mis. Rina Wijaya" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lead-wa">Nomor WhatsApp</Label>
            <Input
              id="lead-wa"
              inputMode="numeric"
              placeholder="mis. 6281234567890"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label>Sumber</Label>
            <div className="flex flex-wrap gap-1.5">
              {SOURCES.map((s) => {
                const { icon: Icon, className } = SOURCE_META[s];
                const selected = s === source;
                return (
                  <Button
                    key={s}
                    type="button"
                    size="sm"
                    variant={selected ? "secondary" : "outline"}
                    onClick={() => setSource(s)}
                  >
                    <Icon className={`size-3.5 ${className}`} />
                    {s}
                  </Button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lead-nilai">Estimasi nilai</Label>
            <Input
              id="lead-nilai"
              inputMode="numeric"
              placeholder="mis. 450000"
              value={nilai}
              onChange={(e) => setNilai(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lead-catatan">Catatan</Label>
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
            {pending ? "Menyimpan…" : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
