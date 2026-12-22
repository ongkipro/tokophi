"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { navGroupsFor, type NavItem, type NavChild, type NavBadgeKey } from "@/lib/nav";
import { num } from "@tokophi/lib/format";
import { cn } from "@tokophi/ui/lib/utils";
import { Badge } from "@tokophi/ui/badge";
import { useBuyerAccountsEnabled, usePluginNav, useStoreHref, useStoreSlug } from "@/components/admin/store-context";
import { useRole } from "@/components/admin/permissions";


/**
 * Exactly ONE child lights up — the MOST SPECIFIC match for the current URL. Two rules compose:
 *
 *  1. Path specificity. The child whose path is the longest prefix of `pathname` wins. Evaluating each
 *     child in isolation (the old `isChildActive`) is what lit two at once: on `/pesanan/massal` the
 *     index child `/pesanan` also passes `startsWith("/pesanan/")`, so "Pesanan Saya" AND "Pengiriman
 *     Massal" were both highlighted. A nav that says you are in two places is worse than no highlight —
 *     you stop trusting it. Same shape under Keuangan (`/keuangan` + `/keuangan/penghasilan`).
 *
 *  2. Query views. `/pesanan`, `/pesanan?tab=perlu_dikirim`, `/pesanan?tab=pengembalian` are saved views
 *     onto one route. A link's params must match the URL's, and the plain (no-param) sibling is NOT the
 *     answer when the URL carries a discriminating tab a sibling owns — else "Pesanan Saya" lights on
 *     `?tab=pengembalian`. A matching query breaks ties toward the more specific view of the same route.
 *
 * Returns the winning child's href (compare by identity), or null when none match.
 */
function activeChildHref(pathname: string, search: URLSearchParams, children: NavChild[]): string | null {
  let bestHref: string | null = null;
  let bestScore = -1;
  for (const child of children) {
    const [path, query = ""] = child.href.split("?");
    if (pathname !== path && !pathname.startsWith(path + "/")) continue;

    const want = new URLSearchParams(query);
    const wantKeys = [...want.keys()];
    let queryScore = 0;
    if (wantKeys.length === 0) {
      // the plain sibling: skip it only when a discriminating tab (a sibling's) is on this exact path
      if (search.get("tab") && pathname === path) continue;
    } else {
      let ok = true;
      for (const [k, v] of want) {
        if (search.get(k) !== v) { ok = false; break; }
      }
      if (!ok) continue;
      queryScore = wantKeys.length;
    }
    // longest path wins (×100 dominates); a matching query breaks ties on the same route
    const score = path.length * 100 + queryScore;
    if (score > bestScore) {
      bestScore = score;
      bestHref = child.href;
    }
  }
  return bestHref;
}

function isSectionActive(pathname: string, href: string) {
  // A section may carry a default tab (Pesanan → "/pesanan?tab=perlu_dikirim"). Compare the PATH only:
  // otherwise the parent never highlights and its submenu never auto-expands on "/pesanan/massal".
  const path = href.split("?")[0];
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(path + "/");
}

// strip the Shopify-style /store/{slug} prefix so active-state compares against the internal route
function stripStore(pathname: string): string {
  return pathname.replace(/^\/store\/[^/]+/, "") || "/";
}

