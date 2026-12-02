import { Badge } from "@tokophi/ui/badge";
import { cn } from "@tokophi/ui/lib/utils";
import type { CheckoutStep } from "@/lib/data/checkout";

// How far the shopper got before leaving (`checkout_sessions.step`). The further right, the hotter
// the cart: someone who reached "Pembayaran" had their wallet open.
export const STEP_META: Record<CheckoutStep, { label: string; cls: string }> = {
  keranjang: { label: "Keranjang", cls: "bg-muted text-muted-foreground" },
  kontak: { label: "Kontak", cls: "bg-info/12 text-info" },
  alamat: { label: "Alamat", cls: "bg-primary/12 text-primary" },
  pengiriman: { label: "Pengiriman", cls: "bg-warning/15 text-warning" },
  pembayaran: { label: "Pembayaran", cls: "bg-destructive/12 text-destructive" },
};

export function CheckoutStepBadge({ step, className }: { step: CheckoutStep; className?: string }) {
  const s = STEP_META[step];
  return (
    <Badge variant="secondary" className={cn("border-0 font-medium", s.cls, className)}>
      {s.label}
    </Badge>
  );
}
