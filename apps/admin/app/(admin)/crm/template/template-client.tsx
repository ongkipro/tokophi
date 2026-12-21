"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import {
  Plus, MoreHorizontal, Pencil, Copy, Trash2, MessageSquare,
  ShoppingCart, CreditCard, PackageCheck, Star, Repeat, Megaphone, Check, Loader2, Save,
  MessageSquareText,
} from "lucide-react";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { EmptyState } from "@tokophi/ui/admin/empty-state";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { fillTemplate } from "@tokophi/lib/format";
import { useCan } from "@/components/admin/permissions";
import { createWaTemplate, updateWaTemplate, deleteWaTemplate } from "@/lib/actions/crm";
import { type WaTemplate, type FollowupType } from "@/lib/types/domain";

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

type TemplType = FollowupType | "broadcast";

// A template's JENIS is a category, not a state: glyph + word on a neutral chip (UI-BOARD). It used to
// wear status colours (red for "Pembayaran"), which read as a verdict on a message.
const typeMeta: Record<TemplType, { label: string; icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }> }> = {
  keranjang: { label: "Keranjang", icon: ShoppingCart },
  pembayaran: { label: "Pembayaran", icon: CreditCard },
  konfirmasi: { label: "Konfirmasi", icon: PackageCheck },
  pascabeli: { label: "Pasca-beli", icon: MessageSquare },
  ulasan: { label: "Ulasan", icon: Star },
  repeat: { label: "Repeat", icon: Repeat },
  broadcast: { label: "Broadcast", icon: Megaphone },
};

// Placeholder tokens + short gloss for the "Variabel tersedia" strip / insert chips.
const VARIABLES: { token: string; gloss: string }[] = [
  { token: "{{nama}}", gloss: "nama pelanggan" },
  { token: "{{produk}}", gloss: "nama produk" },
  { token: "{{no_pesanan}}", gloss: "nomor pesanan" },
  { token: "{{total}}", gloss: "total tagihan" },
  { token: "{{toko}}", gloss: "nama toko" },
  // Only substituted on the `keranjang` template — it is the one message that HAS a cart to return
  // to. Left in the shared list on purpose: a merchant who puts it in another template sees an empty
  // substitution in the preview rather than a literal `{{link}}` going out to a customer.
  { token: "{{link}}", gloss: "link lanjutkan pesanan (keranjang)" },
];

// Sample values for the live-preview chat bubble.
const PREVIEW_VARS = {
  nama: "Rina",
  produk: "Kopi Arabika Gayo",
  no_pesanan: "#INV-4821",
  total: "Rp275.000",
  toko: "Toko Anda",
  // Shaped like the real thing (`https://<host>/checkout?r=<jwt>`) but obviously a sample — a
  // merchant editing the template must see how much room the URL takes in the bubble.
  link: "https://toko-anda.tokophi.id/checkout?r=eyJhbGciOi…",
};

const JENIS: TemplType[] = ["keranjang", "pembayaran", "konfirmasi", "pascabeli", "ulasan", "repeat", "broadcast"];

function TypeBadge({ type }: { type: TemplType }) {
  const meta = typeMeta[type];
  const Icon = meta.icon;
  return (
    <span className="inline-flex h-6 w-fit items-center gap-1 rounded-md bg-muted px-2 text-xs font-medium text-muted-foreground">
      <Icon aria-hidden className="size-3.5" /> {meta.label}
    </span>
  );
}

