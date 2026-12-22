"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bot,
  ChevronLeft, ExternalLink, Ban, Play, ShoppingBag, Package, Wallet, Activity,
  User, Mail, MapPin, UserPlus, Gift, Crown, KeyRound, ShieldCheck, ShieldOff, Clock, Copy, Trash2, Users,
  CircleCheck, AlertTriangle, CircleAlert, Receipt, Send,
} from "lucide-react";
import { toast } from "sonner";

import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Separator } from "@tokophi/ui/separator";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from "@tokophi/ui/dialog";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@tokophi/ui/dropdown-menu";
import { cn } from "@tokophi/ui/lib/utils";

import { type Store } from "@/lib/types";
import { BILLING, SEGMENT_META, type BillingState } from "@tokophi/lib/billing";
import { type StoreHealth, type CheckStatus, checkToneClass } from "@/lib/health-types";
import { SegmentBadge, StatusBadge, HealthBadge, InvoiceBadge, ActivityIcon, initials } from "@/components/bits";
import type { StoreInvoiceRow, StoreUserRow } from "@/lib/data";
import type { PActivity } from "@/lib/types";
import {
  impersonateStore, suspendStore, liftSuspension, compStore, extendTrial, setStoreComped,
  resetOwnerPassword, resetStoreUserPassword, resetStoreUser2fa, revokeStoreAssistants, setStoreUserRole, removeStoreUser, addStoreUser,
  createManualInvoice, sendPaymentReminder, approveStore,
} from "@/lib/actions";
import { refused } from "@/lib/refused";
import { IDR, num } from "@tokophi/lib/format";
import { KpiTile } from "@tokophi/ui/admin/kpi-tile";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { CredentialRevealDialog } from "@/components/credential-reveal-dialog";

const BAR_TONE: Record<StoreHealth["verdict"], string> = { sehat: "bg-success", perhatian: "bg-warning", bermasalah: "bg-destructive" };
// Every `store_users.role`. Two were missing, so "Tambah pengguna" rendered two blank role buttons
// and the role menu two blank items (advertiser / cs arrived 2026-08-24, this map did not follow).
const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", staff: "Staf", gudang: "Gudang", advertiser: "Advertiser", cs: "Customer Service" };

function CheckIcon({ status }: { status: CheckStatus }) {
  const Icon = status === "ok" ? CircleCheck : status === "warn" ? AlertTriangle : CircleAlert;
  return <Icon className={cn("size-4 shrink-0", checkToneClass[status])} />;
}

