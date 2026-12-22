import { Handshake, Search } from "lucide-react";
import { db } from "@tokophi/db";
import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { AFFILIATE_LIST_LIMIT, listAffiliateAccounts, type AffiliateAccountStatusFilter } from "@/lib/affiliate-accounts";
import { Badge } from "@tokophi/ui/badge";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { num } from "@tokophi/lib/format";
import { AffiliateAccountsClient } from "./affiliate-accounts-client";
import { PageHeader } from "@tokophi/ui/admin/page-header";

export const dynamic = "force-dynamic";

/**
 * `/affiliate` — affiliate ACCOUNTS (ADR 0022: affiliates sign in at affiliate.tokophi.com with email +
 * password, separate from merchants and shoppers). Support desk for operators: find an account,
 * hand over a temporary password (shown once) when needed, or disable/enable access. Store-level affiliate
 * rows (approval, commissions) stay the seller's business in their own panel; this screen only shows
 * which stores an account is bound to.
 *
 * Search and status filter are a GET form — the URL is the state, like `/log-sistem`.
 */
export default async function AffiliateAccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await platformRouteGate("/affiliate");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const params = await searchParams;
  const rawQ = params.q;
  const q = (Array.isArray(rawQ) ? rawQ[0] : rawQ)?.trim().slice(0, 100) ?? "";
  const rawStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const status: AffiliateAccountStatusFilter | null = rawStatus === "aktif" || rawStatus === "nonaktif" ? rawStatus : null;
  const { rows, total } = await listAffiliateAccounts(db, q, status);
  const filtered = Boolean(q || status);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Handshake}
        title="Akun Affiliate"
        desc="Akun yang dipakai affiliate untuk masuk ke area affiliate TokoΦ. Reset kata sandi hanya untuk pemilik akun yang menghubungi kami dari email akunnya; kata sandi baru tampil sekali dan semua sesinya dicabut."
      >
        <Badge variant="outline" className="w-fit tabular-nums">
          {num(total)} akun{filtered ? " (tersaring)" : ""}
        </Badge>
      </PageHeader>

      <form method="get" action="/affiliate" className="flex flex-wrap items-end gap-2" role="search" aria-label="Cari akun affiliate">
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Cari email, nama, WhatsApp, kode, atau toko
          <Input name="q" type="search" defaultValue={q} placeholder="mis. rina@…, 0812…, RINA10, atau nama toko" maxLength={100} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Status akun
          <select
            name="status"
            defaultValue={status ?? ""}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
          >
            <option value="">Semua status</option>
            <option value="aktif">Aktif</option>
            <option value="nonaktif">Nonaktif</option>
          </select>
        </label>
        <Button type="submit" variant="outline">
          <Search data-icon="inline-start" /> Cari
        </Button>
        {filtered ? <Button nativeButton={false} variant="ghost" render={<a href="/affiliate">Hapus filter</a>} /> : null}
      </form>

      <AffiliateAccountsClient
        rows={rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), disabledAt: r.disabledAt?.toISOString() ?? null }))}
        filtered={filtered}
      />
      {total > rows.length && (
        <p className="text-xs text-muted-foreground">
          Menampilkan {num(rows.length)} akun terbaru dari {num(total)} (batas {num(AFFILIATE_LIST_LIMIT)}). Persempit dengan pencarian.
        </p>
      )}
    </div>
  );
}
