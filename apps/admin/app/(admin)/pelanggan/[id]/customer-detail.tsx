"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomer } from "@/lib/actions/customers";
import { useCan } from "@/components/admin/permissions";
import {
  ArrowLeft,
  MessageCircle,
  Mail,
  Phone,
  MapPin,
  UserPlus,
  ShoppingBag,
  Award,
  Plus,
  Save,
  X,
  ActivityIcon,
  LayersIcon,
  MapPinIcon,
  PhoneIcon,
  ShoppingBagIcon,
  TagIcon,
} from "lucide-react";

import type { CustomerOrder, CustomerRow } from "@/lib/data/customers";
import { AccountBadge } from "@/components/admin/pelanggan/account-badge";
import { SEGMENTS, SegmentBadge } from "@/components/admin/pelanggan/segment-badge";
import { IDR, num, timeAgo, waLink } from "@tokophi/lib/format";

import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tokophi/ui/table";
import { OrderStatusBadge } from "@/components/admin/order-status";

export function CustomerDetail({
  customer,
  orders,
}: {
  customer: CustomerRow;
  // Real order history for THIS customer (matched on orders.customer_id, from the DB).
  orders: CustomerOrder[];
}) {
  // Already sorted newest-first by the data layer; show the 6 most recent.
  const recentOrders = orders.slice(0, 6);
  const lastOrder = orders[0];
  const firstOrder = orders[orders.length - 1];

  const avgOrder =
    customer.orders > 0
      ? IDR(Math.round(customer.spent / customer.orders))
      : "—";

  // ---- editable tags + notes (persist to Postgres) ----
  const [tags, setTags] = React.useState<string[]>(
    customer.tags ?? ["pelanggan", SEGMENTS[customer.segment].label.toLowerCase()],
  );
  const [tagInput, setTagInput] = React.useState("");
  const [note, setNote] = React.useState(customer.notes ?? "");

  function addTag() {
    const t = tagInput.trim().toLowerCase();
    if (!t || tags.includes(t)) {
      setTagInput("");
      return;
    }
    setTags((prev) => [...prev, t]);
    setTagInput("");
  }
  function removeTag(t: string) {
    setTags((prev) => prev.filter((x) => x !== t));
  }

  const router = useRouter();
  const canWrite = useCan("customers:write");
  const [saving, startSaving] = useActionTransition();
  const saveProfile = () => {
    if (!canWrite) {
      toast.error("Akses ditolak — peran Anda tidak bisa mengubah pelanggan");
      return;
    }
    startSaving(async () => {
      try {
        await updateCustomer(customer.id, { tags, notes: note });
        toast.success("Catatan pelanggan disimpan");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menyimpan"));
      }
    });
  };

  const waHref = waLink(customer.phone, `Halo kak ${customer.name} 👋`);

  const stats = [
    { label: "Total belanja", value: IDR(customer.spent, { compact: true }) },
    { label: "Jumlah pesanan", value: num(customer.orders) },
    { label: "Rata-rata pesanan", value: avgOrder },
    {
      label: "Terakhir belanja",
      value: lastOrder ? timeAgo(lastOrder.minutesAgo) : "Belum ada",
    },
  ];

  const timeline = [
    {
      icon: UserPlus,
      title: "Bergabung",
      desc: timeAgo(customer.joinedDaysAgo * 24 * 60),
    },
    {
      icon: ShoppingBag,
      title: "Pesanan pertama",
      desc: firstOrder ? timeAgo(firstOrder.minutesAgo) : "Belum ada pesanan",
    },
    {
      icon: Award,
      title: `Menjadi pelanggan ${SEGMENTS[customer.segment].label}`,
      desc: "Berdasarkan riwayat belanja",
    },
  ];

  return (
    <div>
      {/* Top bar */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            nativeButton={false}
            render={<Link href="/pelanggan" />}
            aria-label="Kembali ke Pelanggan"
          >
            <ArrowLeft />
          </Button>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              <Link href="/pelanggan" className="hover:underline">
                Pelanggan
              </Link>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold tracking-tight">
                {customer.name}
              </h1>
              <SegmentBadge segment={customer.segment} />
              <AccountBadge registered={customer.registered} />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            className="gap-2 bg-primary text-primary-foreground hover:bg-primary/80"
            nativeButton={false}
            render={
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            <MessageCircle className="size-4" aria-hidden /> Kirim WhatsApp
          </Button>
          {/* No address on file: a disabled button, not a `mailto:` with nothing after the colon. */}
          {customer.email ? (
            <Button
              variant="outline"
              className="gap-2"
              nativeButton={false}
              render={<a href={`mailto:${customer.email}`} />}
            >
              <Mail className="size-4" aria-hidden /> Kirim email
            </Button>
          ) : (
            <Button variant="outline" className="gap-2" disabled>
              <Mail className="size-4" aria-hidden /> Kirim email
            </Button>
          )}
        </div>
      </div>

      {/* Two columns */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* MAIN */}
        <div className="space-y-5 lg:col-span-2">
          {/* stat row */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {stats.map((s) => (
                <div key={s.label} className="rounded-lg bg-card p-5">
                  <div className="text-xs text-muted-foreground">
                    {s.label}
                  </div>
                  <div className="mt-1.5 text-lg font-bold tracking-tight tabular-nums">
                    {s.value}
                  </div>
                </div>
              ))}
          </div>

          {/* recent orders */}
          <Card className="gap-0 py-0">
            <CardHeader className="px-5 py-4">
              <CardTitle className="text-base"><ShoppingBagIcon aria-hidden />Pesanan terakhir</CardTitle>
            </CardHeader>
            {recentOrders.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-5">Pesanan</TableHead>
                    <TableHead className="max-sm:hidden">Waktu</TableHead>
                    <TableHead className="text-right max-sm:hidden">Item</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="pr-5">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentOrders.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="pl-5 font-mono text-sm font-medium">
                        {o.id}
                        {o.savedToAccount && (
                          <span className="ml-2 font-sans text-xs font-normal text-primary">
                            Tersimpan di Akun TokoΦ
                          </span>
                        )}
                        <span className="block font-sans text-xs font-normal text-muted-foreground sm:hidden">{timeAgo(o.minutesAgo)}</span>
                      </TableCell>
                      <TableCell className="max-sm:hidden text-sm text-muted-foreground tabular-nums">
                        {timeAgo(o.minutesAgo)}
                      </TableCell>
                      <TableCell className="text-right max-sm:hidden tabular-nums">
                        {num(o.items)}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {IDR(o.total)}
                      </TableCell>
                      <TableCell className="pr-5">
                        <OrderStatusBadge status={o.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="px-5 py-12 text-center text-sm text-muted-foreground">
                Belum ada pesanan
              </div>
            )}
          </Card>

          {/* activity */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base"><ActivityIcon aria-hidden />Aktivitas</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative space-y-6">
                {timeline.map((t, i) => (
                  <li key={i} className="flex gap-3">
                    <div className="relative flex flex-col items-center">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <t.icon aria-hidden className="size-4" />
                      </span>
                      {i < timeline.length - 1 && (
                        <span aria-hidden className="mt-1 w-0.5 flex-1 rounded-full bg-muted" />
                      )}
                    </div>
                    <div className="pb-1">
                      <div className="text-sm font-medium">{t.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {t.desc}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        {/* SIDEBAR */}
        <div className="space-y-5 lg:col-span-1">
          {/* contact */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base"><PhoneIcon aria-hidden />Kontak</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center gap-2.5">
                <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                {customer.email ? (
                  <a href={`mailto:${customer.email}`} className="truncate hover:underline">
                    {customer.email}
                  </a>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <Phone aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="tabular-nums">{customer.phone ? `+${customer.phone}` : "—"}</span>
                {customer.phone && <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-success hover:underline"
                >
                  WhatsApp
                </a>}
              </div>
              <div className="flex items-center gap-2.5">
                <MapPin aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span>{customer.city || "—"}</span>
              </div>
            </CardContent>
          </Card>

          {/* shipping address — only what we actually store (no street/postal column yet) */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base"><MapPinIcon aria-hidden />Alamat pengiriman</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="font-medium">{customer.name}</div>
              <div className="text-muted-foreground tabular-nums">
                {customer.phone ? `+${customer.phone}` : "—"}
              </div>
              {customer.city ? (
                <>
                  <div className="text-muted-foreground">{customer.city}</div>
                  <div className="text-muted-foreground">Indonesia</div>
                </>
              ) : (
                <div className="text-muted-foreground">
                  Belum ada alamat tersimpan
                </div>
              )}
            </CardContent>
          </Card>

          {/* tags + notes */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base"><TagIcon aria-hidden />Tag</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs font-medium"
                  >
                    {t}
                    <button
                      type="button"
                      onClick={() => removeTag(t)}
                      aria-label={`Hapus tag ${t}`}
                      className="relative text-muted-foreground hover:text-foreground max-md:after:absolute max-md:after:-inset-4"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
                {tags.length === 0 && (
                  <span className="text-xs text-muted-foreground">
                    Belum ada tag
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Label htmlFor="tag-baru" className="sr-only">Tag baru</Label>
                <Input
                  id="tag-baru"
                  autoComplete="off"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                  placeholder="Tambah tag, lalu Enter"
                  className="h-8"
                />
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={addTag}
                  aria-label="Tambah tag"
                >
                  <Plus className="size-4" />
                </Button>
              </div>

              <div className="space-y-1.5 pt-2">
                <Label htmlFor="catatan">Catatan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
                <Textarea
                  id="catatan"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Catatan internal tentang pelanggan ini…"
                  className="min-h-20 resize-none"
                />
              </div>
              {canWrite && (
                <Button onClick={saveProfile} disabled={saving} className="w-full">
                  <Save aria-hidden />
                  {saving ? "Menyimpan…" : "Simpan tag & catatan"}
                </Button>
              )}
            </CardContent>
          </Card>

          {/* segment + account */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base"><LayersIcon aria-hidden />Segmen</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <SegmentBadge segment={customer.segment} />
                <div className="text-sm text-muted-foreground">
                  Pelanggan sejak {num(customer.joinedDaysAgo)} hari lalu
                </div>
              </div>

              {/* Akun (TokoΦ Account link, ADR 0016; or the older customers.registered_at). Tamu = normal: belanja di sini tidak pernah
                  mewajibkan akun, dan memang tidak boleh — itu keputusan, bukan kekurangan data. */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <AccountBadge registered={customer.registered} />
                </div>
                <div className="text-sm text-muted-foreground">
                  {customer.accountLinked
                    ? `Terhubung ke Akun TokoΦ sejak ${num(customer.registeredDaysAgo ?? 0)} hari lalu — pembeli bisa melihat status & resi pesanan yang ia simpan dari toko ini. Isi akunnya (email, alamat, toko lain) tidak terlihat oleh toko.`
                    : customer.registered
                    ? `Membuat akun ${num(customer.registeredDaysAgo ?? 0)} hari lalu — bisa masuk & melihat riwayat pesanannya sendiri.`
                    : "Belanja tanpa akun. Normal — checkout tidak pernah mewajibkan pendaftaran. Dikenali lewat nomor WhatsApp & email."}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
