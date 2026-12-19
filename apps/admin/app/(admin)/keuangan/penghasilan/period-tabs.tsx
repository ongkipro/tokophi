"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@tokophi/ui/button";
import { TabStrip } from "@tokophi/ui/admin/tab-strip";

// The period switcher. In the URL, not in state: a seller who bookmarks or shares "penghasilan 90
// hari" must get 90 days back, and the server re-queries rather than the browser re-filtering — the
// same rule the Pesanan list follows. Each period is a real LINK (UI-BOARD P3), so it opens in a new
// tab, shows its target on hover and announces the current one (`aria-current`).
const PERIODS = [
  { days: 7, label: "7 hari" },
  { days: 30, label: "30 hari" },
  { days: 90, label: "90 hari" },
];

export function PeriodTabs({ days }: { days: number }) {
  const pathname = usePathname();
  return (
    <TabStrip>
      <nav aria-label="Periode" className="flex w-max gap-1.5">
        {PERIODS.map((p) => (
          <Button
            key={p.days}
            size="sm"
            variant={days === p.days ? "secondary" : "ghost"}
            nativeButton={false}
            aria-current={days === p.days ? "page" : undefined}
            render={<Link href={`${pathname}?hari=${p.days}`} scroll={false} />}
            className="tabular-nums"
          >
            {p.label}
          </Button>
        ))}
      </nav>
    </TabStrip>
  );
}
