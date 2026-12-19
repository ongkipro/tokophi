import { StatusCell } from "@tokophi/ui/admin/status-cell";
import { UserCheck, UserRound } from "lucide-react";

// Punya akun, atau tidak (`customers.registered_at`).
//
// "Tamu" is NOT an error state and must never look like one: buying here never requires an account,
// deliberately — a registration wall in front of an Indonesian checkout loses the sale. So Tamu gets
// the neutral tone (the normal case) and Terdaftar the info tone (the extra). Glyph + word, never
// colour alone.
export function AccountBadge({ registered, className }: { registered: boolean; className?: string }) {
  return registered ? (
    <StatusCell tone="info" icon={UserCheck} weight="soft" className={className}>
      Terdaftar
    </StatusCell>
  ) : (
    <StatusCell tone="neutral" icon={UserRound} weight="soft" className={className}>
      Tamu
    </StatusCell>
  );
}
