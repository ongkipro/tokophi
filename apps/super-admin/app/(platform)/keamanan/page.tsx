import { ShieldCheck } from "lucide-react";
import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { getPlatformSecurity } from "@/lib/actions/security";
import { mustEnrolTwoFactor } from "@/lib/two-factor-policy";
import { SecurityClient } from "./security-client";

export const metadata = { title: "Keamanan | Super Admin TokoΦ" };
export const dynamic = "force-dynamic";

export default async function KeamananPage() {
  const gate = await platformRouteGate("/keamanan");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;
  const sec = await getPlatformSecurity();
  if (!sec) return null;
  const forced = mustEnrolTwoFactor(gate.admin);
  return (
    <div className="space-y-5">
      <PageHeader icon={ShieldCheck} title="Keamanan" desc="Autentikasi 2 langkah untuk akun operator Anda." />
      {forced && (
        <p role="alert" className="rounded-lg border border-warning/40 bg-warning/5 px-3.5 py-2.5 text-sm">
          Peran <span className="font-medium">owner</span> wajib memakai autentikasi 2 langkah. Aktifkan dulu di bawah — halaman lain dan semua aksi terkunci sampai 2FA aktif.
        </p>
      )}
      <div className="max-w-xl">
        <SecurityClient email={sec.email} enabled={sec.enabled} recoveryLeft={sec.recoveryLeft} required={sec.role === "owner"} />
      </div>
    </div>
  );
}
