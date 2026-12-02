import Link from "next/link";
import { NavLinks, type NavCounts } from "./nav-links";
import { Brand } from "./brand";
import { PanduanCard } from "./panduan-card";
import { Sparkles } from "lucide-react";
import { getBilling } from "@/lib/data/billing";

// Status → semantic tone (UI-REVIEW-1202). The word carries the state; the dot only repeats it.
const STATUS_UI: Record<string, { label: string; dot: string; accent: string }> = {
  trial: { label: "Uji coba", dot: "bg-warning", accent: "border-warning/30 bg-warning/5" },
  active: { label: "Aktif", dot: "bg-success", accent: "border-primary/20 bg-primary/5" },
  past_due: { label: "Menunggu bayar", dot: "bg-warning", accent: "border-warning/40 bg-warning/10" },
  suspended: { label: "Ditangguhkan", dot: "bg-destructive", accent: "border-destructive/40 bg-destructive/5" },
};

export async function Sidebar({ navCounts }: { navCounts?: NavCounts }) {
  const bill = await getBilling();
  const ui = STATUS_UI[bill?.status ?? "active"];
  // ⚠️ `comped` is checked SECOND. A VIP store an operator suspended is suspended — reading "VIP ·
  // gratis" in a violet pill on a panel that refuses every save is the same lie in miniature.
  const vip = !!bill?.comped && !bill.operatorSuspended;
  // …and a store nobody has REVIEWED yet is not a suspended store either (0090). Measured in a
  // browser: this pill rendered a red "Ditangguhkan" directly above the amber "Toko sedang ditinjau"
  // banner, on a shop thirty seconds old — two components describing one state, disagreeing, and the
  // scarier one winning. Same fact (`operatorSuspended`), so the fix has to be here too.
  const pending = !!bill?.pendingApproval;
  const label = pending ? "Menunggu review" : bill?.operatorSuspended ? "Ditangguhkan" : vip ? "VIP · gratis" : ui.label;
  const days = bill && !vip && bill.status !== "suspended" ? `${bill.daysLeft}h` : null;
  // sticky + h-dvh: the sidebar stays in the viewport while the PAGE scrolls; only the nav list
  // scrolls inside it (min-h-0 lets the flex-1 child shrink below its content and overflow).
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col self-start border-r bg-card lg:flex">
      <div className="flex h-16 shrink-0 items-center border-b px-5">
        <Brand />
      </div>
      {/* subscription badge — fixed right under the logo so it never shifts with nav clicks */}
      <div className="border-b px-3 py-2.5">
        <Link
          href="/akun/langganan"
          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors hover:bg-muted/50 ${vip ? "border-primary/30 bg-primary/5" : pending ? "border-warning/40 bg-warning/5" : ui.accent}`}
        >
          <span className="flex items-center gap-1.5 font-medium"><Sparkles className="size-3.5 text-primary" /> Langganan</span>
          <span className="flex items-center gap-1.5">
            <span className={`size-1.5 rounded-full ${vip ? "bg-primary" : pending ? "bg-warning" : ui.dot}`} />
            <span className="text-muted-foreground">{label}{days ? ` · ${days}` : ""}</span>
          </span>
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-4 scrollbar-none">
        <NavLinks counts={navCounts} />
      </div>
      <PanduanCard />
    </aside>
  );
}
