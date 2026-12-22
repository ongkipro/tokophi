import { Calculator, TriangleAlert } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@tokophi/ui/card";
import { Separator } from "@tokophi/ui/separator";
import { IDR } from "@tokophi/lib/format";
import type { OrderAffiliateRecord, OrderFinancialBreakdown } from "@/lib/data/order-detail";

/**
 * "Hitungan pesanan": what the buyer paid, what is taken off, what stays with the store. It replaced the
 * "Rekonsiliasi" card, which showed our own write-path check and the frozen platform balance to a seller who could
 * act on neither. Every figure is the view's (`order_seller_entitlements`), so Keuangan and Laporan agree with it.
 */
export function OrderMoneyCard({ f, affiliate, cancelled }: { f: OrderFinancialBreakdown; affiliate: OrderAffiliateRecord | null; cancelled: boolean }) {
  const commission = affiliate && affiliate.state !== "batal" ? affiliate.commissionIdr : 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Calculator className="size-4 text-primary" aria-hidden /> Hitungan pesanan</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <Row label="Dibayar pembeli" value={f.buyerPayable} />
        {/* Before Mengantar the ongkir and payment fee never reached the store: say why omzet is smaller. */}
        {f.buyerPayable > f.sellerEntitlement && <Row label="Ongkir & biaya, bukan milik toko" value={f.sellerEntitlement - f.buyerPayable} />}
        <Row label="Omzet toko" value={f.sellerEntitlement} strong />
        <Row label={f.shippingActual == null ? "Ongkir kurir (perkiraan)" : "Ongkir kurir"} value={-f.shippingDeductionEst} hideZero />
        <Row label="Biaya COD Mengantar (perkiraan)" value={-f.codDeductionEst} hideZero />
        <Row label="Biaya admin pembayaran" value={-(f.sellerEntitlement - f.shippingDeductionEst - f.codDeductionEst - f.netEst)} hideZero />
        {commission > 0 && <Row label={`Komisi ${affiliate!.name}`} value={-commission} />}
        <Separator />
        <Row label="Sisa untuk toko" value={f.netEst - commission} strong />
        {cancelled && <p className="text-xs text-muted-foreground">Pesanan batal atau retur tidak dihitung sebagai penjualan.</p>}
        {f.mismatch && (
          <p className="flex gap-2 rounded-md bg-warning/10 px-2.5 py-2 text-xs text-warning">
            <TriangleAlert className="size-4 shrink-0" aria-hidden /> Catatan angka pesanan ini tidak cocok. Kirim nomor pesanan lewat menu Bantuan.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Row({ label, value, strong, hideZero }: { label: string; value: number; strong?: boolean; hideZero?: boolean }) {
  if (hideZero && value === 0) return null;
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-semibold" : ""}`}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="shrink-0 tabular-nums">{value < 0 ? `−${IDR(-value)}` : IDR(value)}</span>
    </div>
  );
}
