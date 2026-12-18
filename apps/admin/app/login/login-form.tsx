"use client";
import { useActionState, useState, useTransition, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { signIn } from "@/lib/actions/auth";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { GoogleButton } from "@/app/daftar/google-button";

export function LoginForm({ googleEnabled, notice, helpHref }: { googleEnabled: boolean; notice?: string; helpHref: string }) {
  const [show, setShow] = useState(false);
  const [state, action, pending] = useActionState(signIn, {});
  const [, startTransition] = useTransition();
  // ⚠️ `onSubmit` + `startTransition`, NOT `<form action={action}>`. React 19 RESETS every uncontrolled
  // field after a form action settles — including when it settles with `{ error }`. On this form that
  // wiped the email after a wrong password, and on a 2FA account it wiped email AND password the moment
  // the code field appeared, while the second submit needs all three. Dispatching the same action
  // from `onSubmit` keeps the values (native `required` validation still runs before `onSubmit`).
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };
  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          {/* ⚠️ NO `defaultValue`. It pre-filled the seeded owner's address, so this page published
              half a working credential — and the seed genuinely creates that row on deploy, so it was
              not a placeholder. The `placeholder` is the right affordance: it shows the SHAPE without
              naming an account. Do not add it back "for dev convenience"; that is exactly the reason
              it was there. */}
          <Input id="email" name="email" type="email" placeholder="nama@toko.id" required autoComplete="email" className="h-11" />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <Label htmlFor="password">Kata sandi</Label>
            {/* Akun Seller BELUM punya reset mandiri (FAQ Panduan) — tautan ini membawa ke jawaban yang
                jujur, bukan ke tombol yang berpura-pura. Jangan ganti teksnya jadi "Lupa kata sandi"
                sebelum alurnya ada. */}
            <a href={helpHref} className="rounded-sm py-1 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              Butuh bantuan masuk?
            </a>
          </div>
          <div className="relative">
            <Input id="password" name="password" type={show ? "text" : "password"} required autoComplete="current-password" className="h-11 pr-11" />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-pressed={show}
              aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
              className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
            >
              {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </div>
        </div>
        {state?.need2fa && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="code">Kode autentikasi (2FA)</Label>
            <Input id="code" name="code" inputMode="numeric" maxLength={6} placeholder="000000" autoFocus autoComplete="one-time-code" className="font-mono tracking-widest" />
            <p className="text-xs text-muted-foreground">Masukkan 6 digit dari aplikasi authenticator Anda.</p>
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
