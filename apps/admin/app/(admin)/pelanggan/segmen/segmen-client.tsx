"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import {
  Users, TrendingDown, Plus, MoreHorizontal,
  Crown, UserPlus, Sparkles, MapPin, AlertTriangle, Pencil, Trash2, Save,
  Layers,
} from "lucide-react";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { saveSegment, deleteSegment } from "@/lib/actions/segments";
import { describeRule, parseSegmentRule, segmentRuleError, type SegmentRule } from "@/lib/segment-rule";
import { num } from "@tokophi/lib/format";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { useCan } from "@/components/admin/permissions";
import { type CustSegment } from "@/lib/types/domain";

import { Card } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@tokophi/ui/dialog";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";

/** The segment's glyph, picked from its name. Plain and muted (volum contract: no tinted icon tiles). */
function segmentVisual(name: string): { Icon: typeof Users } {
  const n = name.toLowerCase();
  if (n.includes("vip")) return { Icon: Crown };
  if (n.includes("loyal")) return { Icon: Sparkles };
  if (n.includes("baru")) return { Icon: UserPlus };
  if (n.includes("belum")) return { Icon: AlertTriangle };
  if (n.includes("churn") || n.includes("risiko")) return { Icon: TrendingDown };
  if (n.includes("kota")) return { Icon: MapPin };
  return { Icon: Users };
}

function SegmentActions({ segment }: { segment: CustSegment }) {
  const router = useRouter();
  const canWrite = useCan("crm:write");
  const [pending, startTransition] = useActionTransition();
  const [editOpen, setEditOpen] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const remove = () =>
    startTransition(async () => {
      try {
        await deleteSegment(segment.id);
        toast.success(`Segmen "${segment.name}" dihapus`);
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menghapus segmen"));
      } finally {
        setConfirmOpen(false);
      }
    });
  // Edit and Hapus are the whole menu, so a reader gets no button that opens an empty list.
  if (!canWrite) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="max-sm:size-11" aria-label={`Aksi segmen ${segment.name}`} />}>
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canWrite && <DropdownMenuItem onClick={() => setEditOpen(true)}><Pencil /> Edit</DropdownMenuItem>}
          {canWrite && <DropdownMenuSeparator />}
          {canWrite && <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setConfirmOpen(true)}><Trash2 /> Hapus</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {editOpen && <SegmentDialog segment={segment} onOpenChange={setEditOpen} />}
      {/* `deleteSegment` is a hard DELETE of the segment row only — customers are never touched
          (a segment is a rule, it never holds members). Say exactly that. */}
      <ConfirmDelete
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Hapus segmen?"
        description={`Segmen "${segment.name}" dihapus permanen. Pelanggan di dalamnya tidak ikut terhapus.`}
        onConfirm={remove}
        pending={pending}
      />
    </>
  );
}

type NumKey = Exclude<keyof SegmentRule, "city">;
const NUM_FIELDS: { key: NumKey; label: string; placeholder: string }[] = [
  { key: "minOrders", label: "Pesanan minimal", placeholder: "mis. 2" },
  { key: "maxOrders", label: "Pesanan maksimal", placeholder: "0 = belum" },
  { key: "minSpent", label: "Belanja minimal (Rp)", placeholder: "mis. 1000000" },
  { key: "activeDays", label: "Belanja dalam … hari", placeholder: "mis. 30" },
  { key: "idleDays", label: "Tidak belanja … hari", placeholder: "mis. 60" },
];
const PRESETS: { label: string; name: string; rule: SegmentRule }[] = [
  { label: "Pembeli berulang", name: "Pembeli berulang", rule: { minOrders: 2 } },
  { label: "Lama tidak belanja", name: "Lama tidak belanja", rule: { idleDays: 60 } },
  { label: "Belum pernah pesan", name: "Belum pernah pesan", rule: { maxOrders: 0 } },
];
type RuleForm = Record<keyof SegmentRule, string>;
const toForm = (r: SegmentRule | null): RuleForm => ({
  minOrders: String(r?.minOrders ?? ""), maxOrders: String(r?.maxOrders ?? ""), minSpent: String(r?.minSpent ?? ""),
  activeDays: String(r?.activeDays ?? ""), idleDays: String(r?.idleDays ?? ""), city: r?.city ?? "",
});
const toRule = (f: RuleForm) =>
  parseSegmentRule({ city: f.city, ...Object.fromEntries(NUM_FIELDS.filter((x) => f[x.key] !== "").map((x) => [x.key, Number(f[x.key])])) });

