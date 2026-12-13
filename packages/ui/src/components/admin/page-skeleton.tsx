import { Skeleton } from "../ui/skeleton";

/**
 * The route-level loading state for Seller and Super Admin (`loading.tsx`). Every admin page is a
 * `force-dynamic` server render, so without this a navigation left the old page — or nothing — on
 * screen until the server answered. Same geometry as the real pages (volum contract): a PageHeader
 * row, a 4-up KPI strip (KpiTile 16px padding), then a table card with a 40px head and 56px rows,
 * so content lands where the placeholders were instead of jumping.
 *
 * `role="status"` + a visible-to-screen-readers sentence: a pulse is invisible to a screen reader.
 */
export function PageSkeleton({ kpis = 4, rows = 6 }: { kpis?: number; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-[1400px]">
      <span className="sr-only">Memuat halaman…</span>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <Skeleton className="h-9 w-36" />
      </div>
      {kpis > 0 && (
        <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: kpis }, (_, i) => (
            <div key={i} className="space-y-3 rounded-lg border bg-card px-4 py-4">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-3 w-20" />
            </div>
          ))}
        </div>
      )}
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="flex h-10 items-center gap-6 border-b px-4">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="ml-auto h-3 w-16" />
        </div>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-14 items-center gap-4 border-b px-4 last:border-b-0">
            <Skeleton className="size-9 shrink-0" />
            <Skeleton className="h-4 w-[40%]" />
            <Skeleton className="ml-auto h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}
