"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Plug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { cn } from "@tokophi/ui/lib/utils";
import type { ProviderKeyStatus } from "@/lib/data";
import { saveProviderCredentials, testProviderKey } from "@/lib/actions";

// Task 8.33 / SOM-9 — AutoLaris (TokoΦ platform subscription billing) key slot.
// KiriminAja key slots and env switcher were removed in SOM-9.

const WHEN = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
const fmtWhen = (iso: string | null) => (iso ? WHEN.format(new Date(iso)) : null);

function sourceLine(s: ProviderKeyStatus): string {
  if (s.source === "db") return s.testedAt ? `diuji ${fmtWhen(s.testedAt)}` : "belum pernah diuji";
  if (s.source === "env") return "dari env container (cadangan) — belum ada kunci tersimpan";
  return "belum ada kunci";
}

function AutolarisKeySlot({
  status,
  canEdit,
  encryptionAvailable,
}: {
  status: ProviderKeyStatus;
  canEdit: boolean;
  encryptionAvailable: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [saving, startSave] = useTransition();
  const [testing, startTest] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const id = "key-autolaris-production";

  const save = () =>
    startSave(async () => {
      const r = await saveProviderCredentials("autolaris", "production", value);
      setResult(r);
      if (r.ok) {
        setValue("");
        toast.success(r.message);
        router.refresh();
      } else toast.error(r.message);
    });
  const test = () =>
    startTest(async () => {
      const r = await testProviderKey("autolaris", "production");
      setResult(r);
      if (r.ok) {
        toast.success(r.message);
        router.refresh();
      } else toast.error(r.message);
    });

  return (
    <div className="rounded-lg border bg-background p-3" data-key-slot="autolaris:production">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <KeyRound className="size-4 shrink-0 text-muted-foreground" />
          <span className="font-medium">AutoLaris</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs tabular-nums">{status.masked}</code>
          <Button variant="outline" size="sm" className="gap-1.5" disabled={testing || !status.present} onClick={test}>
            <Plug className="size-3.5" /> {testing ? "Menguji…" : "Test koneksi"}
          </Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{sourceLine(status)}</p>
      {result && (
        <p className={cn("mt-1 text-xs", result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
          {result.ok ? "✓ " : "✕ "}{result.message}
        </p>
      )}
      {canEdit && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="min-w-0 flex-1 basis-56">
            <Label htmlFor={id} className="sr-only">Kunci API AutoLaris baru</Label>
            <Input
              id={id}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={encryptionAvailable ? "Tempel kunci autolaris baru…" : "INTEGRATION_TOKEN_KEY belum diset — kunci tidak bisa disimpan"}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={!encryptionAvailable || saving}
            />
          </div>
          <Button type="submit" size="sm" disabled={!encryptionAvailable || saving || value.trim().length === 0}>
            {saving ? "Menguji & menyimpan…" : "Uji & simpan"}
          </Button>
        </form>
      )}
    </div>
  );
}

export function AutolarisKey({ status, canEdit, encryptionAvailable }: { status: ProviderKeyStatus; canEdit: boolean; encryptionAvailable: boolean }) {
  return (
    <div className="mb-3 space-y-2" data-provider-keys="autolaris">
      <p className="text-xs text-muted-foreground">
        Kunci API AutoLaris (untuk tagihan langganan TokoΦ) — satu lingkungan, tersimpan terenkripsi di database dan menang atas env container.
        Uji koneksi membuat satu tagihan QRIS minimal yang dibiarkan kedaluwarsa.
      </p>
      <AutolarisKeySlot status={status} canEdit={canEdit} encryptionAvailable={encryptionAvailable} />
    </div>
  );
}
