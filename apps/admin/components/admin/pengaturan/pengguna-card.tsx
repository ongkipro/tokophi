"use client";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { toast } from "sonner";
import { UserPlus, MoreHorizontal, Copy, Check, UsersIcon, TriangleAlert, MessageSquare } from "lucide-react";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Badge } from "@tokophi/ui/badge";
import { Avatar, AvatarFallback } from "@tokophi/ui/avatar";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@tokophi/ui/dialog";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";
import { useCan } from "@/components/admin/permissions";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { dateShort } from "@tokophi/lib/format";
import { ROLE_LABEL } from "@/lib/rbac-policy";
import {
  getStoreUsers, inviteStoreUser, setStoreUserRole, removeStoreUser, resetPendingInvitePassword,
  type StoreUserRow, type ManageableRole, type InviteResult,
} from "@/lib/actions/users";

// ROLE_LABEL comes from `lib/rbac-policy` — the local copy here knew four of the six roles, so an
// Advertiser / Customer Service member rendered an EMPTY badge and toasts said "advertiser" / "cs".
const ROLE_BADGE: Record<string, "default" | "secondary" | "outline"> = {
  owner: "default", admin: "secondary", staff: "outline", gudang: "outline",
  advertiser: "outline", cs: "outline",
};
const fmtTanggal = (iso: string) => dateShort(new Date(iso).getTime());
// One line per role saying what the role can DO — pickers that only show a name make the seller
// guess, and a wrong guess here hands out real capabilities (owner request 2026-08-24: +Advertiser,
// +Customer Service, "sempurnakan ui/ux"). Keep in step with ROLE_CAPS in lib/rbac-policy.ts.
const MANAGEABLE: { role: ManageableRole; label: string; desc: string }[] = [
  { role: "admin", label: "Admin", desc: "Semua operasional — kecuali pengaturan toko & kredensial iklan." },
  { role: "staff", label: "Staf", desc: "Menjalankan toko: produk, pesanan, pelanggan, konten, chat." },
  { role: "gudang", label: "Staf Gudang", desc: "Hanya stok & pembelian (purchase order)." },
  { role: "advertiser", label: "Advertiser", desc: "Pemasaran: pixel/CAPI & feed iklan, promo, konten, media." },
  { role: "cs", label: "Customer Service", desc: "Layanan pembeli: pesanan, pelanggan, CRM, chat." },
];

type RevealedCredential = { email: string; password: string; title: string };