function Item({ item, onNavigate, counts }: { item: NavItem; onNavigate?: () => void; counts?: NavCounts }) {
  const storeHref = useStoreHref();
  const pathname = stripStore(usePathname());
  const search = useSearchParams();
  // A section is active when its own path matches OR one of its children is the current page. The child
  // case matters for groups whose children DON'T share the parent's path prefix (Promo → /diskon,
  // /flash-sale, /promo; Keuangan → /keuangan/penghasilan): without it the group stays collapsed and unhighlighted
  // while you are standing on one of its own pages.
  const activeChild = item.children ? activeChildHref(pathname, search, item.children) : null;
  const active = isSectionActive(pathname, item.href) || !!activeChild;
  const [open, setOpen] = React.useState<boolean | null>(null);
  const expanded = item.children ? (open ?? active) : false;
  // A collapsed parent carries its children's counts (Promo ← Affiliate): the work is otherwise hidden
  // behind a chevron. Once open the child shows its own badge, so the parent drops the duplicate.
  const childCount = item.children?.reduce((n, c) => n + (c.badgeKey ? (counts?.[c.badgeKey] ?? 0) : 0), 0) ?? 0;
  const badgeCount = (item.badgeKey ? (counts?.[item.badgeKey] ?? 0) : 0) + (expanded ? 0 : childCount);

  const childHasFill = !!activeChild && expanded;

  const rowLink = (
    <Link
      href={storeHref(item.href)}
      onClick={onNavigate}
      aria-current={active && (!activeChild || !expanded) ? "page" : undefined}
      className={cn(
        "flex min-h-8 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-sm:min-h-11 pointer-coarse:min-h-11",
        // ONE filled row at a time: with a child open and current, the child carries the fill and the
        // parent only reads as the section you are in (weight + icon tone).
        active && !childHasFill ? "bg-foreground/8 font-medium text-foreground"
          : active ? "font-medium text-foreground hover:bg-foreground/5"
          : "text-foreground/80 hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      <item.icon className={cn("size-4 shrink-0", active ? "text-foreground" : "text-muted-foreground")} aria-hidden />
      <span className="flex-1">{item.label}</span>
      {/* Real count, server-fetched (was the literal string "7"). Hidden at zero: a badge means
          "there is work here" — a grey 0 is noise that trains the eye to skip the row. */}
      {badgeCount ? (
        <Badge variant={active ? "default" : "secondary"} className="h-5 px-1.5 text-xs tabular-nums">
          {num(badgeCount)}
        </Badge>
      ) : null}
    </Link>
  );

  if (!item.children) return rowLink;

  return (
    <div>
      <div className="flex items-center">
        {rowLink}
        <button
          type="button"
          onClick={() => setOpen(!expanded)}
          aria-label={expanded ? `Tutup ${item.label}` : `Buka ${item.label}`}
          aria-expanded={expanded}
          className="ml-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-sm:size-11 pointer-coarse:size-11"
        >
          <ChevronRight className={cn("size-4 transition-transform", expanded && "rotate-90")} />
        </button>
      </div>
      {expanded && (
        <div className="mt-0.5 flex flex-col gap-0.5">
          {item.children.map((c) => {
            const cActive = c.href === activeChild;
            return (
              <Link
                key={c.href}
                href={storeHref(c.href)}
                onClick={onNavigate}
                aria-current={cActive ? "page" : undefined}
                className={cn(
                  // pl-8 = the parent's padding + icon + gap, so a child's label starts under its parent's label
                  "flex min-h-8 items-center justify-between gap-2 rounded-lg py-1.5 pr-2 pl-8 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-sm:min-h-11 pointer-coarse:min-h-11",
                  cActive ? "bg-foreground/8 font-medium text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                )}
              >
                {c.label}
                {c.badgeKey && counts?.[c.badgeKey] ? (
                  <Badge variant={cActive ? "default" : "secondary"} className="h-5 px-1.5 text-xs tabular-nums">
                    {num(counts[c.badgeKey] ?? 0)}
                  </Badge>
                ) : null}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Live counts for nav badges, fetched on the server and handed in — NavLinks is a client component
 *  and must never reach for data itself. */
export type NavCounts = Partial<Record<NavBadgeKey, number>>;

export function NavLinks({ onNavigate, counts }: { onNavigate?: () => void; counts?: NavCounts }) {
  const groups = navGroupsFor(useStoreSlug(), {
    buyerAccounts: useBuyerAccountsEnabled(),
    plugins: usePluginNav(),
    role: useRole(),
  });
  return (
    <nav aria-label="Navigasi Seller" className="flex flex-col gap-3 px-3">
      {groups.map((group, gi) => (
        <div key={gi} className="flex flex-col gap-0.5">
          {group.label && (
            <p className="px-2 pb-1 pt-1 text-xs font-medium text-muted-foreground">{group.label}</p>
          )}
          {group.items.map((item) => (
            <Item counts={counts} key={item.href} item={item} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
    </nav>
  );
}