// Renders WhatsApp *bold* markers as actual bold, preserving the asterisks-free look per segment.
function renderBody(text: string) {
  const parts = text.split(/(\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <strong key={i} className="font-semibold">{part.slice(1, -1)}</strong>;
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function CardActions({ t }: { t: WaTemplate }) {
  const canWrite = useCan("crm:write");
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [editOpen, setEditOpen] = React.useState(false);

  const dup = () =>
    start(async () => {
      try {
        await createWaTemplate({ name: `${t.name} (salinan)`, type: t.type, body: t.body });
        toast.success("Template diduplikat.");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menduplikat — coba lagi."));
      }
    });
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const del = () =>
    start(async () => {
      try {
        await deleteWaTemplate(t.id);
        toast.success("Template dihapus.");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menghapus — coba lagi."));
      } finally {
        setConfirmOpen(false);
      }
    });

  if (!canWrite) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="max-sm:size-10" aria-label={`Aksi template ${t.name}`} disabled={pending} />}>
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setEditOpen(true)}><Pencil aria-hidden /> Edit</DropdownMenuItem>
          <DropdownMenuItem onClick={dup}><Copy aria-hidden /> Duplikat</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" disabled={pending} onClick={() => setConfirmOpen(true)}><Trash2 aria-hidden /> Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {editOpen && <TemplateDialog initial={t} onOpenChange={setEditOpen} />}
      {/* `deleteWaTemplate` is a hard DELETE of the template row — no FK points at it, so nothing
          else is touched; it just stops being offered to follow-up and broadcast. */}
      <ConfirmDelete
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Hapus template?"
        description={`Template "${t.name}" dihapus permanen dan tidak bisa dipakai lagi untuk follow-up maupun broadcast. Pesan yang sudah terkirim tidak terpengaruh.`}
        onConfirm={del}
        pending={pending}
      />
    </>
  );
}

function TemplateCard({ t }: { t: WaTemplate }) {
  const filled = fillTemplate(t.body, PREVIEW_VARS);
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="flex items-start justify-between gap-2 p-4 pb-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="line-clamp-2 break-words font-medium leading-tight" title={t.name}>{t.name}</p>
          <TypeBadge type={t.type} />
        </div>
        <CardActions t={t} />
      </div>

      {/* WhatsApp-style chat preview */}
      <div className="mx-4 rounded-lg bg-muted/50 p-4">
        <div className="relative max-w-[92%] rounded-lg rounded-tl-sm bg-success/10 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground shadow-sm">
          {/* bubble tail */}
          <span className="absolute -left-1 top-0 size-3 rotate-45 rounded-sm bg-success/10" aria-hidden />
          {renderBody(filled)}
        </div>
      </div>

      <div className="flex items-center gap-1.5 px-4 py-3 text-xs text-muted-foreground">
        <MessageSquare aria-hidden className="size-3.5" />
        {t.type === "broadcast" ? "Dipakai untuk broadcast massal" : "Dipakai di follow-up otomatis"}
      </div>
    </Card>
  );
}