export function StoreDetail({ store, health, billing, invoices, users, activity, comp, billingIfUncomped, mrrContribution = 0, assistants, canManage, canOwn }: {
  /** Rank of the signed-in operator. Courtesy only: `platformGate` in each action is the boundary. */
  canManage: boolean;
  canOwn: boolean;
  store: Store; health: StoreHealth | null; billing: BillingState | null;
  invoices: StoreInvoiceRow[]; users: StoreUserRow[]; activity: PActivity[];
  comp: { comped: boolean; reason: string | null };
  /** What billing reads if VIP is revoked now (null when the store is not VIP) — for the confirm copy. */
  billingIfUncomped?: BillingState | null;
  /** True MRR contribution from `subscriptionKpiBucket` (0 for trial/comped/vip/suspended/demo). */
  mrrContribution?: number;
  /** Live AI connections of this store. */
  assistants: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // ⚠️ "Is this store suspended by US?" is `billing.operatorSuspended`, NOT the status badge.
  // `store.status` is the BILLING lifecycle ("ditangguhkan" = past the payment grace period), so
  // deriving the button from it made "Aktifkan" on an unpaid store flip the column, refresh, and
  // come back reading "Aktifkan" again — the operator pressing a button that could never change its
  // own label. These are two different facts and the button must name the one it actually writes.
  const suspended = !!billing?.operatorSuspended;
  // 0090 — a store nobody has reviewed yet is locked by the same column, and the operator needs the
  // opposite verb for it: "Setujui" admits a new merchant, "Cabut penangguhan" undoes a penalty. The
  // action refuses the wrong one, so this is about not offering it, not about safety.
  const pendingApproval = !!billing?.pendingApproval;
  const [susOpen, setSusOpen] = useState(false);
  const [susReason, setSusReason] = useState("");

  // credential reveal dialog (after a password reset)
  const [cred, setCred] = useState<{ email: string; password: string } | null>(null);
  // manual-invoice VA reveal
  const [invoiceInfo, setInvoiceInfo] = useState<{ number: string; va?: string; reused?: boolean } | null>(null);
  // VIP reason dialog
  const [vipOpen, setVipOpen] = useState(false);
  const [vipReason, setVipReason] = useState(`${store.orders30d} pesanan/30 hari — dibebaskan platform`);
  // add-user dialog
  const [addOpen, setAddOpen] = useState(false);
  const [auName, setAuName] = useState("");
  const [auEmail, setAuEmail] = useState("");
  const [auRole, setAuRole] = useState<"admin" | "staff" | "gudang" | "advertiser" | "cs">("staff");
  // ONE confirm step in front of every irreversible operator action on this page (UI-REVIEW-1116 O-09,
  // UI-UNIFY 4b). Removing a member, rotating a password (ends that person's sessions everywhere) and
  // revoking VIP used to run on a single click. The action runs only from `onConfirm`.
  const [pendingConfirm, setPendingConfirm] = useState<{ title: string; description: string; confirmLabel: string; action: () => void } | null>(null);
  const ask = (title: string, description: string, confirmLabel: string, action: () => void) =>
    setPendingConfirm({ title, description, confirmLabel, action });

  // ⚠️ RESPECT A REFUSAL. This used to `await fn()` and then announce success unconditionally, so any
  // action that returns `{ ok: false, error }` — a guard doing its job — was reported to the operator
  // as having worked. A control plane that says "done" when it refused is worse than one that throws.
  //
  // …and a `message` on the result WINS over the caller's optimistic string. That is the other half:
  // "Toko diaktifkan." was hard-coded at the call site, so lifting a suspension on a store that is
  // still locked for non-payment announced a reactivation that did not happen. Only the action knows
  // what the store became — it read the row back — so only the action gets to say it.
  const run = (fn: () => Promise<unknown>, ok?: string) =>
    startTransition(async () => {
      const r = (await fn()) as { ok?: boolean; error?: string; message?: string } | void;
      // The refusal shape is read in ONE place for the whole app (`lib/refused.ts`) — this helper
      // was where that logic was first written, and four other screens were missing it entirely.
      const no = refused(r);
      if (no) {
        toast.error(no);
        return;
      }
      const said = (r && typeof r === "object" && r.message) || ok;
      if (said) toast.success(said);
      router.refresh();
    });

  function openAdmin() {
    startTransition(async () => {
      const r = await impersonateStore(store.id);
      if (r.ok && r.adminUrl) { toast.success(`Membuka Dashboard Seller “${store.name}”…`); window.open(r.adminUrl, "_blank", "noopener"); }
      else toast.error(r.error ?? "Gagal membuka Dashboard Seller.");
    });
  }
  const locked = pending || !canManage;
  const liftSuspend = () => run(() => liftSuspension(store.id));
  const approve = () => run(() => approveStore(store.id));
  const confirmSuspend = () =>
    startTransition(async () => {
      const r = await suspendStore(store.id, susReason);
      if (!r.ok) { toast.error(r.error ?? "Gagal menangguhkan."); return; }
      setSusOpen(false);
      setSusReason("");
      toast.success(r.message!);
      router.refresh();
    });
  const giveComp = () => run(() => compStore(store.id, 1), "Diberi gratis 1 bulan.");
  const makeInvoice = () => startTransition(async () => {
    const r = await createManualInvoice(store.id, "monthly");
    if (r.ok) { setInvoiceInfo({ number: r.number!, va: r.virtualAccount, reused: r.reused }); toast.success(r.reused ? "Sudah ada tagihan menunggu." : "Tagihan VA dibuat."); router.refresh(); }
    else toast.error(r.error ?? "Gagal membuat tagihan.");
  });
  const remind = () => run(() => sendPaymentReminder(store.id), "Pengingat dicatat di log aktivitas (belum ada pengiriman otomatis).");
  const giveTrial = () => run(() => extendTrial(store.id, 7), "Trial diperpanjang 7 hari.");
  const revertVip = () => run(() => setStoreComped(store.id, false), "VIP dicabut.");
  // What revoking VIP does to THIS store, read off `computeBilling` with `comped: false` on the server.
  const vipAfter = billingIfUncomped
    ? billingIfUncomped.readOnly
      ? "Toko langsung masuk mode baca-saja (masa uji coba dan periode berbayarnya sudah lewat) sampai tagihan dibayar."
      : billingIfUncomped.status === "past_due"
        ? `Toko langsung menunggak: ada ${billingIfUncomped.daysLeft} hari untuk membayar ${IDR(billingIfUncomped.nextAmount)} sebelum mode baca-saja.`
        : `Toko kembali ke status “${billingIfUncomped.label}” dan ditagih seperti biasa mulai periode berikutnya.`
    : "Toko kembali ke langganan berbayar.";
  const askRevertVip = () =>
    ask(`Cabut VIP “${store.name}”?`, `${vipAfter} Tercatat di log aktivitas.`, "Ya, cabut VIP", revertVip);
  function confirmVip() {
    startTransition(async () => {
      const no = refused(await setStoreComped(store.id, true, vipReason));
      if (no) return void toast.error(no);
      setVipOpen(false);
      toast.success(`“${store.name}” dijadikan VIP (gratis).`);
      router.refresh();
    });
  }
  function resetOwner() {
    startTransition(async () => {
      const r = await resetOwnerPassword(store.id);
      if (r.ok && r.password) setCred({ email: r.email!, password: r.password });
      // A refused reset now SAYS why ("perlu peran owner…") instead of a generic failure the
      // operator can only read as "the button is broken".
      else toast.error(refused(r) ?? "Gagal reset password owner.");
    });
  }
  function resetUser(u: StoreUserRow) {
    startTransition(async () => {
      const r = await resetStoreUserPassword(store.id, u.userId);
      if (r.ok && r.password) setCred({ email: r.email!, password: r.password });
      else toast.error(refused(r) ?? "Gagal reset password.");
      router.refresh();
    });
  }
  // ⚠️ The credential dialog and the toast BOTH follow `outcome` — a caller that ignores it reports
  // a handover that did not happen. `addStoreUser` returns `password: null` when the email already
  // belonged to someone here: it links the membership and deliberately does NOT rehash, so there is
  // no new credential to reveal and the operator must be told to say so rather than read out a
  // string that cannot log the merchant in. (See the note above the action.)
  function submitAddUser() {
    startTransition(async () => {
      const r = await addStoreUser(store.id, { name: auName, email: auEmail, role: auRole });
      if (!r.ok) { toast.error(r.error ?? "Gagal menambah user."); return; }
      setAddOpen(false); setAuName(""); setAuEmail("");
      if (r.outcome === "created" && r.password) {
        setCred({ email: auEmail, password: r.password });
        toast.success("User ditambahkan — akun baru dibuat, salin kata sandinya sekarang.");
      } else {
        toast.success("User ditambahkan ke toko ini. Akunnya sudah ada, jadi kata sandinya TIDAK berubah — pakai yang lama.");
      }
      router.refresh();
    });
  }

  // Every figure here is derived from `orders` / `products` at read time (lib/data.ts STORES_SQL).
  // GMV excludes cancelled orders. There is no "kiriman/hari" card any more — `fulfillments` is
  // empty and no shipments table exists, so the number it showed had no source at all.
  const stats = [
    { label: "GMV (di luar batal)", value: IDR(store.gmv, { compact: true }), icon: Wallet },
    { label: "Total pesanan", value: num(store.orders), icon: ShoppingBag },
    { label: "Pesanan 30 hari", value: num(store.orders30d), icon: Activity },
    { label: "Produk aktif", value: num(store.products), icon: Package },
    {
      label: "Order terakhir",
      value: store.lastOrderDays == null ? "Belum pernah" : `${store.lastOrderDays} hari lalu`,
      icon: Clock,
    },
  ];

  return (
    <div className="space-y-5">
      {/* top bar */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-2">
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <Button variant="ghost" size="icon-sm" nativeButton={false} render={<Link href="/toko" aria-label="Kembali ke Toko" />}>
              <ChevronLeft className="size-4" />
            </Button>
            <Link href="/toko" className="hover:text-foreground">Toko</Link>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{store.name}</h1>
            <SegmentBadge segment={store.segment} />
            <StatusBadge status={store.status} />
            {health && <HealthBadge verdict={health.verdict} />}
          </div>
        </div>
        <div className="flex gap-2">
          <Button className="gap-1.5" disabled={pending || !canOwn} onClick={openAdmin}><ExternalLink className="size-4" /> Buka Dashboard Seller</Button>
          <Button variant="ghost" disabled={locked} className={cn(!suspended && "text-destructive hover:text-destructive")} onClick={suspended ? liftSuspend : () => setSusOpen(true)}>
            {suspended ? <><Play className="size-4" /> Cabut penangguhan</> : <><Ban className="size-4" /> Tangguhkan</>}
          </Button>
        </div>
      </div>

      {!canOwn && (
        <p className="rounded-lg bg-card p-3 text-sm text-muted-foreground">
          {canManage
            ? "Buka Dashboard Seller dan reset password hanya untuk Owner platform."
            : "Peran Anda hanya bisa melihat toko ini. Mengubahnya butuh Admin; Dashboard Seller dan reset password butuh Owner."}
        </p>
      )}

      {/* Operator suspension — stated first, and stated as an OUTCOME: what is actually locked. */}
      {suspended && !pendingApproval && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <span className="flex items-center gap-2 text-destructive">
            <Ban className="size-4" /> <b>Ditangguhkan oleh platform</b> — panel Seller baca-saja (semua penyimpanan ditolak); storefront tetap melayani pembeli.
            {billing?.suspendedReason ? ` Alasan: ${billing.suspendedReason}` : ""}
          </span>
          <Button size="sm" variant="outline" disabled={locked} onClick={liftSuspend}>Cabut penangguhan</Button>
        </div>
      )}

      {/* The signup queue, for the one store this screen is about. Warning, not destructive: nothing is
          wrong here — a person signed up and is waiting on us. The email is the thing an operator is
          actually judging (nobody has proved they own it), so it is repeated in the sentence. */}
      {pendingApproval && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm dark:bg-warning/20">
          <span className="flex items-center gap-2 text-warning">
            <Clock className="size-4 shrink-0" />
            <span>
              <b>Menunggu persetujuan</b> — pendaftaran mandiri {store.createdDaysAgo === 0 ? "hari ini" : `${store.createdDaysAgo} hari lalu`} oleh{" "}
              <b>{store.email || "—"}</b>. Panel Seller-nya baca-saja sampai disetujui; email ini belum terverifikasi.
            </span>
          </span>
          <Button size="sm" disabled={locked} onClick={approve}>Setujui pendaftaran</Button>
        </div>
      )}

      {/* VIP / recommendation banner */}
      {comp.comped && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm dark:bg-primary/20">
          <span className="flex items-center gap-2 text-primary"><Crown className="size-4 shrink-0" /> <b>VIP</b> — langganan dibebaskan{comp.reason ? ` · ${comp.reason}` : ""}. Tidak ada tagihan bulanan.</span>
          <Button size="sm" variant="outline" disabled={locked} onClick={askRevertVip}>Cabut VIP</Button>
        </div>
      )}

      {/* stat cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {stats.map((s) => (
          <KpiTile key={s.label} icon={s.icon} label={s.label} value={s.value} />
        ))}
      </div>

      {/* grid-cols-1 = minmax(0,1fr): an implicit column sizes to its content, and one store user with
          a long email + "Customer Service" role button pushed the whole column to 467px on a 390px phone. */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* main column */}
        <div className="space-y-5 lg:col-span-2">
          {/* healthcheck */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle>Healthcheck</CardTitle>
              {health && <HealthBadge verdict={health.verdict} />}
            </CardHeader>
            <CardContent className="space-y-4">
              {health ? (
                <>
                  <div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Skor kesehatan</span>
                      <span className="font-semibold tabular-nums">{health.score}/100</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                      <div className={cn("h-full rounded-full", BAR_TONE[health.verdict])} style={{ width: `${health.score}%` }} />
                    </div>
                  </div>
                  <ul className="divide-y">
                    {health.checks.map((c) => (
                      <li key={c.key} className="flex items-center gap-3 py-2.5">
                        <CheckIcon status={c.status} />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium">{c.label}</div>
                          <div className="text-xs text-muted-foreground">{c.detail}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              ) : <p className="text-sm text-muted-foreground">Data kesehatan tidak tersedia.</p>}
            </CardContent>
          </Card>

          {/* users of this store */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="flex items-center gap-2"><Users className="size-4 text-muted-foreground" /> Pengguna toko</CardTitle>
              <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogTrigger render={<Button variant="outline" size="sm" className="gap-1.5" disabled={!canManage}><UserPlus className="size-4" /> Tambah</Button>} />
                <DialogContent className="sm:max-w-md">
                  <DialogHeader><DialogTitle>Tambah pengguna ke {store.name}</DialogTitle></DialogHeader>
                  <div className="flex flex-col gap-4 py-2">
                    <div className="flex flex-col gap-2"><Label htmlFor="au-name">Nama</Label><Input id="au-name" value={auName} onChange={(e) => setAuName(e.target.value)} placeholder="Nama" /></div>
                    <div className="flex flex-col gap-2"><Label htmlFor="au-email">Email</Label><Input id="au-email" type="email" value={auEmail} onChange={(e) => setAuEmail(e.target.value)} placeholder="user@toko.id" /></div>
                    <div className="flex flex-col gap-2">
                      <Label>Peran</Label>
                      <div className="flex gap-2">
                        {(["admin", "staff", "gudang", "advertiser", "cs"] as const).map((r) => (
                          <Button key={r} type="button" variant={auRole === r ? "default" : "outline"} size="sm" onClick={() => setAuRole(r)}>{ROLE_LABEL[r]}</Button>
                        ))}
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">Password sementara dibuat otomatis (bisa disalin setelah ditambahkan).</p>
                  </div>
                  <DialogFooter>
                    <DialogClose render={<Button variant="outline">Batal</Button>} />
                    <Button disabled={pending || !auEmail} onClick={submitAddUser}>{pending ? "Menyimpan…" : "Tambah"}</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </CardHeader>
            <CardContent className="space-y-0">
              {users.map((u, i) => (
                <div key={u.id}>
                  {i > 0 && <Separator />}
                  <div className="flex items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary">{initials(u.name)}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-medium"><span className="truncate">{u.name}</span>{u.twoFactor && <Badge variant="secondary" className="h-5 shrink-0 gap-1 px-1.5 text-xs"><ShieldCheck className="size-3" /> 2FA</Badge>}</div>
                        <div className="truncate text-xs text-muted-foreground">{u.email}</div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {u.role === "owner" ? (
                        <Badge variant="secondary" className="border-transparent bg-primary/12 text-primary">Owner</Badge>
                      ) : (
                        <DropdownMenu>
                          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="gap-1" disabled={locked}>{ROLE_LABEL[u.role] ?? u.role}</Button>} />
                          <DropdownMenuContent align="end">
                            {(["admin", "staff", "gudang", "advertiser", "cs"] as const).map((r) => (
                              <DropdownMenuItem key={r} disabled={r === u.role} onClick={() => run(() => setStoreUserRole(store.id, u.id, r), "Peran diperbarui.")}>{ROLE_LABEL[r]}</DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      <Button variant="ghost" size="icon-sm" disabled={pending || !canOwn} aria-label="Reset password" onClick={() => ask(`Reset password ${u.email}?`, "Password lama langsung tidak berlaku dan semua sesinya keluar. Password sementara tampil sekali untuk diberikan ke orangnya.", "Ya, reset", () => resetUser(u))}><KeyRound className="size-4" /></Button>
                      {u.twoFactor && (
                        <Button variant="ghost" size="icon-sm" disabled={pending || !canOwn} aria-label={`Reset 2FA ${u.email}`} title="Reset 2FA" onClick={() => ask(`Reset 2FA ${u.email}?`, "Pastikan dulu lewat telepon bahwa ini benar orangnya. Setelah direset, akun ini cukup kata sandi untuk masuk sampai 2FA diaktifkan lagi. Pemilik akun diberi tahu lewat email.", "Ya, reset 2FA", () => run(() => resetStoreUser2fa(store.id, u.userId), "2FA direset."))}><ShieldOff className="size-4" /></Button>
                      )}
                      {u.role !== "owner" && (
                        <Button variant="ghost" size="icon-sm" disabled={locked} aria-label="Hapus" className="text-destructive hover:text-destructive" onClick={() => ask(`Keluarkan ${u.email} dari toko?`, "Aksesnya ke Dashboard Seller toko ini berakhir saat itu juga. Akunnya tidak dihapus; menambahkannya lagi tidak mengembalikan password lama.", "Ya, keluarkan", () => run(() => removeStoreUser(store.id, u.id), "User dikeluarkan dari toko."))}><Trash2 className="size-4" /></Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {users.length === 0 && <p className="py-4 text-sm text-muted-foreground">Belum ada pengguna.</p>}
              {assistants > 0 && (
                <>
                  <Separator />
                  <div className="flex items-center justify-between gap-3 pt-3 text-sm">
                    <span className="flex items-center gap-2"><Bot aria-hidden className="size-4 text-muted-foreground" /> {assistants} asisten AI terhubung</span>
                    <Button variant="outline" size="sm" disabled={pending || !canOwn} onClick={() => ask(`Cabut semua asisten AI ${store.name}?`, "Semua asisten AI toko ini langsung tidak bisa membaca data. Seller bisa menghubungkannya lagi.", "Ya, cabut semua", () => run(() => revokeStoreAssistants(store.id), "Semua asisten AI dicabut."))}>Cabut semua</Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* real invoices */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Receipt className="size-4 text-muted-foreground" /> Tagihan</CardTitle></CardHeader>
            <CardContent className="space-y-0">
              {invoices.map((inv, i) => (
                <div key={inv.number}>
                  {i > 0 && <Separator />}
                  <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-2.5 text-sm sm:grid-cols-[1.2fr_1fr_1fr_1fr]">
                    <span className="font-mono text-xs text-muted-foreground">{inv.number}</span>
                    <span className="text-right tabular-nums">{IDR(inv.amount)}</span>
                    <span className="max-sm:order-last max-sm:justify-self-end sm:pl-4"><InvoiceBadge status={inv.status} /></span>
                    <span className="text-xs text-muted-foreground tabular-nums sm:text-right">{inv.daysAgo} hari lalu</span>
                  </div>
                </div>
              ))}
              {invoices.length === 0 && <p className="py-4 text-sm text-muted-foreground">Belum ada tagihan{comp.comped ? " (VIP — dibebaskan)" : ""}.</p>}
            </CardContent>
          </Card>

          {/* audit / activity */}
          <Card>
            <CardHeader><CardTitle>Aktivitas &amp; audit</CardTitle></CardHeader>
            <CardContent>
              {activity.length > 0 ? (
                <ul className="space-y-3">
                  {activity.map((a) => (
                    <li key={a.id} className="flex items-start gap-3">
                      <ActivityIcon kind={a.kind} />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm">{a.text}</div>
                        <div className="text-xs text-muted-foreground">{a.minutesAgo < 60 ? `${a.minutesAgo} mnt lalu` : a.minutesAgo < 1440 ? `${Math.round(a.minutesAgo / 60)} jam lalu` : `${Math.round(a.minutesAgo / 1440)} hari lalu`}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="py-2 text-sm text-muted-foreground">Belum ada aktivitas tercatat. Tindakan platform (gratis, VIP, reset, suspend) akan muncul di sini.</p>}
            </CardContent>
          </Card>
        </div>

        {/* sidebar */}
        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle>Pemilik</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center gap-2"><User className="size-4 text-muted-foreground" /><span>{store.owner}</span></div>
              <div className="flex items-center gap-2"><Mail className="size-4 text-muted-foreground" /><span className="truncate">{store.email}</span></div>
              <div className="flex items-center gap-2"><MapPin className="size-4 text-muted-foreground" /><span>{store.city}</span></div>
              <Separator />
              <Button variant="outline" size="sm" className="w-full justify-start gap-2" disabled={pending || !canOwn} onClick={() => ask("Reset password owner?", "Password owner yang lama langsung tidak berlaku dan semua sesinya keluar. Password sementara tampil sekali untuk diberikan ke pemilik toko.", "Ya, reset", resetOwner)}><KeyRound className="size-4" /> Reset password owner</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Langganan</CardTitle></CardHeader>
            <CardContent>
              <div className="rounded-lg border p-4">
                <div className="flex items-start justify-between gap-3">
                  <span className="font-semibold">{SEGMENT_META[store.segment].label}</span>
                  <StatusBadge status={store.status} className="shrink-0" />
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-2xl font-bold tracking-tight tabular-nums">{comp.comped ? "Gratis" : IDR(billing?.nextAmount ?? BILLING.MONTHLY_IDR)}</span>
                  {!comp.comped && <span className="text-sm text-muted-foreground">/bln{billing && billing.codeDiscountIdr > 0 ? ` (tagihan pertama, potongan kode −${IDR(billing.codeDiscountIdr)})` : ""}</span>}
                </div>
                {billing && !comp.comped && (
                  <div className="mt-3 space-y-1.5 border-t pt-3 text-xs text-muted-foreground">
                    <div className="flex justify-between"><span>Status</span><span className="font-medium text-foreground">{billing.label}</span></div>
                    {billing.status !== "suspended" && (
                      <div className="flex justify-between"><span>{billing.status === "trial" ? "Sisa uji coba" : "Perpanjang dalam"}</span><span className="font-medium text-foreground">{billing.daysLeft} hari</span></div>
                    )}
                    <div className="flex justify-between"><span>Kontribusi MRR</span><span className="font-medium text-foreground tabular-nums">{IDR(mrrContribution)}</span></div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>


          {/* full control */}
          <Card>
            <CardHeader><CardTitle>Kontrol langganan</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <Button variant="outline" className="w-full justify-start gap-2" disabled={pending || !canOwn} onClick={openAdmin}><ExternalLink className="size-4" /> Buka Dashboard Seller</Button>
              <Button variant="outline" className="w-full justify-start gap-2" disabled={locked} onClick={giveComp}><Gift className="size-4" /> Gratiskan 1 bulan</Button>
              <Button variant="outline" className="w-full justify-start gap-2" disabled={locked} onClick={giveTrial}><Clock className="size-4" /> Perpanjang trial 7 hari</Button>
              {!comp.comped && (
                <>
                  <Button variant="outline" className="w-full justify-start gap-2" disabled={locked} onClick={makeInvoice}><Receipt className="size-4" /> Buat tagihan (VA)</Button>
                  <Button variant="outline" className="w-full justify-start gap-2" disabled={locked} onClick={remind}><Send className="size-4" /> Catat pengingat bayar</Button>
                </>
              )}
              {comp.comped ? (
                <Button variant="outline" className="w-full justify-start gap-2" disabled={locked} onClick={askRevertVip}><Crown className="size-4" /> Cabut VIP (kembali berbayar)</Button>
              ) : (
                <Button variant="outline" className="w-full justify-start gap-2 text-primary hover:text-primary" disabled={locked} onClick={() => setVipOpen(true)}><Crown className="size-4" /> Jadikan VIP (hapus langganan)</Button>
              )}
              {suspended ? (
                <Button variant="outline" className="w-full justify-start gap-2" disabled={locked} onClick={liftSuspend}><Play className="size-4" /> Cabut penangguhan</Button>
              ) : (
                <Button variant="outline" className="w-full justify-start gap-2 text-destructive hover:text-destructive" disabled={locked} onClick={() => setSusOpen(true)}><Ban className="size-4" /> Tangguhkan</Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Suspension reason — REQUIRED. The merchant is shown this string on their own panel, and an
          operator suspension nobody wrote a reason for is one nobody can review, appeal or lift. */}
      <Dialog open={susOpen} onOpenChange={setSusOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Tangguhkan {store.name}</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            <p className="text-sm text-muted-foreground">
              Panel Seller menjadi <b>baca-saja</b> — pemilik toko tidak bisa menyimpan apa pun sampai penangguhan dicabut.
              Storefront tetap melayani pembeli, dan tagihan tetap berjalan: <b>membayar tidak otomatis membuka penangguhan ini.</b>
            </p>
            <div className="flex flex-col gap-2">
              <Label htmlFor="sus-reason">Alasan (wajib, ditampilkan ke pemilik toko)</Label>
              <Input id="sus-reason" value={susReason} onChange={(e) => setSusReason(e.target.value)} placeholder="Mis. dugaan penjualan barang palsu — menunggu verifikasi" />
            </div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">Batal</Button>} />
            <Button variant="destructive" disabled={pending || susReason.trim().length < 5} onClick={confirmSuspend}>{pending ? "Menangguhkan…" : "Tangguhkan"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* VIP reason dialog */}
      <Dialog open={vipOpen} onOpenChange={setVipOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Jadikan {store.name} VIP</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            <p className="text-sm text-muted-foreground">Langganan dibebaskan — toko ini tidak akan ditagih bulanan. Bisa dicabut kapan saja.</p>
            <div className="flex flex-col gap-2"><Label htmlFor="vip-reason">Alasan (opsional)</Label><Input id="vip-reason" value={vipReason} onChange={(e) => setVipReason(e.target.value)} /></div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">Batal</Button>} />
            <Button disabled={locked} onClick={confirmVip}>{pending ? "Menyimpan…" : "Jadikan VIP"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* manual invoice VA reveal */}
      <Dialog open={!!invoiceInfo} onOpenChange={(o) => !o && setInvoiceInfo(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{invoiceInfo?.reused ? "Tagihan menunggu" : "Tagihan VA dibuat"}</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            <p className="text-sm text-muted-foreground">Tagihan <span className="font-mono">{invoiceInfo?.number}</span> untuk {store.name}. Merchant bisa membayarnya dari halaman Langganan; langganan aktif otomatis setelah dibayar.</p>
            {invoiceInfo?.va && (
              <div className="rounded-lg border bg-muted/40 p-3">
                <div className="text-xs text-muted-foreground">Virtual Account BCA</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-lg font-bold tracking-wide">{invoiceInfo.va}</span>
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => { navigator.clipboard?.writeText(invoiceInfo.va!); toast.success("Disalin."); }}><Copy className="size-3.5" /> Salin</Button>
                </div>
              </div>
            )}
          </div>
          <DialogFooter><DialogClose render={<Button>Selesai</Button>} /></DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDelete
        open={!!pendingConfirm}
        onOpenChange={(o) => !o && setPendingConfirm(null)}
        title={pendingConfirm?.title ?? ""}
        description={pendingConfirm?.description ?? ""}
        confirmLabel={pendingConfirm?.confirmLabel}
        pending={pending}
        onConfirm={() => {
          const go = pendingConfirm?.action;
          setPendingConfirm(null);
          go?.();
        }}
      />

      {/* credential reveal dialog — non-backdrop-dismissable (O-19) */}
      <CredentialRevealDialog
        open={!!cred}
        onClose={() => setCred(null)}
        email={cred?.email ?? ""}
        password={cred?.password ?? ""}
        description="Berikan ke pemilik atau pengguna toko dan minta ia menggantinya setelah masuk."
      />
    </div>
  );
}
