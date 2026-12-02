import { useEffect, useRef, useState } from "react";
import { Button } from "@tokophi/ui/button";

export default function CopyButton({ targetId, label, name }: { targetId: string; label: string; name: string }) {
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    setReady(true);
    return () => clearTimeout(timer.current);
  }, []);
  if (!ready) return null;

  async function copy() {
    const target = document.getElementById(targetId);
    if (!target) return;
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(target.textContent ?? "");
      setStatus("Disalin.");
    } catch {
      window.getSelection()?.selectAllChildren(target);
      setStatus("Salin teks yang dipilih secara manual.");
    }
    timer.current = setTimeout(() => setStatus(""), 4000);
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="outline" className="min-h-11" aria-label={name} onClick={copy}>{label}</Button>
      <p role="status" className="empty:sr-only text-xs text-muted-foreground">{status}</p>
    </div>
  );
}
