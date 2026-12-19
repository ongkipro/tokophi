import { cn } from "../../lib/utils";

/**
 * A dashboard panel: a title, an optional one-line note, an optional action, then content.
 *
 * It is a white panel on the canvas with NO outline and no rule under its header: the title's weight
 * and the padding are the separation. `as="section"` + the heading id make each widget a landmark a
 * screen reader can jump to.
 */
export function Widget({
  title,
  note,
  action,
  children,
  id,
  className,
  bodyClassName,
}: {
  title: string;
  note?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  id: string;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section data-slot="widget" aria-labelledby={`${id}-title`} className={cn("flex min-w-0 flex-col gap-4 rounded-lg bg-card p-4 sm:p-5", className)}>
      <header className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="truncate text-base leading-6 font-semibold">{title}</h2>
          {note != null && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
        </div>
        {action != null && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cn("min-w-0", bodyClassName)}>{children}</div>
    </section>
  );
}
