"use client";
import { useActionState, useState, useTransition, type FormEvent } from "react";
import { signIn } from "@/lib/actions/auth";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { BrandWordmark } from "@tokophi/ui/brand-wordmark";
import { PasswordInput } from "@tokophi/ui/admin/password-input";
import { FieldErrorText, errorProps, firstInvalid, revealField, type FieldError } from "@tokophi/ui/admin/field-error";

/**
 * THE CONTROL PLANE'S FRONT DOOR — the same shape the Seller's `/login` moved to on 2026-08-06, and
 * for the reasons measured there (`apps/admin/components/admin/front-door/front-door-shell.tsx`):
 * a 384px card floating on a background of the same colour is not a surface, an `h1` at 24px/500 is
 * body text, and a 32px submit button is a table-row control on a screen whose only job is that
 * button. This page had all three until 2026-09-11.
 *
 * What is deliberately DIFFERENT from the Seller's door: no "daftar" footer (operators are invited,
 * never self-registered), no Google (`platform_admins` is local-only), and the right panel lists
 * facts about how this panel is GOVERNED rather than what a shop can do — every line below is a
 * property of the code an operator is about to act under, checkable in `lib/platform-auth.ts`,
 * `lib/actions/auth.ts` and `impersonation_grants`.
 */
/** The Φ glyph of the brand mark, same path as the Seller/Affiliate/Akun doors (`welcome-panel.tsx`). */
const PHI = "M2421 -335A305 262 0 1 1 3031 -335A305 262 0 1 1 2421 -335ZM2534 -335A192 230 0 1 0 2918 -335A192 230 0 1 0 2534 -335Z M2678.0 -772h96v968h-96Z M2616.0 -772h220v34h-220Z M2616.0 162h220v34h-220Z";
const MARKETING_HOME = process.env.NEXT_PUBLIC_MARKETING_URL || "https://tokophi.com";

