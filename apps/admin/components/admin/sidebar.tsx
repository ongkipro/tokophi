import { NavLinks, type NavCounts } from "./nav-links";
import { Brand } from "./brand";
import { PanduanCard } from "./panduan-card";
import { SidebarSearch } from "./sidebar-search";

// The subscription chip moved to the header on 2026-12-19 (owner); see lib/subscription-badge.ts.
export function Sidebar({ navCounts }: { navCounts?: NavCounts }) {
  // sticky + h-dvh: the sidebar stays in the viewport while the PAGE scrolls; only the nav list
  // scrolls inside it (min-h-0 lets the flex-1 child shrink below its content and overflow).
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col self-start lg:flex">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Brand />
      </div>
      <div className="px-3 pb-2">
        <SidebarSearch />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2 scrollbar-none">
        <NavLinks counts={navCounts} />
      </div>
      <PanduanCard />
    </aside>
  );
}
