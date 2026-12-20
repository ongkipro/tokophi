import { Fragment, type KeyboardEvent } from "react";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "../ui/pagination";
import { cn } from "../../lib/utils";
import { num } from "@tokophi/lib/format";

export const ADMIN_LIST_PAGE_SIZE = 10;

type BaseProps = {
  page: number;
  total: number;
  unit: string;
  pageSize?: number;
  className?: string;
};

export type ListPaginationProps = BaseProps &
  (
    | { onPageChange: (page: number) => void; hrefFor?: never }
    | { hrefFor: (page: number) => string; onPageChange?: never }
  );

// Shared across Seller (client state) and Super Admin (real URL links in Server Components AND
// client state in Update Log). Kept server-safe (zero hooks, no "use client") so Server Components
// can pass `hrefFor` without bundling client JS. In `onPageChange` mode, anchors carry explicit
// Enter/Space handlers and no `href="#"` so keyboard activation works without mutating URL hash
// or jumping scroll (test/pagination-keyboard.test.ts).
export function ListPagination(props: ListPaginationProps) {
  const { page, total, unit, pageSize = ADMIN_LIST_PAGE_SIZE, className } = props;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, total);
  const pages = Array.from({ length: pageCount }, (_, index) => index + 1).filter(
    (item) => item === 1 || item === pageCount || Math.abs(item - safePage) <= 1,
  );

  if (total === 0) return null;

  const linkProps = (target: number) => {
    if (props.hrefFor) {
      return { href: props.hrefFor(target) };
    }
    const go = props.onPageChange;
    return {
      onClick: () => go(target),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        go(target);
      },
    };
  };

  return (
    <div className={cn("flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between", className)}>
      <p className="text-sm text-muted-foreground">
        Menampilkan <span className="font-medium tabular-nums text-foreground">{num(start)}–{num(end)}</span> dari{" "}
        <span className="font-medium tabular-nums text-foreground">{num(total)}</span> {unit}
      </p>
      {pageCount > 1 && (
        <Pagination className="mx-0 w-auto justify-end">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                text="Sebelumnya"
                aria-disabled={safePage === 1}
                className={safePage === 1 ? "pointer-events-none opacity-50" : undefined}
                {...(safePage > 1 ? linkProps(safePage - 1) : {})}
              />
            </PaginationItem>
            {/* The ellipsis is its OWN <li>: inside the number's <li> the flex span is a block and the
                number wrapped below it ("…" over "5", seen on Laporan 2026-12-21). */}
            {pages.map((item, index) => (
              <Fragment key={item}>
                {index > 0 && pages[index - 1] !== item - 1 && (
                  <PaginationItem>
                    <PaginationEllipsis />
                  </PaginationItem>
                )}
                <PaginationItem>
                  <PaginationLink isActive={item === safePage} {...linkProps(item)}>
                    {item}
                  </PaginationLink>
                </PaginationItem>
              </Fragment>
            ))}
            <PaginationItem>
              <PaginationNext
                text="Berikutnya"
                aria-disabled={safePage === pageCount}
                className={safePage === pageCount ? "pointer-events-none opacity-50" : undefined}
                {...(safePage < pageCount ? linkProps(safePage + 1) : {})}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  );
}
