import { Ticket } from "lucide-react";
import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { listSignupCodes } from "@/lib/shipping-data";
import { KodeDaftarClient } from "./kode-daftar-client";
import { PageHeader } from "@tokophi/ui/admin/page-header";

export const dynamic = "force-dynamic";

export default async function KodeDaftarPage() {
  const gate = await platformRouteGate("/kode-daftar");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;
  const codes = await listSignupCodes();
  return (
    <div className="space-y-5">
      <PageHeader
        icon={Ticket}
        title="Kode Daftar"
        desc="Kode yang dimasukkan calon seller di halaman daftar memberi potongan sekali untuk tagihan langganan pertamanya (bila diisi) dan mencatat asal mitra/kampanye. Semua toko baru menggunakan pengiriman Mengantar. Kode tidak pernah dihapus — nonaktifkan bila tidak dipakai lagi."
      />
      <KodeDaftarClient codes={codes} signupBase={`${(process.env.ADMIN_URL ?? "http://localhost:3000").replace(/\/+$/, "")}/daftar`} />
    </div>
  );
}
