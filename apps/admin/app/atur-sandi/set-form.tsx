"use client";
import Link from "next/link";
import { useActionState, useState, useTransition, type FormEvent } from "react";
import { CircleCheck } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { Label } from "@tokophi/ui/label";
import { setNewPassword } from "@/lib/actions/password-reset";
import { FieldErrorText, PasswordInput, errorProps, firstInvalid, revealField, type FieldError } from "@/components/admin/front-door/field";

export function SetForm({ token, min, dead }: { token: string; min: number; dead: string | null }) {
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [state, action, pending] = useActionState(setNewPassword, {});
  const [, startTransition] = useTransition();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const invalid = firstInvalid(e.currentTarget);
    if (invalid) {
      setFieldError({ id: invalid.id, message: invalid.message });
      revealField(invalid.id);
      return;
    }
    setFieldError(null);
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };
  if (state.done) {
    return (
      <div className="flex flex-col gap-4">
        <div role="status" className="flex gap-3 rounded-lg border border-success/30 bg-success/8 p-4 text-sm">
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
          <div className="flex flex-col gap-1">
            <p className="font-medium">Kata sandi sudah diganti</p>
            <p className="text-muted-foreground">Semua perangkat sudah dikeluarkan. Masuk lagi dengan kata sandi baru.</p>
          </div>
        </div>
        <Button nativeButton={false} render={<Link href="/login" />} className="h-11 w-full text-[0.9375rem]">Masuk</Button>
      </div>
    );
  }
  const linkError = state.field === "link" ? state.error : dead;
  if (linkError) {
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive">{linkError}</p>
        <Button nativeButton={false} variant="outline" render={<Link href="/lupa-sandi" />} className="h-11 w-full text-[0.9375rem]">Minta link baru</Button>
      </div>
    );
  }
  const shown = fieldError ?? (state.field === "next" && state.error ? { id: "next", message: state.error } : null);
  return (
    <form action={action} onSubmit={submit} onInput={() => setFieldError(null)} noValidate className="flex flex-col gap-4">
      <input type="hidden" name="t" value={token} />
      <div data-field className="flex flex-col gap-2">
        <Label htmlFor="next">Kata sandi baru</Label>
        <PasswordInput id="next" name="next" required minLength={min} maxLength={200} enterKeyHint="go" autoComplete="new-password" placeholder="Masukkan kata sandi baru" {...errorProps("next", shown)} />
        {shown ? <FieldErrorText id="next" error={shown} /> : <p className="text-[0.8125rem] text-muted-foreground lg:text-xs">Minimal {min} karakter.</p>}
      </div>
      <Button type="submit" disabled={pending} className="h-11 w-full text-[0.9375rem]">{pending ? "Menyimpan…" : "Simpan kata sandi"}</Button>
    </form>
  );
}
