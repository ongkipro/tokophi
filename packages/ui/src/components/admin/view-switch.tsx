import type { LucideIcon } from "lucide-react";
import { cn } from "../../lib/utils";

export type ViewOption = { key: string; label: string; icon?: LucideIcon; href: string };

/**
 * Switch between views of the SAME data (Tabel, Papan, Ringkasan). Each option is a link, so the
 * choice lives in the URL: it survives a reload, can be shared, and needs no client state.
 *
 * `LinkComponent` lets a Next screen pass `next/link` for client navigation; the default is a plain
 * anchor, which is what an Astro page wants.
 */
export function ViewSwitch({
  options,
  current,
  label = "Tampilan",
  LinkComponent = "a",
  className,
}: {
  options: ViewOption[];
  current: string;
  label?: string;
  LinkComponent?: React.ElementType;
  className?: string;
}) {
  return (
    <nav aria-label={label} data-slot="view-switch" className={cn("inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-0.5", className)}>
      {options.map((o) => {
        const active = o.key === current;
        return (
          <LinkComponent
            key={o.key}
            href={o.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
              active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.icon && <o.icon aria-hidden className="size-4" />}
            {o.label}
          </LinkComponent>
        );
      })}
    </nav>
  );
}
