"use client";

import { useState, useTransition, type Dispatch, type SetStateAction, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, Truck, Users, UserPlus, Save, ChevronDown, Plug, QrCode, Landmark, Smartphone, Store, KeyRound, Receipt } from "lucide-react";
import { toast } from "sonner";
import type { CourierRow, ProviderStatus } from "@/lib/data";
import { IDR } from "@tokophi/lib/format";
import { BILLING, subscriptionCharge } from "@tokophi/lib/billing";
import { AutolarisKey } from "./provider-keys";
import { MengantarKeys } from "./mengantar-panel";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
import { Switch } from "@tokophi/ui/switch";
import { Checkbox } from "@tokophi/ui/checkbox";
import { Label } from "@tokophi/ui/label";
import { Input } from "@tokophi/ui/input";
import { Separator } from "@tokophi/ui/separator";
import { ResponsiveTable, DataCard, DataRow } from "@tokophi/ui/admin/responsive-table";
import { Avatar, AvatarFallback } from "@tokophi/ui/avatar";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@tokophi/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@tokophi/ui/dropdown-menu";
import { cn } from "@tokophi/ui/lib/utils";
import { initials } from "@/components/bits";
import type { FeeComparisonRow } from "@tokophi/lib/autolaris";
import { saveGateways, saveCouriers, savePaymentChannels, syncPaymentChannels, invitePlatformAdmin, testAutolarisConnection, saveCodAllowed, setSubscriptionPpn } from "@/lib/actions";
import { resetPlatformAdminPassword } from "@/lib/actions";
import { refused } from "@/lib/refused";
import type { PaymentChannelRow } from "@/lib/data";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { CredentialRevealDialog } from "@/components/credential-reveal-dialog";

type Toggle = { key: string; name: string; desc: string; on: boolean };

// Courier speed classes, in the words a merchant uses.
const GROUP_LABEL: Record<string, string> = {
  regular: "Reguler", one_day: "Same Day", next_day: "Next Day", economy: "Hemat", cargo: "Kargo",
};
type TeamMember = { id: string; name: string; email: string; role: string };

const ROLE_CLASS: Record<string, string> = {
  owner: "bg-primary/12 text-primary",
  admin: "bg-info/10 text-info dark:bg-info/20",
  support: "bg-muted text-foreground",
};
const roleLabel = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);
const ROLE_OPTIONS = ["admin", "support", "owner"];

type SectionId = "pembayaran" | "kurir" | "keuangan" | "tim";
const SECTIONS: { id: SectionId; label: string; desc: string; icon: ReactNode }[] = [
  { id: "pembayaran", label: "Pembayaran langganan TokoΦ", desc: "AutoLaris langganan & COD", icon: <CreditCard /> },
  { id: "kurir", label: "Kurir", desc: "Agregator pengiriman", icon: <Truck /> },
  { id: "keuangan", label: "Keuangan", desc: "PPN langganan", icon: <Receipt /> },
  { id: "tim", label: "Tim Platform", desc: "Operator", icon: <Users /> },
];

// Payment channels are grouped by `kind` — QRIS on its own, then Virtual Account / E-Wallet /
// Minimarket as collapsible groups so the long list stays tidy (matches how AutoLaris organizes them).
const CHANNEL_GROUPS: { kind: string; label: string; desc: string; icon: ReactNode }[] = [
  { kind: "qris", label: "QRIS", desc: "Satu QR untuk semua bank & e-wallet", icon: <QrCode className="size-4" /> },
  { kind: "va", label: "Virtual Account", desc: "Transfer bank (VA)", icon: <Landmark className="size-4" /> },
  { kind: "ewallet", label: "E-Wallet", desc: "Dompet digital", icon: <Smartphone className="size-4" /> },
  { kind: "retail", label: "Minimarket", desc: "Bayar tunai di gerai retail", icon: <Store className="size-4" /> },
];

