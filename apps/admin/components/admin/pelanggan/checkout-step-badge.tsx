import { StatusCell } from "@tokophi/ui/admin/status-cell";
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import { Contact, MapPin, ShoppingCart, Truck, Wallet, type LucideIcon } from "lucide-react";
import type { CheckoutStep } from "@/lib/data/checkout";

// How far the shopper got before leaving (`checkout_sessions.step`). The further right, the hotter
// the cart: someone who reached "Pembayaran" had their wallet open — so it gets the attention tone.
export const STEP_META: Record<CheckoutStep, { label: string; tone: StatusTone; icon: LucideIcon }> = {
  keranjang: { label: "Keranjang", tone: "neutral", icon: ShoppingCart },
  kontak: { label: "Kontak", tone: "info", icon: Contact },
  alamat: { label: "Alamat", tone: "info", icon: MapPin },
  pengiriman: { label: "Pengiriman", tone: "progress", icon: Truck },
  pembayaran: { label: "Pembayaran", tone: "warn", icon: Wallet },
};

export function CheckoutStepBadge({ step, className }: { step: CheckoutStep; className?: string }) {
  const s = STEP_META[step];
  return (
    <StatusCell tone={s.tone} icon={s.icon} weight="soft" className={className}>
      {s.label}
    </StatusCell>
  );
}
