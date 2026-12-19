"use client";
import * as React from "react";
import { Search } from "lucide-react";
import { OPEN_SEARCH_EVENT } from "./command-palette";

const subscribe = () => () => {};

/** The search field at the top of the sidebar. It holds no search of its own: it asks the one
 *  command palette (mounted in the topbar) to open, and hands over itself so focus returns here. */
export function SidebarSearch() {
  const mac = React.useSyncExternalStore(subscribe, () => /Mac|iPhone|iPad/i.test(navigator.userAgent), () => false);
  return (
    <button
      type="button"
      onClick={(e) => window.dispatchEvent(new CustomEvent(OPEN_SEARCH_EVENT, { detail: e.currentTarget }))}
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Meta+K"
      aria-label="Cari halaman, pesanan, produk, pelanggan"
      className="flex h-9 w-full items-center gap-2 rounded-lg border bg-background px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <Search className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 text-left">Cari…</span>
      <kbd className="rounded border bg-muted/60 px-1.5 py-0.5 text-xs font-medium tabular-nums">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}
