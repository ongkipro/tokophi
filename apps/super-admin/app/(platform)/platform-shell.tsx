"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, LogOut, KeyRound, Menu, Search } from "lucide-react";
import { BrandWordmark } from "@tokophi/ui/brand-wordmark";
import { ThemeToggle } from "@tokophi/ui/admin/theme-toggle";
import { initials } from "@tokophi/lib/format";
import { toast } from "sonner";
import { cn } from "@tokophi/ui/lib/utils";
import { Avatar, AvatarFallback } from "@tokophi/ui/avatar";
import { Badge } from "@tokophi/ui/badge";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@tokophi/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@tokophi/ui/sheet";
import { NAV, NAV_GROUPS, navFor, type NavItem } from "@/lib/nav";
import { signOut, changePlatformPassword } from "@/lib/actions/auth";

type Admin = { name: string; email: string; role: string };

/** The rank as the operator reads it. `platform-rank.ts` owns the ladder; this is only its label. */
const RANK_LABEL: Record<string, string> = { support: "Support", admin: "Admin", owner: "Owner" };


/**
 * ONE nav list, rendered twice: in the sidebar (≥ md) and inside the mobile drawer. Grouped by the
 * kind of work (`lib/nav.ts`); a group the operator's rank cannot open at all is not shown.
 * `onNavigate` lets the drawer close itself on a tap — an uncontrolled drawer navigates the page
 * UNDERNEATH and stays open over it (the Seller topbar paid for that lesson).
 */
function NavLinks({ items, isActive, openTickets, onNavigate }: { items: NavItem[]; isActive: (href: string) => boolean; openTickets: number; onNavigate?: () => void }) {
  const link = (item: NavItem) => {
    const active = isActive(item.href);
    const Icon = item.icon;
    // Real count of support_tickets with status = 'open'.
    const badge = item.href === "/tiket" && openTickets > 0 ? openTickets : 0;
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-8 items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-sm:min-h-11 pointer-coarse:min-h-11",
          active ? "bg-foreground/8 font-medium text-foreground" : "text-foreground/80 hover:bg-foreground/5 hover:text-foreground",
        )}
      >
        <Icon className={cn("size-4 shrink-0", active ? "text-foreground" : "text-muted-foreground")} aria-hidden />
        <span className="flex-1">{item.label}</span>
        {badge > 0 && (
          <Badge variant="warning" className="min-w-5 justify-center px-1.5 text-xs font-semibold tabular-nums">
            {badge}
          </Badge>
        )}
      </Link>
    );
  };
  const home = items.filter((i) => !i.group);
  return (
    <nav aria-label="Navigasi platform" className="flex flex-col gap-3">
      {home.length > 0 && <div className="flex flex-col gap-0.5">{home.map(link)}</div>}
      {NAV_GROUPS.map((g) => {
        const rows = items.filter((i) => i.group === g);
        if (!rows.length) return null;
        return (
          <div key={g} className="flex flex-col gap-0.5">
            <p className="px-2 pb-1 pt-1 text-xs font-medium text-muted-foreground">{g}</p>
            {rows.map(link)}
          </div>
        );
      })}
    </nav>
  );
}

