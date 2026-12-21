import { cn } from "../../lib/utils";

/**
 * A dashboard panel: a title, an optional one-line note, an optional action, then content.
 *
 * It is a white panel on the canvas with NO outline and no rule under its header: the title's weight
 * and the padding are the separation. `as="section"` + the heading id make each widget a landmark a
 * screen reader can jump to.
 *
 * On a narrow panel the title WRAPS and the action drops under it, never the title truncated to make
 * room (lane reports P4/P5: "Status toko" became "Status t…" at 390 px with an action beside it).
 */
export function Widget({
  title,
  icon: Icon,
  note,
  action,
  children,
  id,
  className,
  bodyClassName,
}: {
  title: string;
  /** A glyph for what the panel is about, in the brand colour beside the title (no tile behind it). */
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  note?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  id: string;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section data-slot="widget" aria-labelledby={`${id}-title`} className={cn("flex min-w-0 flex-col gap-4 rounded-lg bg-card p-4 sm:p-5", className)}>
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <h2 id={`${id}-title`} className="flex items-start gap-2 text-base text-balance leading-6 font-semibold">
            {Icon && <Icon aria-hidden className="mt-1 size-4 shrink-0 text-primary" />}
            <span className="min-w-0">{title}</span>
          </h2>
          {note != null && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
        </div>
        {action != null && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cn("min-w-0", bodyClassName)}>{children}</div>
    </section>
  );
}
