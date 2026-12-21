"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Minus, Plus, Search, X, ShoppingBag, CreditCardIcon, MapPinIcon, PackageIcon, ReceiptTextIcon, UserRoundIcon } from "lucide-react";

import { PageHeader } from "@tokophi/ui/admin/page-header";
import { Card, CardHeader, CardTitle, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import { IDR, num } from "@tokophi/lib/format";
import { cn } from "@tokophi/ui/lib/utils";
import { useActionTransition } from "@/components/admin/use-action-transition";
import { useCan } from "@/components/admin/permissions";
import type { SellableVariant } from "@/lib/data/manual-order";
import type { Area } from "@/lib/data/areas";
import {
  createManualOrder,
  quoteManualOrder,
  searchManualOrderAreas,
  type ManualOrderRate,
} from "@/lib/actions/manual-order";

type Line = SellableVariant & { qty: number };
const lineKey = (v: { handle: string; variant: string }) => `${v.handle}\u0000${v.variant}`;
const rateKey = (r: { code: string; type: string }) => `${r.code}:${r.type}`;
/** The provider answers "2-4" for some services and "2-3 hari" for others. */
const etdLabel = (etd: string) => (/^\d+(\s*-\s*\d+)?$/.test(etd.trim()) ? `${etd.trim()} hari` : etd);
const variantLabel = (v: SellableVariant) => (v.variant && v.variant !== "Default" ? `${v.product} · ${v.variant}` : v.product);

export function ManualOrderClient({ variants }: { variants: SellableVariant[] }) {
  const router = useRouter();
  const canWrite = useCan("orders:write");
  const [pending, startTransition] = useActionTransition();

  const [query, setQuery] = React.useState("");
  const [lines, setLines] = React.useState<Line[]>([]);
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [areaQuery, setAreaQuery] = React.useState("");
  const [areas, setAreas] = React.useState<Area[]>([]);
  const [area, setArea] = React.useState<Area | null>(null);
  const [alamat, setAlamat] = React.useState("");
  const [kodepos, setKodepos] = React.useState("");
  const [payment, setPayment] = React.useState<"cod" | "transfer">("cod");
  const [rates, setRates] = React.useState<ManualOrderRate[] | null>(null);
  const [rateError, setRateError] = React.useState("");
  const [picked, setPicked] = React.useState("");
  const [error, setError] = React.useState<{ message: string; field?: string } | null>(null);
  // Set once the order exists: the button must not fire again while the detail page is loading.
  const [done, setDone] = React.useState(false);
  // A quote answers ONE cart. If the cart changed while it was in flight, its answer is dropped.
  const quoteSeq = React.useRef(0);

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const chosen = new Set(lines.map(lineKey));
    return variants
      .filter((v) => !chosen.has(lineKey(v)) && `${v.product} ${v.variant}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [query, variants, lines]);

  // A quote belongs to one cart, one destination and one payment method. Changing any of them
  // makes the listed prices stale, so they are dropped and must be asked for again.
  const dropQuote = () => {
    quoteSeq.current += 1;
    setRates(null);
    setPicked("");
    setRateError("");
  };
  const changeLines = (next: Line[]) => {
    setLines(next);
    dropQuote();
  };

  const searchAreas = () => {
    if (areaQuery.trim().length < 3) return;
    startTransition(async () => {
      const found = await searchManualOrderAreas(areaQuery);
      setAreas(found);
      if (!found.length) toast.error("Kecamatan tidak ditemukan.");
    });
  };

  const askRates = () => {
    if (!area) return;
    const seq = (quoteSeq.current += 1);
    startTransition(async () => {
      const r = await quoteManualOrder({
        destId: area.id,
        items: lines.map((l) => ({ handle: l.handle, variant: l.variant, qty: l.qty })),
        cod: payment === "cod",
      });
      if (seq !== quoteSeq.current) return;
      if (!r.ok) {
        setRates(null);
        setRateError(r.error);
        return;
      }
      setRateError("");
      setRates(r.rates);
      setPicked("");
    });
  };

  const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const rate = rates?.find((r) => rateKey(r) === picked) ?? null;
  const usable = (r: ManualOrderRate) => payment !== "cod" || r.cod;
  const ready = canWrite && !done && lines.length > 0 && !!area && !!rate && usable(rate) && name.trim() && phone.trim() && alamat.trim() && /^\d{5}$/.test(kodepos);

  const submit = () => {
    if (!area || !rate) return;
    setError(null);
    startTransition(async () => {
      const r = await createManualOrder({
        items: lines.map((l) => ({ handle: l.handle, variant: l.variant, qty: l.qty })),
        customer: { name: name.trim(), phone: phone.trim(), ...(email.trim() ? { email: email.trim() } : {}) },
        address: { alamat: alamat.trim(), kodepos },
        destId: area.id,
        shipping: { service: rate.code, serviceType: rate.type },
        payment,
      });
      if (!r.ok) {
        setError({ message: r.error, field: r.field });
        toast.error(r.error);
        return;
      }
      setDone(true);
      toast.success(`Pesanan ${r.orderNumber} dibuat, total ${IDR(r.total)}.`);
      router.push(`/pesanan/${r.orderNumber}`);
    });
  };

  return (
    <div>
      <PageHeader icon={ShoppingBag} title="Buat pesanan" desc="Untuk pesanan yang masuk lewat WhatsApp atau langsung di toko. Harga, ongkir, dan stok dihitung sama seperti pesanan dari toko online.">
        <Button variant="outline" nativeButton={false} className="gap-2" render={<Link href="/pesanan" />}>
          <ArrowLeft className="size-4" aria-hidden /> Kembali
        </Button>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle><PackageIcon aria-hidden />Produk</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  aria-label="Cari produk"
                  placeholder="Cari nama produk atau varian"
                  className="pl-9"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              {query.trim() && (
                <ul className="divide-y rounded-lg border" data-product-results>
                  {matches.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">Tidak ada produk aktif yang cocok.</li>}
                  {matches.map((v) => (
                    <li key={lineKey(v)}>
                      <button
                        type="button"
                        disabled={v.stock <= 0}
                        onClick={() => {
                          changeLines([...lines, { ...v, qty: 1 }]);
                          setQuery("");
                        }}
                        className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-foreground/5 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <span className="min-w-0 truncate">{variantLabel(v)}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {IDR(v.price)} · {v.stock > 0 ? `stok ${num(v.stock)}` : "stok habis"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {lines.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada produk. Cari lalu pilih untuk menambahkan.</p>
              ) : (
                <ul className="divide-y" data-order-lines>
                  {lines.map((l) => (
                    <li key={lineKey(l)} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="truncate text-sm font-medium">{variantLabel(l)}</p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          {IDR(l.price)} · stok {num(l.stock)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button type="button" variant="outline" size="icon" aria-label={`Kurangi ${variantLabel(l)}`} disabled={l.qty <= 1}
                          onClick={() => changeLines(lines.map((x) => (lineKey(x) === lineKey(l) ? { ...x, qty: x.qty - 1 } : x)))}>
                          <Minus className="size-4" aria-hidden />
                        </Button>
                        <span className="w-8 text-center text-sm tabular-nums" aria-label={`Jumlah ${variantLabel(l)}`}>{l.qty}</span>
                        <Button type="button" variant="outline" size="icon" aria-label={`Tambah ${variantLabel(l)}`} disabled={l.qty >= l.stock}
                          onClick={() => changeLines(lines.map((x) => (lineKey(x) === lineKey(l) ? { ...x, qty: x.qty + 1 } : x)))}>
                          <Plus className="size-4" aria-hidden />
                        </Button>
                      </div>
                      <span className="w-28 text-right text-sm tabular-nums">{IDR(l.price * l.qty)}</span>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Hapus ${variantLabel(l)}`} onClick={() => changeLines(lines.filter((x) => lineKey(x) !== lineKey(l)))}>
                        <X className="size-4" aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle><UserRoundIcon aria-hidden />Pembeli</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="mo-nama">Nama</Label>
                <Input id="mo-nama" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={error?.field === "nama" || undefined} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="mo-wa">No. WhatsApp</Label>
                <Input id="mo-wa" type="tel" inputMode="tel" autoComplete="off" placeholder="08xxxxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={error?.field === "whatsapp" || undefined} />
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="mo-email">Email (opsional)</Label>
                <Input id="mo-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={error?.field === "email" || undefined} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle><MapPinIcon aria-hidden />Alamat pengiriman</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="mo-kec">Kecamatan</Label>
                {area ? (
                  <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm" data-area-picked>
                    <span className="min-w-0 truncate">{area.text}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => { setArea(null); setAreas([]); dropQuote(); }}>Ganti</Button>
                  </div>
                ) : (
                  <>
                    <div className="flex gap-2">
                      <Input id="mo-kec" placeholder="Ketik minimal 3 huruf, lalu Cari" value={areaQuery}
                        onChange={(e) => setAreaQuery(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchAreas(); } }} />
                      <Button type="button" variant="outline" disabled={pending || areaQuery.trim().length < 3} onClick={searchAreas}>Cari</Button>
                    </div>
                    {areas.length > 0 && (
                      <ul className="divide-y rounded-lg border" data-area-results>
                        {areas.map((a) => (
                          <li key={a.id}>
                            <button type="button" className="min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-foreground/5"
                              onClick={() => { setArea(a); setAreas([]); dropQuote(); }}>
                              {a.text}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="mo-alamat">Alamat lengkap</Label>
                <Textarea id="mo-alamat" rows={2} placeholder="Nama jalan, nomor rumah, RT/RW" value={alamat} onChange={(e) => setAlamat(e.target.value)} aria-invalid={error?.field === "alamat" || undefined} />
              </div>
              <div className="grid gap-2 sm:max-w-40">
                <Label htmlFor="mo-kodepos">Kode pos</Label>
                <Input id="mo-kodepos" inputMode="numeric" maxLength={5} value={kodepos} onChange={(e) => setKodepos(e.target.value.replace(/\D/g, "").slice(0, 5))} aria-invalid={error?.field === "kodepos" || undefined} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle><CreditCardIcon aria-hidden />Pembayaran dan pengiriman</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div role="radiogroup" aria-label="Metode pembayaran" className="inline-flex w-fit rounded-lg border p-0.5">
                {([["cod", "COD"], ["transfer", "Transfer Bank"]] as const).map(([value, label]) => (
                  <button key={value} type="button" role="radio" aria-checked={payment === value}
                    onClick={() => { setPayment(value); dropQuote(); }}
                    className={cn("min-h-9 rounded-md px-3 text-sm", payment === value ? "bg-foreground/8 font-medium" : "text-muted-foreground hover:bg-foreground/5")}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" disabled={pending || !area || lines.length === 0} onClick={askRates}>
                  {rates ? "Cek ulang ongkir" : "Cek ongkir"}
                </Button>
                {(!area || lines.length === 0) && <p className="text-sm text-muted-foreground">Pilih produk dan kecamatan dulu.</p>}
              </div>
              {rateError && <p role="alert" className="text-sm text-destructive">{rateError}</p>}
              {rates && rates.length === 0 && <p className="text-sm text-muted-foreground">Tidak ada layanan untuk tujuan ini.</p>}
              {rates && rates.length > 0 && (
                <ul role="radiogroup" aria-label="Layanan pengiriman" className="divide-y rounded-lg border" data-rates>
                  {rates.map((r) => {
                    const ok = usable(r);
                    return (
                      <li key={rateKey(r)}>
                        <button type="button" role="radio" aria-checked={picked === rateKey(r)} disabled={!ok} onClick={() => setPicked(rateKey(r))}
                          className={cn("flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-60",
                            picked === rateKey(r) ? "bg-foreground/8" : "hover:bg-foreground/5")}>
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{r.name}</span>
                            <span className="block text-xs text-muted-foreground">{ok ? etdLabel(r.etd) : "Tidak tersedia untuk COD"}</span>
                          </span>
                          <span className="shrink-0 tabular-nums">{IDR(r.cost)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle><ReceiptTextIcon aria-hidden />Ringkasan</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 tabular-nums">
                <dt className="text-muted-foreground">Subtotal ({num(lines.reduce((n, l) => n + l.qty, 0))} barang)</dt>
                <dd className="text-right">{IDR(subtotal)}</dd>
                <dt className="text-muted-foreground">Ongkir</dt>
                <dd className="text-right">{rate ? IDR(rate.cost) : "—"}</dd>
                <dt className="font-medium">Perkiraan total</dt>
                <dd className="text-right font-medium" data-estimate>{rate ? IDR(subtotal + rate.cost) : "—"}</dd>
              </dl>
              <p className="text-xs text-muted-foreground">
                Total akhir dihitung saat pesanan dibuat dan bisa berbeda dari perkiraan, misalnya karena biaya COD, pajak, atau harga flash sale.
              </p>
              {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
              <Button type="button" disabled={pending || !ready} onClick={submit}>
                {pending ? "Memproses…" : "Buat pesanan"}
              </Button>
              {!canWrite && <p className="text-xs text-muted-foreground">Peran Anda tidak dapat membuat pesanan.</p>}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
