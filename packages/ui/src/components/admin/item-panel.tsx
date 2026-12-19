"use client";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { cn } from "../../lib/utils";

/**
 * An item opened BESIDE its list: the essentials and the next action, without leaving the board.
 * The full page stays one link away (the caller puts it in `footer`).
 *
 * Controlled, so the caller can keep "which item is open" in the URL and the back button closes it.
 */
export function ItemPanel({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" data-slot="item-panel" className={cn("flex w-full flex-col gap-0 p-0 sm:max-w-md", className)}>
        <SheetHeader className="px-5 pt-5 pb-3">
          <SheetTitle className="pr-8 text-lg">{title}</SheetTitle>
          {description != null && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        {footer != null && <div className="flex flex-wrap items-center justify-end gap-2 bg-muted/60 px-5 py-3">{footer}</div>}
      </SheetContent>
    </Sheet>
  );
}
