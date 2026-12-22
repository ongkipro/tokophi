"use client";
import { useActionState, useState, useTransition, type FormEvent } from "react";
import { completeSecondFactor } from "@/lib/actions/auth";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { FieldErrorText, errorProps, firstInvalid, revealField, type FieldError } from "@/components/admin/front-door/field";

/**
 * The code step after "Masuk dengan Google" on an account with 2FA on (`/login?langkah=2fa`). One
 * field: the 6-digit TOTP, or — behind the toggle — a recovery code, which is letters too, so the
 * phone keyboard has to change with it.
 */
export function SecondFactorForm() {
  const [state, action, pending] = useActionState(completeSecondFactor, {});
  const [, startTransition] = useTransition();
  const [recovery, setRecovery] = useState(false);
  const [fieldError, setFieldError] = useState<FieldError | null>(null);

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

  return (
    <form action={action} onSubmit={submit} onInput={() => setFieldError(null)} noValidate className="flex flex-col gap-4">
      <div data-field className="flex flex-col gap-2">
        <Label htmlFor="code">{recovery ? "Kode cadangan" : "Kode autentikasi (2FA)"}</Label>
        <Input
          key={recovery ? "r" : "t"}
          id="code"
          name="code"
          required
          autoFocus
          inputMode={recovery ? "text" : "numeric"}
          autoCapitalize={recovery ? "characters" : "none"}
          autoComplete="one-time-code"
          enterKeyHint="go"
          maxLength={12}
          onChange={(e) => {
            const clean = e.currentTarget.value.replace(/\s+/g, "");
            if (clean !== e.currentTarget.value) e.currentTarget.value = clean;
          }}
          placeholder={recovery ? "XXXXX-XXXXX" : "6 angka dari aplikasi"}
          className="h-11 font-mono tracking-widest"
          {...errorProps("code", fieldError)}
        />
        <FieldErrorText id="code" error={fieldError} />
        <button
          type="button"
          onClick={() => {
            setRecovery((v) => !v);
            setFieldError(null);
          }}
          className="-my-2 inline-flex min-h-11 items-center self-start text-[0.8125rem] font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline lg:text-xs"
        >
          {recovery ? "Pakai kode dari aplikasi" : "Ponsel tidak ada? Pakai kode cadangan"}
        </button>
      </div>
      {state?.error && (
        <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="h-11 w-full text-[0.9375rem]">
        {pending ? "Memeriksa…" : "Verifikasi"}
      </Button>
    </form>
  );
}
