import { useSyncExternalStore } from "react";
import { Button } from "@tokophi/ui/button";
import Icon from "./Icon";

type Theme = "light" | "dark" | "system";
const EVENT = "account-theme-change";
const CHOICES = [["light", "Terang", "sun"], ["dark", "Gelap", "moon"], ["system", "Sistem", "monitor"]] as const;

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}
const current = () => document.documentElement.dataset.theme as Theme;
const system = () => "system" as const;

export default function ThemePreference() {
  const choice = useSyncExternalStore(subscribe, current, system);
  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Tema">
      {CHOICES.map(([value, label, icon]) => (
        <Button key={value} type="button" variant="ghost" className="min-h-11 flex-1 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
          aria-pressed={choice === value} onClick={() => {
            try {
              if (value === "system") localStorage.removeItem("tphi_theme");
              else localStorage.setItem("tphi_theme", value);
            } catch {}
            document.documentElement.dataset.theme = value;
            window.dispatchEvent(new Event(EVENT));
          }}><Icon name={icon} />{label}</Button>
      ))}
    </div>
  );
}