// One dialog serves both create (no `initial`) and edit. Mounted only while open (parents gate on
// their open flag), so useState seeds fresh from `initial` each time — a cancelled edit never leaks.
function TemplateDialog({
  initial, onOpenChange,
}: { initial?: WaTemplate; onOpenChange: (o: boolean) => void }) {
  const editing = !!initial;
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [name, setName] = React.useState(initial?.name ?? "");
  const [jenis, setJenis] = React.useState<TemplType>(initial?.type ?? "keranjang");
  const [body, setBody] = React.useState(initial?.body ?? "");
  const meta = typeMeta[jenis];
  const JenisIcon = meta.icon;

  const save = () =>
    start(async () => {
      try {
        if (editing) await updateWaTemplate(initial!.id, { name, type: jenis, body });
        else await createWaTemplate({ name, type: jenis, body });
        toast.success(editing ? "Template diperbarui." : "Template dibuat.");
        onOpenChange(false);
        router.refresh();
      } catch (e) {
        toast.error(refusalOr(e, e instanceof Error ? e.message : "Gagal menyimpan template."));
      }
    });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit template" : "Buat template baru"}</DialogTitle>
          <DialogDescription>
            Susun pesan siap-pakai. Sisipkan variabel agar tiap pesan terisi otomatis sesuai pelanggan.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-1">
          <div className="grid gap-2">
            <Label htmlFor="tpl-nama">Nama template</Label>
            <Input id="tpl-nama" placeholder="mis. Pengingat pembayaran" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="grid gap-2">
            <span id="tpl-jenis" className="text-sm leading-none font-medium">Jenis</span>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" aria-labelledby="tpl-jenis tpl-jenis-value" className="justify-start gap-2 font-normal">
                    <JenisIcon aria-hidden className="size-4" /> <span id="tpl-jenis-value">{meta.label}</span>
                  </Button>
                }
              />
              <DropdownMenuContent align="start" className="w-48">
                {JENIS.map((j) => {
                  const m = typeMeta[j];
                  const Icon = m.icon;
                  return (
                    <DropdownMenuItem key={j} onClick={() => setJenis(j)}>
                      <Icon aria-hidden /> <span className="flex-1">{m.label}</span>
                      {j === jenis && <Check aria-hidden className="size-4 text-primary" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="tpl-isi">Isi pesan</Label>
            {/* Click a token to append it to the message. */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sisipkan variabel">
              {VARIABLES.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  onClick={() => setBody((b) => b + v.token)}
                  title={`Sisipkan ${v.gloss}`}
                  className="inline-flex h-8 items-center rounded-md bg-muted px-2 font-mono text-xs text-muted-foreground transition-colors outline-none hover:bg-muted/70 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {v.token}
                </button>
              ))}
            </div>
            <Textarea
              id="tpl-isi"
              className="min-h-32 font-mono text-sm"
              placeholder="Halo kak {{nama}} 👋, pesanan {{no_pesanan}} sebesar {{total}} menunggu pembayaran… — {{toko}}"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Gunakan <span className="font-mono">*teks*</span> untuk menebalkan tulisan seperti di WhatsApp.
            </p>
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline">Tutup</Button>} />
          <Button disabled={pending || !name.trim() || !body.trim()} onClick={save}>
            {pending ? <Loader2 aria-hidden className="animate-spin" /> : <Save aria-hidden />}
            {pending ? "Menyimpan…" : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TemplateClient({ templates }: { templates: WaTemplate[] }) {
  const canWrite = useCan("crm:write");
  const [createOpen, setCreateOpen] = React.useState(false);
  const empty = templates.length === 0;

  return (
    <div>
      <PageHeader icon={MessageSquareText}
        title="Template WhatsApp"
        desc="Pesan siap-pakai untuk follow-up dan broadcast ke pelanggan."
      >
        {canWrite && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden /> Buat template
          </Button>
        )}
      </PageHeader>
      {createOpen && <TemplateDialog onOpenChange={setCreateOpen} />}

      {/* Variabel tersedia — reference for templates that exist. With none, it is documentation for
          a feature the store has no instance of, and the editor dialog already offers the same
          tokens as insert chips at the moment they are useful. */}
      {!empty && (
        <div className="mb-5 flex flex-col gap-2.5 rounded-lg bg-card p-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5">
          <span className="text-sm font-medium">Variabel tersedia</span>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {VARIABLES.map((v) => (
              <span key={v.token} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                  {v.token}
                </code>
                {v.gloss}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* No search or filter on this screen, so `kosong` is the only empty state it can reach. */}
      {empty ? (
        <EmptyState
          card
          icon={MessageSquare}
          title="Belum ada template"
          desc={
            canWrite
              ? "Template adalah pesan siap-pakai yang terisi sendiri dengan nama pembeli, nomor pesanan, dan totalnya — dipakai saat menindaklanjuti pesanan dan mengirim broadcast."
              : "Template adalah pesan siap-pakai untuk menindaklanjuti pesanan dan mengirim broadcast. Minta Owner atau Admin toko membuat yang pertama."
          }
          action={canWrite ? { label: "Buat template", icon: Plus, onClick: () => setCreateOpen(true) } : undefined}
          secondary={{ label: "Lihat follow-up", href: "/crm/followup" }}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {templates.map((t) => (
            <TemplateCard key={t.id} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}
