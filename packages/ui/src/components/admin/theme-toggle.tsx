"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

// 40px touch target on a 32px control: extend the HIT AREA, not the box (F-F11 / NF-7).
const HIT = "relative after:absolute after:-inset-1";

/**
 * The `<html class="dark">` flag IS the state — the inline script in each root layout sets it
 * before paint. Subscribing via `useSyncExternalStore` avoids cascading setState-in-effect renders,
 * and the SSR snapshot is `false` so hydration stays quiet.
 */
export function useIsDark(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mo = new MutationObserver(onChange);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      return () => mo.disconnect();
    },
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
}

export function useThemeToggle(): { dark: boolean; toggle: () => void } {
  const dark = useIsDark();
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {}
  };
  return { dark, toggle };
}

export function ThemeToggle({ className }: { className?: string }) {
  const { dark, toggle } = useThemeToggle();
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggle}
      aria-label="Ganti tema"
      className={cn(HIT, className)}
    >
      {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </Button>
  );
}
