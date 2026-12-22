"use client";

import { Lock } from "lucide-react";
import { EmptyState } from "@tokophi/ui/admin/empty-state";

/** What a role sees on a page it may not read. Says who can change that; never a blank or a 404. */
export function NoAccess({ what }: { what: string }) {
  return (
    <EmptyState
      kind="kosong"
      icon={Lock}
      title={`Peran Anda tidak bisa membuka ${what}`}
      desc="Minta Pemilik toko mengubah peran Anda di Pengaturan › Tim."
      action={{ label: "Kembali ke Dashboard", href: "/" }}
    />
  );
}
