"use client";
import { useRouter } from "next/navigation";
import { TwoFactorCard } from "@tokophi/ui/admin/two-factor-card";
import { disablePlatform2FA, enablePlatform2FA, regeneratePlatformRecovery, setupPlatform2FA } from "@/lib/actions/security";

export function SecurityClient(props: { email: string; enabled: boolean; recoveryLeft: number; required: boolean }) {
  const router = useRouter();
  return (
    <TwoFactorCard
      {...props}
      fileName="kode-cadangan-super-admin-tokophi.txt"
      actions={{
        setup: setupPlatform2FA,
        // Refresh so the "wajib" banner and the locked menu follow the new state at once.
        enable: async (code) => {
          const r = await enablePlatform2FA(code);
          if (r.ok) router.refresh();
          return r;
        },
        disable: async (code) => {
          const r = await disablePlatform2FA(code);
          if (r.ok) router.refresh();
          return r;
        },
        regenerate: regeneratePlatformRecovery,
      }}
    />
  );
}
