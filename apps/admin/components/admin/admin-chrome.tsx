"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Toaster } from "sonner";

// Full-bleed routes hide the sidebar/topbar/banner chrome entirely — Puck needs the whole
// viewport, and its own toolbar replaces the topbar.
//
// ⚠️ These are ROUTES, not PREFIXES, and the difference was a real bug. This was
// `["/tema"]` + `startsWith`, and `"/tema".startsWith("/tema")` is true — so the template LIST went
// full-bleed too and lost its sidebar AND topbar. The seller landed on a page with no navigation of
// any kind and no way back out except the browser's own back button. Reported as "back from the
// editor is broken"; it was never about going back at all — /tema was broken on plain load, and the
// prefix had swallowed its own parent.
//
// Match the builder EXACTLY: one segment after /tema (the template id), never /tema itself.
// If you add a full-bleed route, add a regex — not a prefix. A prefix always eats the index page.
const FULL_BLEED = [/^\/tema\/[^/]+$/];

export function AdminChrome({
  sidebar,
  topbar,
  banners,
  children,
}: {
  sidebar: React.ReactNode;
  topbar: React.ReactNode;
  /** The full-width strips under the topbar. It was `billingBanner` (singular, and named for the
   *  only one that existed); the impersonation strip is not a bill, and a prop whose name lies is
   *  how the next one gets tucked into it too. Full-bleed routes still drop every one of them. */
  banners: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isFullBleed = FULL_BLEED.some((re) => re.test(pathname ?? ""));

  if (isFullBleed) {
    return (
      <div className="flex h-screen w-full flex-col overflow-hidden">
        {children}
        <Toaster position="top-center" richColors closeButton />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full bg-sidebar">
      {sidebar}
      {/* Volum admin "inset" concept (owner 2026-12-18: fewer lines): the sidebar sits on the sidebar tone with
          no rule of its own, and the content is ONE white rounded panel. Its outline is the only separator. */}
      <div className="flex min-w-0 flex-1 flex-col bg-background lg:my-2 lg:mr-2 lg:overflow-clip lg:rounded-lg lg:border lg:border-border/60 lg:shadow-xs">
        {topbar}
        {banners}
        {/* ONE content width for every page (owner 2026-12-19, same rule as the Volum template's main):
            pages do not set their own page-level max-width, so the title and the content edge sit in
            the same place whichever menu is open. Guard: lib/page-width.test.ts. */}
        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto w-full max-w-7xl" data-page-container>{children}</div>
        </main>
      </div>
      <Toaster position="top-center" richColors closeButton />
    </div>
  );
}
