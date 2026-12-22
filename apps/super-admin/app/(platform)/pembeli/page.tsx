import { Search, UserRound } from "lucide-react";
import { db } from "@tokophi/db";
import { num } from "@tokophi/lib/format";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { Badge } from "@tokophi/ui/badge";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { RouteDenied } from "@/components/route-denied";
import { BUYER_LIST_LIMIT, BUYER_STATUSES, listBuyerAccounts, type BuyerAccountStatus } from "@/lib/buyer-accounts";
import { platformRouteGate } from "@/lib/platform-auth";
import { BuyerAccountsClient } from "./buyer-accounts-client";

export const dynamic = "force-dynamic";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** `/pembeli` — TokoΦ buyer accounts (ADR 0016, G-06). Search and status are a GET form: the URL is the state. */
export default async function BuyerAccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await platformRouteGate("/pembeli");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const params = await searchParams;
  const q = first(params.q)?.trim().slice(0, 100) ?? "";
  const status = BUYER_STATUSES.find((s) => s === first(params.status)) ?? (null as BuyerAccountStatus | null);
  const { rows, total } = await listBuyerAccounts(db, q, status);
  const filtered = Boolean(q || status);

  return (
    <div className="space-y-5">
      <PageHeader icon={UserRound} title="Akun Pembeli" desc="Akun TokoΦ yang dipakai pembeli untuk menyimpan pesanan dari berbagai toko.">
        <Badge variant="outline" className="w-fit tabular-nums">
          {num(total)} akun{filtered ? " (tersaring)" : ""}
        </Badge>
      </PageHeader>

      <form method="get" action="/pembeli" className="flex flex-wrap items-end gap-2" role="search" aria-label="Cari akun pembeli">
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Cari email, nama, toko, atau ID akun
          <Input name="q" type="search" defaultValue={q} placeholder="mis. sari@…, Sari, atau nama toko" maxLength={100} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Status akun
          <select
            name="status"
            defaultValue={status ?? ""}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
          >
            <option value="">Semua status</option>
            <option value="active">Aktif</option>
            <option value="suspended">Dinonaktifkan</option>
            <option value="closed">Ditutup</option>
          </select>
        </label>
        <Button type="submit" variant="outline">
          <Search data-icon="inline-start" /> Cari
        </Button>
        {filtered ? <Button nativeButton={false} variant="ghost" render={<a href="/pembeli">Hapus filter</a>} /> : null}
      </form>

      <BuyerAccountsClient rows={rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))} filtered={filtered} />
      {total > rows.length && (
        <p className="text-xs text-muted-foreground">
          Menampilkan {num(rows.length)} akun terbaru dari {num(total)} (batas {num(BUYER_LIST_LIMIT)}). Persempit dengan pencarian.
        </p>
      )}
    </div>
  );
}
