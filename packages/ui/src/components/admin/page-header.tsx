import type { ComponentType } from "react";

/**
 * The page title row. `icon` is the screen's own glyph (the one its sidebar row uses), drawn in the
 * brand colour beside the title, never inside a tinted box (volum contract: no icon tiles). It is
 * decoration beside a word, so it is `aria-hidden`; the h1 still names the page on its own.
 */
export function PageHeader({
  title,
  desc,
  icon: Icon,
  children,
}: {
  title: string;
  desc?: React.ReactNode;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      {/* sm:min-w-48 + actions that may shrink and wrap: with shrink-0 actions the TITLE took the
          squeeze, and "Pesanan Saya" broke onto two lines at 768 beside four buttons (F7 part 2). */}
      <div className="min-w-0 flex-1 sm:min-w-48">
        <div className="flex min-w-0 items-center gap-2.5">
          {Icon && <Icon aria-hidden className="size-6 shrink-0 text-primary" />}
          <h1 className="line-clamp-2 min-w-0 break-words text-2xl font-bold tracking-[-0.02em]" title={title}>{title}</h1>
        </div>
        {desc && <p className="mt-1 text-sm text-muted-foreground">{desc}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{children}</div>}
    </div>
  );
}
