"use client";
// Terang / Gelap / Sistem for the Astro apps (account, affiliate). The app's layout script reads `tphi_theme`
// before first paint and applies it again on the EVENT below; this component only records the choice.
import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "../ui/button";

type Theme = "light" | "dark" | "system";
const EVENT = "tphi-theme-change";
const CHOICES = [["light", "Terang", Sun], ["dark", "Gelap", Moon], ["system", "Sistem", Monitor]] as const;

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}
const current = () => document.documentElement.dataset.theme as Theme;
const system = () => "system" as const;

export function ThemePreference() {
  const choice = useSyncExternalStore(subscribe, current, system);
  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Tema">
      {CHOICES.map(([value, label, Icon]) => (
        <Button key={value} type="button" variant="ghost" className="min-h-11 flex-1 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm dark:aria-pressed:bg-foreground/15"
          aria-pressed={choice === value} onClick={() => {
            try {
              if (value === "system") localStorage.removeItem("tphi_theme");
              else localStorage.setItem("tphi_theme", value);
            } catch {}
            document.documentElement.dataset.theme = value;
            window.dispatchEvent(new Event(EVENT));
          }}><Icon className="size-4" aria-hidden />{label}</Button>
      ))}
    </div>
  );
}
