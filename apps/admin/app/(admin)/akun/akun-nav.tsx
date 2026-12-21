"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserRound, ShieldCheck, Sparkles } from "lucide-react";
import { cn } from "@tokophi/ui/lib/utils";

const TABS = [
  { href: "/akun/profil", label: "Profil", icon: UserRound },
  { href: "/akun/keamanan", label: "Keamanan", icon: ShieldCheck },
  { href: "/akun/langganan", label: "Langganan", icon: Sparkles },
];

export function AkunNav() {
  const pathname = usePathname();
  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
      {TABS.map((t) => {
        // The Seller runs under /store/<slug>/…, so the path ENDS with the tab's href; an exact match
        // never held and no tab ever looked selected.
        const active = pathname.endsWith(t.href) || pathname.includes(t.href + "/");
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors max-md:min-h-11 sm:flex-none",
              active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon aria-hidden className="size-4" />
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}