export function PengaturanClient({
  gateways: initGateways,
  couriers: initCouriers,
  channels: initChannels,
  team,
  finance,
  providers,
  me,
  initialSection,
}: {
  gateways: Toggle[];
  couriers: CourierRow[];
  channels: PaymentChannelRow[];
  team: TeamMember[];
  finance: { subscriptionPpnEnabled: boolean };
  /** Task 8.33 — masked provider keys, their test stamps, and the live env. Never a key value. */
  providers: ProviderStatus;
  me: { adminId: string; role: string };
  initialSection?: string;
}) {
  const router = useRouter();
  const [section, setSection] = useState<SectionId>(SECTIONS.some((s) => s.id === initialSection) ? (initialSection as SectionId) : "pembayaran");
  const [pending, startTransition] = useTransition();
  const [gateways, setGateways] = useState(initGateways);
  const [couriers, setCouriers] = useState(initCouriers);
  const [channels, setChannels] = useState(initChannels);
  // PPN toggle is saved on flip (no separate Simpan): one boolean, and a half-saved pair cannot
  // exist. On failure the switch is rolled back so the screen never shows a state the DB refused.
  const [ppnOn, setPpnOn] = useState(finance.subscriptionPpnEnabled);
  const [ppnSaving, startPpn] = useTransition();
  const flipPpn = (v: boolean) => {
    setPpnOn(v);
    startPpn(async () => {
      const r = await setSubscriptionPpn(v);
      if (r.ok) { toast.success(v ? "PPN 11% langganan diaktifkan — berlaku untuk tagihan berikutnya." : "PPN langganan dinonaktifkan — tagihan berikutnya tanpa PPN."); router.refresh(); }
      else { setPpnOn(!v); toast.error(r.error ?? "Gagal menyimpan."); }
    });
  };
  const autoGateway = gateways.find((g) => g.key === "autolaris");
  const codGateway = gateways.find((g) => g.key === "cod");
  const activeChannels = channels.filter((c) => c.active).length;

  // AutoLaris payment-gateway connectivity test + channel sync
  const [payPing, setPayPing] = useState<{ ok: boolean; message: string } | null>(null);
  const [payTesting, startPayPing] = useTransition();
  const [chanSyncing, startChanSync] = useTransition();
  // Fee reconciliation from the last Sync. It is NOT persisted and NOT loaded on render: it is a
  // statement about the moment the operator pressed the button, and a stale copy of "provider vs
  // us" read off a page load would be a money claim with no timestamp behind it.
  const [feeCompare, setFeeCompare] = useState<{ rows: FeeComparisonRow[]; at: number } | null>(null);
  const syncChannels = () =>
    startChanSync(async () => {
      const r = await syncPaymentChannels();
      const no = refused(r);
      if (no) return void toast.error(no);
      setFeeCompare(r.comparison ? { rows: r.comparison, at: r.probedAt ?? Date.now() } : null);
      router.refresh(); // reloads channels with fresh active/enabled from list_payment
      const off = r.comparison?.filter((c) => c.verdict === "differs").length ?? 0;
      if (off) toast.warning(`Channel disinkron. ${off} channel punya biaya provider yang BEDA dari jadwal kami — cek tabel di bawah.`);
      else toast.success("Channel disinkron dari AutoLaris.");
    });
  const toggleChannel = (key: string, on: boolean) =>
    setChannels((prev) => prev.map((c) => (c.key === key ? { ...c, enabled: on } : c)));
  // One "Simpan" for the whole payment section: PSP gateways (AutoLaris + COD) AND channels.
  const savePayment = () =>
    startTransition(async () => {
      // Sequential, and it STOPS on the first refusal: the two writes are one operator intent, and
      // both are gated identically, so a second call could only fail the same way. Reporting the
      // gateways as saved and the channels as refused would describe a split that cannot happen.
      const no =
        refused(await saveGateways(gateways.map((g) => ({ key: g.key, on: g.on })))) ??
        refused(await savePaymentChannels(channels.map((c) => ({ key: c.key, on: c.enabled }))));
      if (no) return void toast.error(no);
      toast.success("Pengaturan pembayaran disimpan.");
      router.refresh();
    });
  const testPay = () =>
    startPayPing(async () => {
      const r = await testAutolarisConnection();
      setPayPing({ ok: r.ok, message: r.message });
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });

  // N47 — hand a locked-out operator their way back in. Owner-only, and the server says so too:
  // hiding the button is courtesy, `platformGate("owner")` inside the action is the boundary.
  const [resetting, startReset] = useTransition();
  // Confirm first (UI-UNIFY 4b): a reset ends every session that operator has, wherever they are.
  const [resetAsk, setResetAsk] = useState<TeamMember | null>(null);
  // O-19: non-backdrop-dismissable reveal dialog for one-time operator passwords (reset & invite).
  const [credReveal, setCredReveal] = useState<{ title: string; email: string; password: string; description: string } | null>(null);
  const resetOperator = (m: TeamMember) =>
    startReset(async () => {
      const r = await resetPlatformAdminPassword(m.id);
      const no = refused(r);
      if (no) return void toast.error(no);
      if (r.password) {
        setCredReveal({
          title: `Password ${m.email} direset`,
          email: m.email,
          password: r.password,
          description: "Semua sesi lamanya dicabut, jadi ia harus masuk ulang menggunakan password sementara ini.",
        });
      }
      toast.success(`Password ${m.email} direset.`);
    });

  // invite dialog
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invName, setInvName] = useState("");
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState("admin");

  const toggle = (setter: Dispatch<SetStateAction<Toggle[]>>, key: string, on: boolean) =>
    setter((prev) => prev.map((t) => (t.key === key ? { ...t, on } : t)));

  // couriers has its own setter: it is CourierRow[], not Toggle[]
  const toggleCourier = (key: string, on: boolean) =>
    setCouriers((prev) => prev.map((c) => (c.key === key ? { ...c, on } : c)));

  // per-service COD overrides, keyed `${courier}:${service_type}`. Unset = keep what the DB says.
  const [codOn, setCodOn] = useState<Record<string, boolean>>({});

  const saveCouriersFn = () =>
    startTransition(async () => {
      const codUpdates = couriers.flatMap((c) =>
        c.services
          .filter((s) => s.cod) // Courier capability flag is the ceiling — never send a service that won't COD
          .map((s) => ({
            courier: c.key,
            type: s.type,
            allowed: codOn[`${c.key}:${s.type}`] ?? s.codAllowed,
          })),
      );
      const [rc, rcod] = await Promise.all([
        saveCouriers(couriers.map((c) => ({ key: c.key, on: c.on }))),
        saveCodAllowed(codUpdates),
      ]);
      const no = refused(rc) ?? refused(rcod);
      if (no) return void toast.error(no);
      toast.success("Pengaturan kurir & COD disimpan.");
      router.refresh();
    });

  function submitInvite() {
    startTransition(async () => {
      const r = await invitePlatformAdmin({ name: invName, email: invEmail, role: invRole });
      if (r.ok) {
        const email = invEmail;
        setInviteOpen(false);
        setInvName("");
        setInvEmail("");
        setInvRole("admin");
        if (r.password) {
          setCredReveal({
            title: "Operator ditambahkan",
            email,
            password: r.password,
            description: "Berikan ke operator baru dan minta ia mengubah kata sandi setelah masuk.",
          });
        }
        toast.success(`Operator ${email} ditambahkan.`);
        router.refresh();
      } else {
        toast.error(r.error ?? "Gagal mengundang operator.");
      }
    });
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <PageHeader title="Pengaturan" desc={<>Pembayaran, COD, dan kurir diatur di sini oleh platform — berlaku untuk{" "}
          <span className="font-medium text-foreground">semua toko</span>. Merchant hanya mengaktifkan yang tersedia.</>} />

      <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* LEFT RAIL */}
        <div className="h-fit lg:sticky lg:top-6">
          <Card className="p-1.5">
            <nav className="flex flex-col gap-0.5">
              {SECTIONS.map((s) => {
                const active = section === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSection(s.id)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
                      active ? "bg-primary/10 text-primary" : "text-foreground hover:bg-muted",
                    )}
                  >
                    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md [&_svg]:size-4", active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>
                      {s.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{s.label}</span>
                      <span className={cn("block truncate text-xs", active ? "text-primary/70" : "text-muted-foreground")}>{s.desc}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </Card>
        </div>

        {/* RIGHT CONTENT */}
        <div className="space-y-5">
          {section === "pembayaran" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CreditCard className="size-4 text-muted-foreground" /> Pembayaran langganan TokoΦ
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                {/* aggregator banner */}
                <div className="mb-3 rounded-lg border border-success/30 bg-success/10 p-3 dark:bg-success/20">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm">
                      <CreditCard className="size-4 text-success" />
                      <span>Agregator pembayaran langganan: <span className="font-medium">{autoGateway?.name ?? "AutoLaris"}</span> · <span className="font-medium">{activeChannels}</span>/{channels.length} channel aktif</span>
                    </div>
                    {/* ⚠️ NO "Aktif" BADGE HERE, DELIBERATELY (owner ruling, 2026-08-20). It used to
                        render from `autoGateway?.on`, i.e. `platform_payment_gateways.enabled` — a
                        column NO payment path consults. Subscription billing gates on `autolarisConfigured()`
                        (the env key) plus `platform_payment_channels.enabled`, so the badge could
                        read "Aktif" over a PSP that cannot take a single rupiah, and could vanish
                        while invoices kept flowing. The channel counter beside it IS the enforced
                        fact and stays. */}
                    <div className="flex shrink-0 items-center gap-2">
                      <Button variant="outline" size="sm" className="gap-1.5" disabled={chanSyncing} onClick={syncChannels}>
                        <Plug className="size-3.5" /> {chanSyncing ? "Menyinkron…" : "Sync"}
                      </Button>
                      <Button variant="outline" size="sm" className="gap-1.5" disabled={payTesting} onClick={testPay}>
                        <Plug className="size-3.5" /> {payTesting ? "Menguji…" : "Test koneksi"}
                      </Button>
                    </div>
                  </div>
                  {payPing && (
                    <p className={`mt-2 text-xs ${payPing.ok ? "text-success" : "text-destructive"}`}>
                      {payPing.ok ? "✓ " : "✕ "}{payPing.message}
                    </p>
                  )}
                </div>
                {/* Task 8.33 — the PSP key itself (one environment). Owner-only input; the action gates. */}
                <AutolarisKey status={providers.autolaris} canEdit={me.role === "owner"} encryptionAvailable={providers.encryptionAvailable} />
                <p className="mb-3 text-xs text-muted-foreground">
                  Kunci dan channel AutoLaris ini <b>hanya untuk tagihan langganan TokoΦ</b> — tidak lagi dipakai pada checkout pesanan pembeli (pembeli transfer langsung ke rekening penjual atau lewat plugin pembayaran milik penjual). Hanya channel <b>Aktif di AutoLaris</b> yang bisa di-on-kan.
                </p>

                {/* COD — platform-managed, standalone */}
                {codGateway && (
                  <div className="mb-3 flex items-center justify-between rounded-lg border p-3">
                    <div className="flex items-center gap-3">
                      <span className="flex size-8 items-center justify-center rounded-md bg-muted text-muted-foreground"><Store className="size-4" /></span>
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Label htmlFor="gw-cod" className="font-medium">{codGateway.name}</Label>
                          {codGateway.on && <Badge variant="success">Aktif</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground">{codGateway.desc}</p>
                      </div>
                    </div>
                    <Switch id="gw-cod" checked={codGateway.on} onCheckedChange={(v) => toggle(setGateways, "cod", v)} />
                  </div>
                )}

                {/* AutoLaris channels — grouped, collapsible */}
                <div className="space-y-2">
                  {CHANNEL_GROUPS.map((g) => {
                    const rows = channels.filter((c) => c.kind === g.kind);
                    if (rows.length === 0) return null;
                    return <ChannelGroup key={g.kind} group={g} rows={rows} onToggle={toggleChannel} />;
                  })}
                </div>

                {feeCompare && <FeeReconciliation rows={feeCompare.rows} at={feeCompare.at} />}

                <div className="flex justify-end pt-4">
                  <Button className="gap-1.5" disabled={pending} onClick={savePayment}>
                    <Save className="size-4" /> Simpan
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {section === "kurir" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Truck className="size-4 text-muted-foreground" /> Integrasi Kurir · Mengantar
                  </span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {couriers.filter((c) => c.on).length}/{couriers.length} kurir aktif
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <MengantarKeys status={providers.mengantar} canEdit={me.role === "owner"} encryptionAvailable={providers.encryptionAvailable} />
                <p className="mb-1 text-xs text-muted-foreground">
                  Aktifkan kurir yang ditawarkan lewat <b>Mengantar</b> untuk semua toko; seller lalu memilih layanan dan kurir COD yang diizinkan di tokonya.
                </p>
                {couriers.map((c, i) => (
                  <div key={c.key}>
                    {i > 0 && <Separator />}
                    <div className="py-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Label htmlFor={`ku-${c.key}`} className="font-medium">{c.name}</Label>
                          {c.on && <Badge variant="success">Aktif</Badge>}
                          <span className="text-xs text-muted-foreground">{c.services.length} layanan</span>
                        </div>
                        <Switch id={`ku-${c.key}`} checked={c.on} onCheckedChange={(v) => toggleCourier(c.key, v)} />
                      </div>

                      {c.on && c.services.length > 0 && (
                        <div className="mt-2 grid gap-1.5 pl-1">
                          {c.services.map((s) => (
                            <div key={s.type} className="flex items-center justify-between gap-3 rounded-md border bg-muted/30 px-2.5 py-1.5">
                              <div className="min-w-0">
                                <span className="text-xs font-medium">{s.name}</span>
                                <span className="ml-2 text-[11px] text-muted-foreground">{GROUP_LABEL[s.group] ?? s.group}</span>
                              </div>
                              {s.cod ? (
                                <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px]">
                                  <Checkbox
                                    checked={codOn[`${c.key}:${s.type}`] ?? s.codAllowed}
                                    onCheckedChange={(v) => setCodOn((m) => ({ ...m, [`${c.key}:${s.type}`]: !!v }))}
                                  />
                                  COD
                                </label>
                              ) : (
                                // Kurir tidak melayani COD di layanan ini — tak ada yang bisa kita nyalakan.
                                <span className="shrink-0 text-[11px] text-muted-foreground">COD tak tersedia</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                <div className="flex justify-end pt-3">
                  <Button className="gap-1.5" disabled={pending} onClick={saveCouriersFn}>
                    <Save className="size-4" /> Simpan
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {section === "keuangan" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Receipt className="size-4 text-muted-foreground" /> Keuangan
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
                  <div className="space-y-1">
                    <label htmlFor="fin-ppn" className="text-sm font-medium">PPN 11% biaya berlangganan</label>
                    <p className="text-xs text-muted-foreground">
                      Global untuk SEMUA toko — bukan per-tenant. Saat aktif, tagihan langganan <span className="font-medium">berikutnya</span> (toko
                      baru maupun berjalan) ditagih DPP + PPN 11%; saat nonaktif, seller membayar harga flat tanpa PPN. Tagihan yang sudah terbit
                      tidak pernah diubah — faktur selalu menampilkan PPN yang tersimpan saat tagihan dibuat.
                    </p>
                  </div>
                  <Switch id="fin-ppn" checked={ppnOn} disabled={ppnSaving} onCheckedChange={flipPpn} />
                </div>
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Harga langganan: {IDR(BILLING.MONTHLY_IDR)}/bln (DPP). {ppnOn ? `Dengan PPN: ${IDR(subscriptionCharge(BILLING.MONTHLY_IDR, true).total)}/bln.` : `Saat ini seller membayar flat ${IDR(BILLING.MONTHLY_IDR)}/bln.`}
                </p>
              </CardContent>
            </Card>
          )}

          {section === "tim" && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Users className="size-4 text-muted-foreground" /> Tim Platform
                </CardTitle>
                <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
                  <DialogTrigger render={<Button variant="outline" size="sm" className="gap-1.5"><UserPlus className="size-4" /> Undang</Button>} />
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Undang operator platform</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4 py-2">
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="inv-name">Nama</Label>
                        <Input id="inv-name" value={invName} onChange={(e) => setInvName(e.target.value)} placeholder="Nama operator" />
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="inv-email">Email</Label>
                        <Input id="inv-email" type="email" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} placeholder="nama@tokophi.id" />
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label>Peran</Label>
                        <DropdownMenu>
                          <DropdownMenuTrigger render={<Button variant="outline" className="justify-between gap-2 font-normal">{roleLabel(invRole)}<ChevronDown className="size-4 text-muted-foreground" /></Button>} />
                          <DropdownMenuContent align="start" className="w-[--anchor-width]">
                            {ROLE_OPTIONS.map((r) => (
                              <DropdownMenuItem key={r} onClick={() => setInvRole(r)}>{roleLabel(r)}</DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <p className="text-xs text-muted-foreground">Password awal dibuat <span className="font-medium">acak</span> dan hanya ditampilkan sekali setelah operator ditambahkan — salin lalu berikan, tidak bisa dilihat lagi.</p>
                    </div>
                    <DialogFooter>
                      <DialogClose render={<Button variant="outline">Batal</Button>} />
                      <Button disabled={pending || !invEmail} onClick={submitInvite}>{pending ? "Menyimpan…" : "Undang"}</Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </CardHeader>
              <CardContent className="space-y-0">
                {team.map((m, i) => (
                  <div key={m.id}>
                    {i > 0 && <Separator />}
                    <div className="flex items-center justify-between py-3">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-9">
                          <AvatarFallback className="bg-primary/12 text-xs font-semibold text-primary">{initials(m.name)}</AvatarFallback>
                        </Avatar>
                        <div>
                          <div className="font-medium">{m.name}</div>
                          <div className="text-xs text-muted-foreground">{m.email}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {/* Own row excluded: resetting it revokes the cookie doing the resetting. The
                            action refuses it too — this only keeps the operator from finding out by
                            being logged out. Their own path is “Ubah kata sandi” in the shell menu. */}
                        {me.role === "owner" && m.id !== me.adminId && (
                          <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" disabled={resetting} onClick={() => setResetAsk(m)}>
                            <KeyRound className="size-3.5" /> Reset password
                          </Button>
                        )}
                        <Badge className={cn(ROLE_CLASS[m.role] ?? "bg-muted text-foreground")}>{roleLabel(m.role)}</Badge>
                      </div>
                    </div>
                  </div>
                ))}
                {team.length === 0 && <p className="py-4 text-sm text-muted-foreground">Belum ada operator.</p>}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      <ConfirmDelete
        open={!!resetAsk}
        onOpenChange={(o) => !o && setResetAsk(null)}
        title={`Reset password ${resetAsk?.email ?? ""}?`}
        description="Password lamanya langsung tidak berlaku dan semua sesinya dicabut. Password sementara tampil sekali di sini untuk diberikan ke operator itu."
        confirmLabel="Ya, reset"
        pending={resetting}
        onConfirm={() => {
          const m = resetAsk;
          setResetAsk(null);
          if (m) resetOperator(m);
        }}
      />
      <CredentialRevealDialog
        open={!!credReveal}
        onClose={() => setCredReveal(null)}
        title={credReveal?.title}
        email={credReveal?.email ?? ""}
        password={credReveal?.password ?? ""}
        description={credReveal?.description}
      />
    </div>
  );
}

// Collapsible group of payment channels (e.g. all Virtual Accounts). Header shows the group + how
// many are active; body lists each channel with its live "Aktif di AutoLaris" status + locked toggle.
function ChannelGroup({
  group,
  rows,
  onToggle,
}: {
  group: { kind: string; label: string; desc: string; icon: ReactNode };
  rows: PaymentChannelRow[];
  onToggle: (key: string, on: boolean) => void;
}) {
  const activeCount = rows.filter((r) => r.active).length;
  const enabledCount = rows.filter((r) => r.active && r.enabled).length;
  // open by default when something is on (or when there's only QRIS) so active groups aren't hidden
  const [open, setOpen] = useState(enabledCount > 0 || rows.length <= 1);
  return (
    <div className="overflow-hidden rounded-lg border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">{group.icon}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-sm font-medium">{group.label}</span>
            <Badge variant="secondary" className="border-transparent bg-muted text-[11px] text-muted-foreground">{activeCount}/{rows.length} aktif</Badge>
          </span>
          <span className="block truncate text-xs text-muted-foreground">{group.desc}</span>
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t px-3">
          {rows.map((c, i) => (
            <div key={c.key}>
              {i > 0 && <Separator />}
              <div className={cn("flex items-center justify-between py-2.5 max-md:gap-4 max-md:pr-3", c.active ? "" : "opacity-60")}>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Label htmlFor={`ch-${c.key}`} className="text-sm font-medium">{c.label}</Label>
                    {c.active ? (
                      <Badge variant="success">Aktif di AutoLaris</Badge>
                    ) : (
                      <Badge variant="secondary" className="border-transparent bg-muted text-muted-foreground">Belum aktif · Sync</Badge>
                    )}
                  </div>
                  <p className="text-[11px] uppercase text-muted-foreground">{c.key}</p>
                </div>
                {/* can't offer a channel AutoLaris rejects (rc≠00) — locked until Sync marks it active */}
                <Switch id={`ch-${c.key}`} checked={c.active && c.enabled} disabled={!c.active} onCheckedChange={(v) => onToggle(c.key, v)} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Fee reconciliation: ours vs the provider's, REPORT ONLY ────────────────────────────────────
//
// 🔵 The two columns are NOT the same fact, and the screen says so. "Jadwal kami" is what the
// SHOPPER is charged at checkout — an owner ruling recorded in specs/docs/FINANCE.md
// (@tokophi/lib/payment-fees). "Provider" is `admin`/`tipe_admin` from `GET /api/h2h/list_payment`:
// what AutoLaris nets from the platform. They are allowed to differ — the gap is platform margin
// or platform absorption — so a "Beda" row is information, not an error, and NOTHING here writes a
// fee. Auto-adjusting our schedule from the provider would move what shoppers pay on a number no
// owner approved, which is the one thing FINANCE.md exists to prevent.
function fmtFee(f: { type: "flat" | "pct" | "unknown"; value: number | null } | null): string {
  if (!f || f.value === null || f.type === "unknown") return "—";
  return f.type === "pct" ? `${(f.value * 100).toLocaleString("id-ID", { maximumFractionDigits: 3 })}%` : `Rp${f.value.toLocaleString("id-ID")}`;
}
const VERDICT: Record<FeeComparisonRow["verdict"], { word: string; variant: "success" | "warning" | "secondary" }> = {
  match: { word: "Sama", variant: "success" },
  differs: { word: "Beda", variant: "warning" },
  "not-compared": { word: "Tidak dibandingkan", variant: "secondary" },
};

const WIB = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" });

function FeeReconciliation({ rows, at }: { rows: FeeComparisonRow[]; at: number }) {
  if (rows.length === 0) return null;
  const differs = rows.filter((r) => r.verdict === "differs").length;
  const allMatch = rows.every((r) => r.verdict === "match");
  return (
    <div className="mt-4 overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-medium">Biaya: jadwal kami vs provider</p>
          <p className="text-xs text-muted-foreground">
            Dibaca dari AutoLaris {WIB.format(new Date(at))} WIB. Hanya laporan — tidak ada biaya yang diubah otomatis.
          </p>
        </div>
        <Badge variant={differs ? "warning" : allMatch ? "success" : "secondary"}>
          {differs ? `${differs} beda` : allMatch ? "Semua sama" : "Belum lengkap dibandingkan"}
        </Badge>
      </div>
      <ResponsiveTable
        cards={rows.map((r) => (
          <DataCard
            key={r.code}
            title={<span className="block wrap-anywhere text-sm font-medium">{r.label}<span className="block text-xs uppercase text-muted-foreground">{r.code}</span></span>}
            badge={<Badge variant={VERDICT[r.verdict].variant}>{VERDICT[r.verdict].word}</Badge>}
          >
            <DataRow label="Jadwal kami" strong>{fmtFee(r.ours)}</DataRow>
            <DataRow label="Provider" strong>{fmtFee(r.theirs)}</DataRow>
            {r.note && <DataRow label="Catatan"><span className="wrap-anywhere">{r.note}</span></DataRow>}
          </DataCard>
        ))}
        table={
          <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-3 py-2 font-medium">Channel</th>
              <th className="px-3 py-2 text-right font-medium">Jadwal kami</th>
              <th className="px-3 py-2 text-right font-medium">Provider</th>
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = VERDICT[r.verdict];
              return (
                <tr key={r.code} className="border-b last:border-0 align-top">
                  <td className="px-3 py-2">
                    <span className="font-medium">{r.label}</span>
                    <span className="block text-[11px] uppercase text-muted-foreground">{r.code}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtFee(r.ours)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmtFee(r.theirs)}
                    <span className="block text-[11px] text-muted-foreground">{r.theirs.raw}</span>
                  </td>
                  <td className="px-3 py-2">
                    {/* WCAG 1.4.1 — the verdict is a WORD, the colour is only the second signal. */}
                    <Badge variant={v.variant}>{v.word}</Badge>
                    <span className="mt-1 block max-w-[24rem] text-[11px] text-muted-foreground">{r.note}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
          </div>
        }
      />
    </div>
  );
}

