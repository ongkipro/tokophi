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
import { createSegment, updateSegment, deleteSegment } from "@/lib/actions/segments";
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
      {editOpen && <EditSegmentDialog segment={segment} onOpenChange={setEditOpen} />}
      {/* `deleteSegment` is a hard DELETE of the segment row only — customers are never touched
          (a segment holds a name and a description, not members). Say exactly that. */}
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

// Mounted only while open, so the fields seed fresh from the segment each time.
function EditSegmentDialog({ segment, onOpenChange }: { segment: CustSegment; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [name, setName] = React.useState(segment.name);
  const [description, setDescription] = React.useState(segment.description);
  const save = () =>
    start(async () => {
      const r = await updateSegment(segment.id, { name, description });
      if (r.ok) { toast.success("Segmen diperbarui."); onOpenChange(false); router.refresh(); }
      else toast.error(r.error ?? "Gagal menyimpan.");
    });
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit segmen</DialogTitle>
          <DialogDescription>Ubah nama dan deskripsi segmen.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="seg-nama">Nama</Label>
            <Input id="seg-nama" autoComplete="off" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="seg-desc">Deskripsi <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            <Textarea id="seg-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </div>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Tutup</Button>} />
          <Button disabled={pending || !name.trim()} onClick={save}><Save aria-hidden /> {pending ? "Menyimpan…" : "Simpan"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SegmentCard({ segment }: { segment: CustSegment }) {
  const { Icon } = segmentVisual(segment.name);

  return (
    <Card className="gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <Icon aria-hidden className="mt-1 size-5 shrink-0 text-primary" />
        <SegmentActions segment={segment} />
      </div>

      <div>
        <p className="line-clamp-2 break-words font-medium" title={segment.name}>{segment.name}</p>
      </div>

      <p className="text-xs text-muted-foreground">{segment.description}</p>
    </Card>
  );
}

// Mounted only while open (both the header button and the empty state's CTA open the SAME dialog),
// so the fields reset for free on close.
function CreateSegmentDialog({ onOpenChange }: { onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [desc, setDesc] = React.useState("");
  const [pending, startTransition] = useActionTransition();
  const create = () => {
    if (!name.trim()) {
      toast.error("Nama segmen wajib diisi");
      return;
    }
    startTransition(async () => {
      try {
        await createSegment({ name, description: desc });
        toast.success("Segmen dibuat");
        onOpenChange(false);
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal membuat segmen"));
      }
    });
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Buat segmen baru</DialogTitle>
          <DialogDescription>
            Beri nama dan catatan siapa yang termasuk di dalamnya.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-1">
          <div className="grid gap-2">
            <Label htmlFor="segmen-nama">Nama segmen</Label>
            <Input id="segmen-nama" placeholder="mis. Pelanggan Setia" autoComplete="off" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="segmen-deskripsi">Deskripsi <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            <Textarea id="segmen-deskripsi" placeholder="Jelaskan siapa yang termasuk dalam segmen ini." rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline">Batal</Button>} />
          <Button onClick={create} disabled={pending}><Save aria-hidden /> {pending ? "Menyimpan…" : "Simpan"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SegmenClient({ segments }: { segments: CustSegment[] }) {
  const canWrite = useCan("crm:write");
  const [createOpen, setCreateOpen] = React.useState(false);
  const empty = segments.length === 0;

  return (
    <div>
      <PageHeader icon={Layers} title="Segmen" desc="Catatan kelompok pelanggan toko Anda.">
        {canWrite && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus /> Buat segmen
          </Button>
        )}
      </PageHeader>
      {createOpen && <CreateSegmentDialog onOpenChange={setCreateOpen} />}

      {!empty && (
        <p className="mb-4 text-sm text-muted-foreground">
          Segmen di sini berupa catatan nama dan deskripsi, belum menghitung anggotanya. Untuk jumlah pelanggan Baru, Reguler, Loyal,
          dan VIP, buka{" "}
          <Link href="/pelanggan" className="font-medium text-foreground underline underline-offset-4">Pelanggan</Link>.
        </p>
      )}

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
              ? "Catat kelompok pelanggan yang ingin Anda perhatikan, misalnya pelanggan kota besar atau pembeli grosir."
              : "Segmen mencatat kelompok pelanggan toko. Minta Owner atau Admin toko membuat yang pertama."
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