export function PlatformShell({ admin, openTickets, children }: { admin: Admin; openTickets: number; children: React.ReactNode }) {
  const pathname = usePathname();

  // Only the destinations this operator's rank can open. UX, not the boundary — see `navFor`. The
  // TITLE is still resolved against the full NAV: a denied page must still be named in the header,
  // or the refusal screen appears under the previous page's title.
  const nav = navFor(admin.role);

  const isActive = (href: string) =>
    // Segment match only: a bare `startsWith(href)` also lit `/toko` for any path that merely BEGINS
    // with those letters.
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

  const current = NAV.find((n) => isActive(n.href));
  // `/keamanan` lives in the account menu, not the sidebar, so it is named here.
  const title = current?.label ?? (isActive("/keamanan") ? "Keamanan" : "Platform");
  const inits = initials(admin.name || admin.email) || "SA";

  // "Ubah kata sandi" — the operator's own credential, so it sits in the account menu next to
  // "Keluar" rather than in Pengaturan → Tim Platform (which is the roster of OTHER operators).
  const [mobileMenu, setMobileMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNext, setPwNext] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwSaving, startPwSave] = useTransition();

  function submitPassword() {
    // Confirmation is checked here and NOT in the action: it is a typo guard on this form, not a
    // rule about the credential. The action's rules (session, length, current password, and "must
    // actually differ") are the boundary and are enforced there.
    if (pwNext !== pwConfirm) {
      toast.error("Konfirmasi kata sandi tidak cocok.");
      return;
    }
    startPwSave(async () => {
      const r = await changePlatformPassword(pwCurrent, pwNext);
      if (!r.ok) {
        toast.error(r.error ?? "Gagal mengubah kata sandi.");
        return;
      }
      setPwOpen(false);
      setPwCurrent("");
      setPwNext("");
      setPwConfirm("");
      toast.success("Kata sandi diubah. Sesi lain yang memakai kata sandi lama sudah dicabut.");
    });
  }

  return (
    <div className="flex min-h-screen w-full bg-sidebar">
      {/* Sidebar */}
      {/* STICKY + viewport-tall (owner 2026-11-16: "sidebar menu biar tidak ikut ke scroll"). It was a
          plain flex child of a `min-h-screen` row, so it grew to the PAGE height (2,575 px on the
          dashboard) and scrolled away with it. Now it is pinned and only its own nav list scrolls. */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col self-start lg:flex">
        <div className="flex h-16 shrink-0 items-center px-5">
          {/* Ubin + ikon `Store` dibuang — lihat `@tokophi/ui/brand-wordmark`. Φ-nya sudah tanda
              merknya; ikon generik di sebelahnya cuma memperebutkan perhatian dengan nama produk. */}
          <div className="min-w-0">
            <BrandWordmark className="block truncate text-sm" />
            <div className="mt-1 flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <ShieldCheck className="size-3 text-primary" /> Super Admin
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 scrollbar-none">
          <NavLinks items={nav} isActive={isActive} openTickets={openTickets} />
        </div>
        {/* The gradient "Platform · control plane" card that used to sit here said nothing the
            header does not already say, twice. Decoration in the one column that is always on screen
            competes with the nav for the eye; the rank the operator holds is the fact worth a glance,
            and it lives beside their avatar now. */}
      </aside>

      {/* Main column: one white rounded panel on the sidebar tone (Volum admin "inset" concept, same as Seller). */}
      <div className="flex min-w-0 flex-1 flex-col bg-canvas lg:my-2 lg:mr-2 lg:overflow-clip lg:rounded-lg">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 bg-canvas px-4 sm:px-6">
          {/* Mobile drawer — the sidebar is `hidden lg:flex` (was md until 2026-12-19: at 768 it left tables 456px, the Seller shell switches at lg too), and until 2026-09-11 nothing replaced it
              below `md`: an operator on a phone had a header, a page, and no way to reach any other
              page. CONTROLLED so a nav tap closes it (see `NavLinks`). */}
          <Sheet open={mobileMenu} onOpenChange={setMobileMenu}>
            <SheetTrigger
              render={
                <Button variant="ghost" size="icon" className="size-11 lg:hidden" aria-label="Menu">
                  <Menu className="size-5" />
                </Button>
              }
            />
            <SheetContent side="left" className="flex w-72 flex-col p-0">
              <SheetTitle className="sr-only">Menu navigasi</SheetTitle>
              <div className="flex h-16 shrink-0 items-center px-5">
                <div className="min-w-0">
                  <BrandWordmark className="block truncate text-sm" />
                  <div className="mt-1 flex items-center gap-1 text-xs font-medium text-muted-foreground"><ShieldCheck className="size-3 text-primary" /> Super Admin</div>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 scrollbar-none">
                <NavLinks items={nav} isActive={isActive} openTickets={openTickets} onNavigate={() => setMobileMenu(false)} />
              </div>
            </SheetContent>
          </Sheet>
          <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            <span className="hidden font-medium text-foreground sm:inline">Platform</span>
            <span className="hidden text-muted-foreground/60 sm:inline">/</span>
            <span className="truncate font-semibold text-foreground">{title}</span>
          </div>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            {/* Jump to a store from any screen — the operator's most common lookup ("toko X kenapa?").
                A plain GET form: /toko reads `?q=` into its own filter, so this needs no client state,
                works without JS, and the result is a shareable URL. Hidden for ranks that cannot open
                /toko (same `navFor` list as the sidebar). */}
            {nav.some((n) => n.href === "/toko") && (
              <>
                <form action="/toko" method="get" role="search" className="relative hidden md:block">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input name="q" type="search" placeholder="Cari toko, owner, email…" aria-label="Cari toko" className="h-8 w-56 pl-8 lg:w-72" />
                </form>
                <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
                  <DialogTrigger
                    render={
                      <Button variant="ghost" size="icon" className="size-11 md:hidden" aria-label="Cari toko">
                        <Search className="size-5" aria-hidden="true" />
                      </Button>
                    }
                  />
                  <DialogContent className="top-[12%] translate-y-0 sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Cari toko</DialogTitle>
                    </DialogHeader>
                    <form action="/toko" method="get" role="search" className="flex flex-col gap-3" onSubmit={() => setSearchOpen(false)}>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <Input
                          name="q"
                          type="search"
                          autoFocus
                          placeholder="Cari toko, owner, email…"
                          aria-label="Cari toko"
                          className="min-h-11 pl-9 text-base"
                        />
                      </div>
                      <DialogFooter>
                        <DialogClose render={<Button type="button" variant="outline" className="min-h-11">Batal</Button>} />
                        <Button type="submit" className="min-h-11">Cari</Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </>
            )}
            <ThemeToggle />
            {/* The operator's RANK — information, where a decorative "Platform" badge used to be. It is
                what decides which of these screens refuse (`route-roles.ts`), so it earns a glance. */}
            <Badge variant="outline" className="hidden text-muted-foreground sm:inline-flex" title="Peran operator">
              <ShieldCheck className="size-3" /> {RANK_LABEL[admin.role] ?? admin.role}
            </Badge>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button className="rounded-full outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring max-md:inline-flex max-md:min-h-11 max-md:min-w-11 max-md:items-center max-md:justify-center" aria-label="Akun">
                    <Avatar className="size-8">
                      <AvatarFallback className="bg-primary/15 text-xs font-semibold text-primary">{inits}</AvatarFallback>
                    </Avatar>
                  </button>
                }
              />
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-2 py-1.5">
                  <div className="truncate text-sm font-medium">{admin.name || "Platform Admin"}</div>
                  <div className="truncate text-xs text-muted-foreground">{admin.email}</div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2" render={<Link href="/keamanan" />}>
                  <ShieldCheck className="size-4" /> Keamanan &amp; 2FA
                </DropdownMenuItem>
                <DropdownMenuItem className="gap-2" onClick={() => setPwOpen(true)}>
                  <KeyRound className="size-4" /> Ubah kata sandi
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" className="gap-2" onClick={() => signOut()}>
                  <LogOut className="size-4" /> Keluar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Dialog open={pwOpen} onOpenChange={setPwOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Ubah kata sandi</DialogTitle>
                </DialogHeader>
                <div className="flex flex-col gap-4 py-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="pw-current">Kata sandi saat ini</Label>
                    <Input id="pw-current" name="current" type="password" autoComplete="current-password" value={pwCurrent} onChange={(e) => setPwCurrent(e.target.value)} />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="pw-next">Kata sandi baru</Label>
                    <Input id="pw-next" name="next" type="password" autoComplete="new-password" value={pwNext} onChange={(e) => setPwNext(e.target.value)} />
                    <p className="text-xs text-muted-foreground">Minimal 8 karakter.</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="pw-confirm">Ulangi kata sandi baru</Label>
                    <Input id="pw-confirm" name="confirm" type="password" autoComplete="new-password" value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Setelah diubah, semua sesi yang dibuka dengan kata sandi lama langsung berakhir — di perangkat mana pun. Tab ini tetap masuk.
                  </p>
                </div>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline">Batal</Button>} />
                  <Button disabled={pwSaving || !pwCurrent || !pwNext} onClick={submitPassword}>
                    {pwSaving ? "Menyimpan…" : "Simpan"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </header>

        {/* ONE content width for every page, the same rule as the Seller shell and the Volum template's
            main. Pages do not set a page-level max-width of their own. Guard: lib/page-width.test.ts. */}
        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto w-full max-w-7xl" data-page-container>{children}</div>
        </main>
      </div>
    </div>
  );
}
