import { CircleUser } from "lucide-react";
import { PageHeader } from "@tokophi/ui/admin/page-header";
import { AkunNav } from "./akun-nav";

export default function AkunLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6">
      <PageHeader icon={CircleUser} title="Akun" desc="Kelola profil, keamanan, dan langganan Anda." />
      <AkunNav />
      {children}
    </div>
  );
}
