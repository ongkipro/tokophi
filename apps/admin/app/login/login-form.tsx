"use client";
import { useActionState, useState, useTransition, type FormEvent } from "react";
import { signIn } from "@/lib/actions/auth";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { GoogleButton } from "@/app/daftar/google-button";
import { FieldErrorText, PasswordInput, errorProps, firstInvalid, revealField, type FieldError } from "@/components/admin/front-door/field";

export function LoginForm({ googleEnabled, notice, helpHref, resetEnabled }: { googleEnabled: boolean; notice?: string; helpHref: string; resetEnabled: boolean }) {
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [state, action, pending] = useActionState(signIn, {});
  const [, startTransition] = useTransition();
  // ⚠️ `onSubmit` + `startTransition`, NOT `<form action={action}>`. React 19 RESETS every uncontrolled
  // field after a form action settles — including when it settles with `{ error }`. On this form that
  // wiped the email after a wrong password, and on a 2FA account it wiped email AND password the moment
  // the code field appeared, while the second submit needs all three. Dispatching the same action
  // from `onSubmit` keeps the values (native `required` validation still runs before `onSubmit`).
  // 🔴 `action={action}` stays on the <form> too: without it a tap before hydration submitted NATIVELY
  // as a GET and put the email and PASSWORD in the URL (found in the browser 2026-12-20). With it the
  // pre-hydration submit is a POST to the server action; after hydration `preventDefault` below stops
  // React's own dispatch and this handler sends the same action, keeping the field values.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The form is `noValidate` so the message is ours (Indonesian, under the field) instead of the
    // browser's bubble. The gate is unchanged: an invalid field still never reaches the action.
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
    <div className="flex flex-col gap-4">
      <form action={action} onSubmit={submit} onInput={() => setFieldError(null)} noValidate className="flex flex-col gap-4">
        <div data-field className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          {/* ⚠️ NO `defaultValue`. It pre-filled the seeded owner's address, so this page published
              half a working credential — and the seed genuinely creates that row on deploy, so it was
              not a placeholder. The `placeholder` is the right affordance: it shows the SHAPE without
              naming an account. Do not add it back "for dev convenience"; that is exactly the reason
              it was there. */}
          <Input id="email" name="email" type="email" inputMode="email" enterKeyHint="next" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Masukkan email, mis. nama@toko.id" required autoComplete="email" className="h-11" {...errorProps("email", fieldError)} />
          <FieldErrorText id="email" error={fieldError} />
        </div>
        <div data-field className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="password">Kata sandi</Label>
            {/* "Lupa kata sandi?" hanya kalau alurnya benar-benar aktif (lib/password-reset.ts); kalau tidak,
                tautan ini membawa ke jawaban yang jujur di Panduan. */}
            <a href={resetEnabled ? "/lupa-sandi" : helpHref} className="-my-2.5 inline-flex min-h-11 items-center rounded-sm text-[0.8125rem] font-medium text-muted-foreground lg:text-xs underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              {resetEnabled ? "Lupa kata sandi?" : "Butuh bantuan masuk?"}
            </a>
          </div>
          <PasswordInput id="password" name="password" required placeholder="Masukkan kata sandi" enterKeyHint="go" autoComplete="current-password" {...errorProps("password", fieldError)} />
          <FieldErrorText id="password" error={fieldError} />
        </div>
        {state?.need2fa && (
          <div data-field className="flex flex-col gap-2">
            <Label htmlFor="code">{recovery ? "Kode cadangan" : "Kode autentikasi (2FA)"}</Label>
            {/* Kode cadangan berisi huruf juga, jadi keyboard ponsel ikut berganti (`key` memasang ulang input). */}
            <Input
              key={recovery ? "r" : "t"}
              id="code"
              name="code"
              required
              inputMode={recovery ? "text" : "numeric"}
              autoCapitalize={recovery ? "characters" : "none"}
              enterKeyHint="go"
              maxLength={12}
              onChange={(e) => {
                const clean = e.currentTarget.value.replace(/\s+/g, "");
                if (clean !== e.currentTarget.value) e.currentTarget.value = clean;
              }}
              placeholder={recovery ? "XXXXX-XXXXX" : "6 angka dari aplikasi"}
              autoFocus
              autoComplete="one-time-code"
              className="h-11 font-mono tracking-widest"
              {...errorProps("code", fieldError)}
            />
            <FieldErrorText id="code" error={fieldError} />
            <button
              type="button"
              onClick={() => {
                setRecovery((v) => !v);
                setFieldError((err) => (err?.id === "code" ? null : err));
              }}
              className="-my-2 inline-flex min-h-11 items-center self-start text-[0.8125rem] font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline lg:text-xs"
            >
              {recovery ? "Pakai kode dari aplikasi" : "Ponsel tidak ada? Pakai kode cadangan"}
            </button>
          </div>
        )}
        {/* Galat diberi permukaannya sendiri, bukan sebaris teks merah yang mengambang: pada layar
            yang isinya cuma dua kolom, teks merah telanjang terbaca seperti label, bukan masalah.
            `role="alert"` supaya pembaca layar mendapatkannya tanpa harus menyusuri ulang. */}
        {(state?.error || notice) && (
          <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive">
            {state?.error ?? notice}
          </p>
        )}
        {/* h-11, bukan h-8 default. Ini aksi utama SATU halaman penuh; tinggi tombol baris tabel
            membuatnya terbaca sebagai kontrol sekunder. `active:scale` memberi umpan balik tekan yang
            memang diharapkan di ponsel, dan `motion-reduce` mematikannya. */}
        <Button
          type="submit"
          disabled={pending}
          className="h-11 w-full text-[0.9375rem] transition-transform motion-safe:active:scale-[0.985]"
        >
          {pending ? "Masuk…" : state?.need2fa ? "Verifikasi" : "Masuk"}
        </Button>
      </form>
      {googleEnabled && (
        <>
          <div className="flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <span className="text-xs text-muted-foreground">atau</span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <GoogleButton mode="login" label="Masuk dengan Google" />
        </>
      )}
    </div>
  );
}
