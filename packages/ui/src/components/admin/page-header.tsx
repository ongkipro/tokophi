export function PageHeader({ title, desc, children }: { title: string; desc?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      {/* sm:min-w-48 + actions that may shrink and wrap: with shrink-0 actions the TITLE took the
          squeeze, and "Pesanan Saya" broke onto two lines at 768 beside four buttons (F7 part 2). */}
      <div className="min-w-0 flex-1 sm:min-w-48">
        <h1 className="line-clamp-2 break-words text-2xl font-bold tracking-[-0.02em]" title={title}>{title}</h1>
        {desc && <p className="mt-1 text-sm text-muted-foreground">{desc}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{children}</div>}
    </div>
  );
}
