"use client";
import { useActionState, useState, useTransition, type FormEvent } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { requestPasswordReset } from "@/lib/actions/password-reset";
import { FieldErrorText, errorProps, firstInvalid, revealField, type FieldError } from "@/components/admin/front-door/field";

export function RequestForm({ ttlMin }: { ttlMin: number }) {
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [state, action, pending] = useActionState(requestPasswordReset, {});
  const [, startTransition] = useTransition();
  // `action` on the form keeps a pre-hydration submit a POST; `onSubmit` keeps the value on error (login-form.tsx).
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const invalid = firstInvalid(e.currentTarget);
    if (invalid) {
      setFieldError({ id: invalid.id, message: invalid.message });
      revealField(invalid.id);
      return;
    }
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };
  if (state.sentTo) {
    return (
      <div role="status" className="flex gap-3 rounded-lg border border-success/30 bg-success/8 p-4 text-sm">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-medium">Cek email Anda</p>
          <p className="text-muted-foreground">
            Jika <span className="font-medium text-foreground wrap-anywhere">{state.sentTo}</span> terdaftar, link untuk membuat kata sandi baru segera masuk. Link berlaku {ttlMin} menit. Belum ada? Cek folder Spam.
          </p>
        </div>
      </div>
    );
  }
  return (
    <form action={action} onSubmit={submit} onInput={() => setFieldError(null)} noValidate className="flex flex-col gap-4">
      <div data-field className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" inputMode="email" enterKeyHint="send" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Masukkan email, mis. nama@toko.id" required autoComplete="username" className="h-11" {...errorProps("email", fieldError)} />
        <FieldErrorText id="email" error={fieldError} />
      </div>
      {state.error && (
        <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive">{state.error}</p>
      )}
      <Button type="submit" disabled={pending} className="h-11 w-full text-[0.9375rem]">{pending ? "Mengirim…" : "Kirim link"}</Button>
    </form>
  );
}