export default function LoginPage() {
  const [state, action, pending] = useActionState(signIn, {});
  const [recovery, setRecovery] = useState(false);
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [, startTransition] = useTransition();
  // `onSubmit` + `startTransition`, NOT `<form action>`: React 19 resets uncontrolled fields after a
  // form action settles, which wiped email AND password the moment the 2FA field appeared — and the
  // second submit needs all three. Same fix as the Seller's login form.
  // 🔴 `action={action}` STAYS on the form as well. Without it, a tap before hydration submits the
  // form natively as a GET, and the email and PASSWORD land in the URL, the history and every proxy
  // log (caught in the browser 2026-12-20). With it, React renders a POST to the server action, and
  // once hydrated `submit` calls `preventDefault`, which stops React's own dispatch.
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
    <div className="grid min-h-svh lg:grid-cols-2">
      {/* Phones (<lg), 2026-12-20: the same direction A the owner picked for the Seller, Affiliate and
          Akun doors ("brand band + sheet", reference chamjo Alfagift Login). The page head (wordmark,
          eyebrow, h1, lead) becomes a dark BAND carrying the desktop panel's grid and Φ; the form sits
          on a white SHEET whose top corners are 10px (the radius ceiling of `design/admin-contract.json`).
          ONE header, ONE h1: at `lg` the same element drops the band styling and the old split returns.
          Short phones (≤700px tall) drop the lead so the form still fits one screen. `svh`, not `vh`. */}
      <main className="flex min-h-svh flex-col lg:justify-center lg:px-14 lg:py-10">
        <div className="flex w-full flex-1 flex-col lg:mx-auto lg:max-w-[26rem] lg:flex-none motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500">
          <header className="relative overflow-hidden max-lg:bg-[oklch(0.21_0.035_265)] max-lg:dark:bg-[oklch(0.27_0.06_272)] max-lg:px-6 max-lg:pt-3 max-lg:pb-11 max-lg:text-white sm:max-lg:px-10 [@media(max-height:700px)]:max-lg:pb-10">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 lg:hidden"
              style={{ backgroundImage: "linear-gradient(rgb(255 255 255 / 0.06) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.06) 1px, transparent 1px)", backgroundSize: "32px 32px" }}
            />
            <svg aria-hidden viewBox="2400 -790 660 1006" className="pointer-events-none absolute -right-8 -bottom-14 h-60 w-auto text-primary opacity-30 lg:hidden">
              <path fill="currentColor" d={PHI} />
            </svg>
            <div className="relative mx-auto max-w-[26rem] lg:max-w-none">
              {/* The only way OUT of this form leads to the marketing site: `/` is the dashboard behind
                  middleware and would bounce straight back here. `py-2` keeps the target ≥ 44px. */}
              <a href={MARKETING_HOME} aria-label="TokoΦ — ke beranda" className="relative inline-flex shrink-0 self-start rounded-md py-2 max-lg:[&_.fill-primary]:fill-[oklch(0.74_0.15_277)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
                <BrandWordmark className="text-xl" />
              </a>
              <p className="mt-3 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground max-lg:text-white/60 lg:mt-6">Super Admin · control plane</p>
              {/* The page's only h1. */}
              <h1 className="mt-2 text-[clamp(1.75rem,3.4vw,2.35rem)] font-semibold leading-[1.1] tracking-[-0.035em]">Masuk ke panel platform</h1>
              <p className="mt-2.5 text-base leading-snug text-muted-foreground max-lg:max-w-[20rem] max-lg:text-white/70 [@media(max-height:700px)]:max-lg:hidden lg:text-[0.9375rem] lg:leading-relaxed">Kelola semua toko, tagihan, pengiriman, dan tiket dari satu tempat.</p>
            </div>
          </header>

          <div className="relative flex-1 bg-background max-lg:-mt-6 max-lg:rounded-t-[10px] max-lg:px-6 max-lg:pt-6 max-lg:pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:max-lg:px-10 lg:flex-none">
            <div className="mx-auto max-w-[26rem] lg:max-w-none">
              <form action={action} onSubmit={submit} onInput={() => setFieldError(null)} noValidate className="flex flex-col gap-4 pb-1 lg:mt-7">
                <div data-field className="flex flex-col gap-2">
                  <Label htmlFor="email">Email</Label>
                  {/* ⚠️ NO `defaultValue`, and this is the CONTROL PLANE. It pre-filled the seeded
                      operator's address — an account the seed genuinely creates on deploy — so the page
                      that reaches every store on the platform named the one account worth attacking.
                      The login limiter is keyed on IP, not on account (AGENTS.md), so nothing anywhere
                      records that one specific operator is being tried. The `placeholder` shows the
                      shape without naming anyone. `no-published-credentials.test.ts` guards it. */}
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    inputMode="email"
                    enterKeyHint="next"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="nama@tokophi.id"
                    required
                    autoComplete="email"
                    className="h-11"
                    {...errorProps("email", fieldError)}
                  />
                  <FieldErrorText id="email" error={fieldError} />
                </div>
                <div data-field className="flex flex-col gap-2">
                  <Label htmlFor="password">Kata sandi</Label>
                  <PasswordInput
                    id="password"
                    name="password"
                    placeholder="Masukkan kata sandi"
                    required
                    enterKeyHint={state?.need2fa ? "next" : "go"}
                    autoComplete="current-password"
                    className="h-11"
                    {...errorProps("password", fieldError)}
                  />
                  <FieldErrorText id="password" error={fieldError} />
                </div>
                {state?.need2fa && (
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
                        setFieldError((err) => (err?.id === "code" ? null : err));
                      }}
                      className="-my-2 inline-flex min-h-11 items-center self-start text-[0.8125rem] font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline lg:text-xs"
                    >
                      {recovery ? "Pakai kode dari aplikasi" : "Ponsel tidak ada? Pakai kode cadangan"}
                    </button>
                  </div>
                )}
                {/* An error gets its own surface and `role="alert"` — bare red text on a two-field screen
                    reads as a label, and a screen reader would have to hunt for it. */}
                {state?.error && (
                  <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive">{state.error}</p>
                )}
                {/* h-11: this is the primary action of a whole page, not a table-row control. */}
                <Button type="submit" disabled={pending} className="h-11 w-full text-[0.9375rem] transition-transform motion-safe:active:scale-[0.985]">
                  {pending ? "Masuk…" : state?.need2fa ? "Verifikasi" : "Masuk"}
                </Button>
              </form>
              {/* Right under the form, centred on phones; desktop keeps its rule. */}
              <p className="mt-4 text-sm text-muted-foreground max-lg:text-center lg:mt-7 lg:border-t lg:pt-5">
                Akun operator hanya dibuat lewat undangan di Pengaturan → Tim Platform. Lupa kata sandi? Minta operator <span className="font-medium text-foreground">owner</span> mereset dari sana.
              </p>
            </div>
          </div>
        </div>
      </main>

      {/* Hidden below `lg` on purpose: on a phone the band above carries the identity and the form IS the page. */}
      <aside className="relative hidden overflow-hidden bg-[oklch(0.21_0.035_265)] px-14 py-16 text-white lg:flex lg:flex-col lg:justify-center">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)", backgroundSize: "44px 44px" }} />
        <div className="relative">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-white/40">Yang berlaku di balik pintu ini</p>
          <p className="mt-3 text-[1.6rem] font-semibold leading-tight tracking-[-0.03em]">Setiap tindakan di sini menjangkau semua toko — dan tercatat.</p>
          <ul className="mt-9 space-y-5 text-[0.9375rem] leading-relaxed text-white/70">
            {/* Every line is a property of the code, not a promise. */}
            <Rule k="Peran">Dibaca ulang dari <span className="text-white">platform_admins</span> pada setiap permintaan — bukan dari cookie.</Rule>
            <Rule k="Jejak">Setiap aksi yang mengubah data merchant ditulis ke <span className="text-white">Log Sistem</span> dengan nama operatornya.</Rule>
            <Rule k="Buka toko">Masuk sebagai merchant lewat pertukaran sekali pakai, sesi <span className="text-white">30 menit</span>, dua identitas di setiap catatan.</Rule>
            <Rule k="Kata sandi">Mengubahnya mencabut semua sesi lain seketika, di perangkat mana pun.</Rule>
          </ul>
        </div>
      </aside>
    </div>
  );
}

function Rule({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[5.5rem_1fr] gap-4">
      <span className="pt-0.5 font-mono text-xs uppercase tracking-[0.16em] text-white/40">{k}</span>
      <span>{children}</span>
    </li>
  );
}