export function PenggunaCard() {
  const canManage = useCan("settings:write");
  const [rows, setRows] = React.useState<StoreUserRow[] | null>(null);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [pending, start] = useActionTransition();
  // Who is about to lose access. "Keluarkan" used to run straight from the menu item — one
  // mis-tap and a team member was locked out (TASKS Epic 1: no silent destructive clicks).
  const [removing, setRemoving] = React.useState<{ userId: string; email: string } | null>(null);
  const [resetting, setResetting] = React.useState<{ userId: string; email: string } | null>(null);
  const [revealed, setRevealed] = React.useState<RevealedCredential | null>(null);

  const load = React.useCallback(() => {
    getStoreUsers().then(setRows).catch(() => setRows([]));
  }, []);
  React.useEffect(load, [load]);

  const changeRole = (userId: string, role: ManageableRole) =>
    start(async () => {
      const r = await setStoreUserRole(userId, role);
      if (r.ok) { toast.success("Peran diperbarui."); load(); }
      else toast.error(r.error ?? "Gagal memperbarui peran.");
    });
  const remove = (userId: string) =>
    start(async () => {
      const r = await removeStoreUser(userId);
      if (r.ok) { toast.success("Anggota dikeluarkan."); load(); }
      else toast.error(r.error ?? "Gagal mengeluarkan anggota.");
      setRemoving(null);
    });
  const resetInvite = (userId: string) =>
    start(async () => {
      const r = await resetPendingInvitePassword(userId);
      setResetting(null);
      if (r.ok) {
        setRevealed({ email: r.email, password: r.password, title: "Kata sandi sementara baru" });
        load();
      } else {
        toast.error(r.error);
      }
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle><UsersIcon aria-hidden />Pengguna &amp; Peran</CardTitle>
        <CardDescription>Kelola anggota tim yang memiliki akses ke dasbor toko.</CardDescription>
        {canManage && (
          <CardAction>
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              <UserPlus /> Undang pengguna
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="grid gap-2">
        {rows === null ? (
          <p className="py-4 text-sm text-muted-foreground">Memuat anggota…</p>
        ) : (
          rows.map((m) => (
            <div key={m.userId} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border/60 bg-background/40 p-3">
              <Avatar>
                <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                  {(m.name || m.email).slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {m.name || "—"}
                  {m.isSelf && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(Anda)</span>}
                </p>
                <p className="truncate text-xs text-muted-foreground">{m.email}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 max-md:basis-full max-md:justify-end">
                {/* Only the NULL case is rendered. A stamp proves they signed in; its absence proves
                    they never have — but rows written before Task 5.3 carry the invite's own timestamp,
                    so "sudah masuk" is not a claim this data can support. */}
                {m.acceptedAt === null && <Badge variant="outline">Belum pernah masuk</Badge>}
                <Badge variant={ROLE_BADGE[m.role]}>{ROLE_LABEL[m.role]}</Badge>
                {canManage && m.role !== "owner" && m.acceptedAt === null && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="max-md:min-h-11 max-md:min-w-11"
                    disabled={pending}
                    onClick={() => setResetting({ userId: m.userId, email: m.email })}
                  >
                    Reset sandi
                  </Button>
                )}
                {canManage && m.role !== "owner" && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="max-md:min-h-11 max-md:min-w-11"
                          aria-label="Aksi anggota"
                          disabled={pending}
                        />
                      }
                    >
                      <MoreHorizontal />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuLabel>Ubah peran</DropdownMenuLabel>
                      {MANAGEABLE.filter((r) => r.role !== m.role).map((r) => (
                        <DropdownMenuItem key={r.role} onClick={() => changeRole(m.userId, r.role)}>{r.label}</DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => setRemoving({ userId: m.userId, email: m.email })}>Keluarkan</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          ))
        )}

        {/* Role reference */}
        <div className="mt-1 rounded-lg border border-border/60 bg-muted/40 p-3 text-xs text-muted-foreground">
          <p className="mb-1.5 font-medium text-foreground">Peran</p>
          <ul className="grid gap-1">
            {/* Rendered from MANAGEABLE so this box cannot disagree with the picker again: it said
                "Admin — … dan pengaturan" (Admin has no settings:write) and listed 3 of 6 roles. */}
            <li><span className="font-medium text-foreground">{ROLE_LABEL.owner}</span> — akses penuh, termasuk pengaturan toko, rekening, dan tagihan langganan.</li>
            {MANAGEABLE.map((r) => (
              <li key={r.role}><span className="font-medium text-foreground">{r.label}</span> — {r.desc}</li>
            ))}
          </ul>
        </div>
        <ConfirmDelete
          open={removing !== null}
          onOpenChange={(open) => { if (!open) setRemoving(null); }}
          title="Keluarkan anggota?"
          description={`${removing?.email ?? "Anggota ini"} langsung kehilangan akses ke Dashboard Seller toko ini. Akunnya tidak dihapus — Anda bisa mengundangnya lagi kapan saja.`}
          confirmLabel="Ya, keluarkan"
          onConfirm={() => removing && remove(removing.userId)}
          pending={pending}
        />
        <Dialog open={resetting !== null} onOpenChange={(open) => { if (!open && !pending) setResetting(null); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Buat kata sandi sementara baru?</DialogTitle>
              <DialogDescription>
                Kata sandi sementara lama untuk {resetting?.email ?? "anggota ini"} akan langsung diganti dengan yang baru.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" className="max-md:min-h-11" disabled={pending}>Batal</Button>} />
              <Button className="max-md:min-h-11" disabled={pending} onClick={() => resetting && resetInvite(resetting.userId)}>
                {pending ? "Membuat…" : "Ya, buat sandi baru"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
      <CardFooter className="justify-end">
        <p className="mr-auto text-xs text-muted-foreground">
          <span className="tabular-nums">{rows?.length ?? 0}</span> anggota tim
        </p>
      </CardFooter>

      {inviteOpen && (
        <InviteDialog
          onOpenChange={setInviteOpen}
          onDone={load}
          onCreated={(cred) => setRevealed({ ...cred, title: "Akun dibuat" })}
        />
      )}
      {revealed && (
        <TempPasswordRevealDialog
          title={revealed.title}
          email={revealed.email}
          password={revealed.password}
          onClose={() => setRevealed(null)}
        />
      )}
    </Card>
  );
}

/**
 * Non-backdrop-dismissable one-time credential reveal dialog (O-19 pattern):
 * clicking outside or pressing Escape never closes it so the owner does not lose
 * the only copy of a newly minted temporary password.
 */
function TempPasswordRevealDialog({
  title,
  email,
  password,
  onClose,
}: {
  title: string;
  email: string;
  password: string;
  onClose: () => void;
}) {
  const [copiedPw, setCopiedPw] = React.useState(false);
  const [copiedWa, setCopiedWa] = React.useState(false);
  const timers = React.useRef<{ pw?: number; wa?: number }>({});

  React.useEffect(() => {
    const ref = timers.current;
    return () => {
      if (ref.pw) window.clearTimeout(ref.pw);
      if (ref.wa) window.clearTimeout(ref.wa);
    };
  }, []);

  const copyText = (text: string, which: "pw" | "wa", okMsg: string) => {
    if (!navigator.clipboard?.writeText) {
      toast.error("Tidak bisa menyalin — pilih teksnya lalu salin manual.");
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => {
        if (which === "pw") {
          setCopiedPw(true);
          if (timers.current.pw) window.clearTimeout(timers.current.pw);
          timers.current.pw = window.setTimeout(() => setCopiedPw(false), 2000);
        } else {
          setCopiedWa(true);
          if (timers.current.wa) window.clearTimeout(timers.current.wa);
          timers.current.wa = window.setTimeout(() => setCopiedWa(false), 2000);
        }
        toast.success(okMsg);
      },
      () => toast.error("Tidak bisa menyalin — pilih teksnya lalu salin manual."),
    );
  };

  const waMessage = [
    "Halo, berikut akses masuk Dashboard Seller TokoΦ Anda:",
    `Email: ${email}`,
    `Kata sandi sementara: ${password}`,
    "Login: https://app.tokophi.com/login",
    "",
    "Segera ganti kata sandi di Akun → Keamanan setelah masuk.",
  ].join("\n");

  return (
    <Dialog open disablePointerDismissal onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Bagikan kata sandi sementara ini kepada anggota tim lewat WhatsApp.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-xs">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <p className="text-foreground">
              Kata sandi sementara hanya ditampilkan sekali dan tidak bisa dilihat lagi. Salin sekarang sebelum menutup kotak ini.
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Email</p>
            <p className="text-sm font-medium">{email}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Kata sandi sementara</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="flex-1 select-all rounded-md border bg-muted px-3 py-2 font-mono text-sm font-semibold">
                {password}
              </code>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="max-md:min-h-11 max-md:min-w-11"
                onClick={() => copyText(password, "pw", "Kata sandi disalin.")}
                aria-label="Salin kata sandi"
              >
                {copiedPw ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
              </Button>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">Minta anggota menggantinya di Akun → Keamanan setelah masuk.</p>
          </div>
        </div>

        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="outline"
            className="gap-1.5 max-md:min-h-11"
            onClick={() => copyText(waMessage, "wa", "Pesan WhatsApp disalin.")}
          >
            {copiedWa ? <Check className="size-4 text-success" aria-hidden /> : <MessageSquare className="size-4" aria-hidden />}
            {copiedWa ? "Pesan tersalin" : "Salin pesan WhatsApp"}
          </Button>
          <Button type="button" className="max-md:min-h-11" onClick={onClose}>
            Sudah disalin &amp; tutup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InviteDialog({
  onOpenChange,
  onDone,
  onCreated,
}: {
  onOpenChange: (o: boolean) => void;
  onDone: () => void;
  onCreated: (cred: { email: string; password: string }) => void;
}) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<ManageableRole>("staff");
  const [pending, start] = useActionTransition();

  // 🔴 EVERY BRANCH IS KEYED ON `outcome`, NEVER ON THE PRESENCE OF A PASSWORD. This used to read
  // `if (r.tempPassword) … else "ia masuk dengan kata sandinya yang sudah ada"` — so the cheerful
  // "they already have a password" line was what the seller saw for *any* path that did not hand one
  // back, including one that had minted a credential and then failed to store it. AGENTS.md: "no
  // password" and "no password was NEEDED" read identically, and only one of them is good news.
  // A reload is issued only where a row was actually written.
  const submit = () =>
    start(async () => {
      const r: InviteResult = await inviteStoreUser({ name, email, role });
      switch (r.outcome) {
        case "created":
          onDone();
          onOpenChange(false);
          onCreated({ email: r.email, password: r.password });
          return;
        case "linked":
          onDone();
          toast.success(`${r.email} ditambahkan ke tim. Akunnya sudah ada, jadi kata sandinya TIDAK berubah.`);
          onOpenChange(false);
          return;
        case "already_invited":
          toast.info(
            `${r.email} sudah diundang${r.invitedAt ? ` pada ${fmtTanggal(r.invitedAt)}` : ""} sebagai ` +
              `${ROLE_LABEL[r.role] ?? r.role} dan belum pernah masuk. Kata sandinya tidak diubah.`,
          );
          return;
        case "already_accepted":
          toast.info(`${r.email} sudah menjadi ${ROLE_LABEL[r.role] ?? r.role} di toko ini. Tidak ada yang diubah.`);
          return;
        case "failed":
          toast.error(r.error);
          return;
      }
    });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Undang pengguna</DialogTitle>
          <DialogDescription>
            Beri anggota tim akses ke dasbor. Bagikan kata sandi sementara lewat WhatsApp.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="inv-nama">Nama</Label>
            <Input id="inv-nama" placeholder="mis. Sari Dewi" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="inv-email">Email</Label>
            <Input id="inv-email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="mis. sari@toko.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>Peran</Label>
            {/* Five roles now — pill buttons wrapped into an unreadable cloud and said nothing
                about what each grants. Rows: name + what the role can do, selected state ringed. */}
            <div className="grid gap-1.5">
              {MANAGEABLE.map((r) => {
                const selected = r.role === role;
                return (
                  <button
                    key={r.role}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRole(r.role)}
                    className={
                      "flex min-h-11 items-baseline justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors " +
                      (selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-input hover:bg-muted/50")
                    }
                  >
                    <span className="shrink-0 text-sm font-medium">{r.label}</span>
                    <span className="min-w-0 text-right text-xs text-muted-foreground">{r.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" className="max-md:min-h-11">Tutup</Button>} />
          <Button className="max-md:min-h-11" disabled={pending || !name.trim() || !email.trim()} onClick={submit}>
            {pending ? "Mengundang…" : "Undang"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
