import { useSyncExternalStore } from "react";
import { Button } from "@tokophi/ui/button";

type Theme = "light" | "dark" | "system";
const EVENT = "account-theme-change";
const CHOICES = [["light", "Terang"], ["dark", "Gelap"], ["system", "Sistem"]] as const;

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}
const current = () => document.documentElement.dataset.theme as Theme;
const system = () => "system" as const;

export default function ThemePreference() {
  const choice = useSyncExternalStore(subscribe, current, system);
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Tema">
      {CHOICES.map(([value, label]) => (
        <Button key={value} type="button" variant={choice === value ? "secondary" : "outline"} className="min-h-11"
          aria-pressed={choice === value} onClick={() => {
            try {
              if (value === "system") localStorage.removeItem("tphi_theme");
              else localStorage.setItem("tphi_theme", value);
            } catch {}
            document.documentElement.dataset.theme = value;
            window.dispatchEvent(new Event(EVENT));
          }}>{label}</Button>
      ))}
    </div>
  );
}