// One dialog for create and edit. Mounted only while open, so the fields seed fresh each time.
function SegmentDialog({ segment, onOpenChange }: { segment?: CustSegment; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [name, setName] = React.useState(segment?.name ?? "");
  const [description, setDescription] = React.useState(segment?.description ?? "");
  const [form, setForm] = React.useState(() => toForm(segment?.rule ?? null));
  const rule = toRule(form);
  const error = segmentRuleError(rule);
  const save = () =>
    start(async () => {
      try {
        const r = await saveSegment({ id: segment?.id, name, description, rule });
        if (!r.ok) {
          toast.error(r.error ?? "Gagal menyimpan segmen.");
          return;
        }
        toast.success(segment ? "Segmen diperbarui." : "Segmen dibuat.");
        onOpenChange(false);
        router.refresh();
      } catch (e) {
        toast.error(refusalOr(e, "Gagal menyimpan segmen."));
      }
    });
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{segment ? "Edit segmen" : "Buat segmen baru"}</DialogTitle>
          <DialogDescription>Isi syarat yang Anda perlukan saja. Pelanggan harus memenuhi semuanya.</DialogDescription>
        </DialogHeader>
        <form id="segmen-form" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
          {!segment && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Contoh segmen">
              {PRESETS.map((p) => (
                <Button key={p.label} type="button" variant="outline" size="sm" className="max-sm:h-11" onClick={() => { setName(p.name); setForm(toForm(p.rule)); }}>
                  {p.label}
                </Button>
              ))}
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor="seg-nama">Nama segmen</Label>
            <Input id="seg-nama" autoComplete="off" required maxLength={80} placeholder="mis. Pelanggan setia" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <fieldset className="grid grid-cols-2 items-end gap-x-3 gap-y-4">
            <legend className="sr-only">Syarat</legend>
            {NUM_FIELDS.map((f) => (
              <div key={f.key} className="grid gap-2">
                <Label htmlFor={`seg-${f.key}`}>{f.label}</Label>
                <Input id={`seg-${f.key}`} inputMode="numeric" autoComplete="off" maxLength={13} placeholder={f.placeholder} value={form[f.key]}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value.replace(/\D/g, "") })} />
              </div>
            ))}
            <div className="grid gap-2">
              <Label htmlFor="seg-city">Kota</Label>
              <Input id="seg-city" autoComplete="off" maxLength={80} placeholder="mis. Bandung" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </div>
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="grid gap-2">
            <Label htmlFor="seg-desc">Catatan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            <Textarea id="seg-desc" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </div>
        </form>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Tutup</Button>} />
          <Button type="submit" form="segmen-form" disabled={pending || !name.trim() || !!error}><Save aria-hidden /> {pending ? "Menyimpan…" : "Simpan"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SegmentCard({ segment }: { segment: CustSegment }) {
  const { Icon } = segmentVisual(segment.name);
  return (
    <Card className="gap-3 p-4">
      <div className="flex items-start gap-2">
        <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <p className="line-clamp-2 min-w-0 flex-1 font-medium break-words" title={segment.name}>{segment.name}</p>
        <SegmentActions segment={segment} />
      </div>
      {segment.rule ? (
        <>
          <p className="text-2xl font-semibold tabular-nums">
            {num(segment.members ?? 0)} <span className="text-sm font-normal text-muted-foreground">pelanggan</span>
          </p>
          <p className="text-sm text-muted-foreground">{describeRule(segment.rule).join(" · ")}</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Catatan saja. Isi syaratnya untuk menghitung anggota.</p>
      )}
      {segment.description && <p className="text-xs break-words text-muted-foreground">{segment.description}</p>}
      {segment.rule && (
        <Button variant="outline" size="sm" className="mt-auto w-fit max-sm:h-11" nativeButton={false} render={<Link href={`/pelanggan?segmen=${segment.id}`} />}>
          <Users aria-hidden /> Lihat pelanggan
        </Button>
      )}
    </Card>
  );
}

export function SegmenClient({ segments }: { segments: CustSegment[] }) {
  const canWrite = useCan("crm:write");
  const [createOpen, setCreateOpen] = React.useState(false);
  const empty = segments.length === 0;

  return (
    <div>
      <PageHeader icon={Layers} title="Segmen" desc="Kelompok pelanggan menurut syarat yang Anda tentukan.">
        {canWrite && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus /> Buat segmen
          </Button>
        )}
      </PageHeader>
      {createOpen && <SegmentDialog onOpenChange={setCreateOpen} />}

      {/* Grid segmen. There is no search or filter on this screen, so `kosong` is the only empty
          state it can reach — and for a staff user the create button does not exist, which is why
          the CTA is swapped for the sentence naming who can make one. */}
      {empty ? (
        <EmptyState
          card
          icon={Users}
          title="Belum ada segmen"
          desc={
            canWrite
              ? "Tentukan syaratnya, misalnya pembeli berulang atau yang lama tidak belanja. Anggotanya dihitung otomatis."
              : "Segmen mengelompokkan pelanggan toko menurut syarat. Minta Owner atau Admin toko membuat yang pertama."
          }
          action={canWrite ? { label: "Buat segmen", icon: Plus, onClick: () => setCreateOpen(true) } : undefined}
          secondary={{ label: "Lihat pelanggan", href: "/pelanggan" }}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {segments.map((segment) => (
            <SegmentCard key={segment.id} segment={segment} />
          ))}
        </div>
      )}
    </div>
  );
}
