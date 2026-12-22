"use client";
import * as React from "react";
import { useTransition, type FormEvent, useActionState } from "react";
import { Check, Loader2, Search } from "lucide-react";
import { checkSignupCode, registerStore, type RegisterState, type SignupCodeCheck } from "@/lib/actions/register";
import { slugify } from "@tokophi/lib/store-slug";
import { IDR } from "@tokophi/lib/format";
import { normalizeSignupCode, SIGNUP_CODE_UNKNOWN_MSG } from "@tokophi/lib/signup-code";
import { STORE_NAME_EVENT } from "@/components/admin/front-door/address-plate";
import { Button } from "@tokophi/ui/button";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { GoogleButton } from "./google-button";
import { MengantarConsent } from "@/components/admin/mengantar-consent";
import { FieldErrorText, PasswordInput, errorProps, firstInvalid, revealField, type FieldError } from "@/components/admin/front-door/field";
import { stepForRegisterError } from "@/lib/daftar-error-step";

/** A code check, bound to the canonical code it answers for (a stale answer for older typing is ignored). */
export type CodeCheck = SignupCodeCheck & { code: string };

const STEPS = ["Buat akun", "Profil pemilik", "Alamat penjemputan"] as const;

/**
 * Signup, in three steps — and only the FIRST one is required.
 *
 * ── WHY MORE THAN A NAME AND A PASSWORD ─────────────────────────────────────────────────────────
 *
 * `store_settings.sender_kecamatan_id` is what prices every shipment this shop will ever quote
 * (`lib/shipping-quote.ts`). A store with none falls back to its registered CITY, fuzzy-matched, and
 * the response says so (`originFrom: "store-city"`) — a Surabaya merchant quoting Yogyakarta rates
 * until they happen to find Pengaturan → Alamat. Collecting it here is the difference between a shop
 * that prices correctly on day one and one that silently does not.
 *
 * It cannot be collected AFTER signup either: a new shop is created suspended pending review (0090),
 * so the panel is read-only until an operator approves it. A "finish your profile" checklist would
 * be a checklist nobody could fill in.
 *
 * ── WHY THE LAST TWO STEPS ARE SKIPPABLE ────────────────────────────────────────────────────────
 *
 * A long form in front of the door is the surest way to lose the sale — the rule this repo already
 * applies to checkout ("over-validation is itself a bug"). Step ① alone creates the shop. Steps ②
 * and ③ can be skipped and are then simply NULL, exactly as every signup produced before this
 * change; the seller completes them in Pengaturan → Alamat, and nothing is worse than it was.
 *
 * ⚠️ ALL FIELDS STAY MOUNTED, hidden with CSS rather than unmounted, so one submit carries the whole
 * wizard in ONE FormData and the shop is created in ONE transaction. Unmounting the earlier steps
 * would drop their values, and splitting the submit would mean a signup that can fail at step ③
 * after the account already exists — leaving someone who typed an address with nothing to show.
 * Only step ① carries `required`, and `next()` refuses to walk past an invalid one, so a hidden
 * required field can never block the submit with an error pointing at something off screen.
 */
export function DaftarForm({
  googleEnabled,
  notice,
  initialCode = "",
  initialCheck = null,
}: {
  googleEnabled: boolean;
  notice?: string;
  /** `?kode=` from the link an operator handed out (ADR 0019). */
  initialCode?: string;
  /** The server's answer for `initialCode`, so a Mengantar link shows its consent on first paint. */
  initialCheck?: CodeCheck | null;
}) {
  const [step, setStep] = React.useState(0);
  const [storeName, setStoreName] = React.useState("");
  // The message for ONE field, shown under that field (see `front-door/field.tsx`). It used to be a
  // single box above the button holding the browser's own `validationMessage`: English on an en-US
  // phone, and on a 360×740 screen 120px below the fold of the scrolling column while the focus had
  // just jumped up to the field it was about (measured 2026-12-19: box at y=862, viewport 740).
  const [fieldError, setFieldError] = React.useState<FieldError | null>(null);
  const stepRef = React.useRef<HTMLDivElement>(null);
  const stepperRef = React.useRef<HTMLDivElement>(null);
  // After the render that makes the field's step visible — a submit can name a field of another step.
  React.useEffect(() => {
    if (fieldError) revealField(fieldError.id);
  }, [fieldError]);
  const fail = (invalid: NonNullable<ReturnType<typeof firstInvalid>>) => {
    const owner = invalid.el.closest<HTMLElement>("[data-step]")?.dataset.step;
    if (owner !== undefined) setStep(Number(owner));
    setFieldError({ id: invalid.id, message: invalid.message });
  };
  // A new step starts at its own top: on a phone the column is still scrolled to wherever "Lanjut" was.
  const go = (n: number) => {
    setFieldError(null);
    setStep(n);
    requestAnimationFrame(() => stepperRef.current?.scrollIntoView({ block: "nearest" }));
  };
  const [state, action, pending] = useActionState(
    async (prev: RegisterState, formData: FormData) => {
      const res = await registerStore(prev, formData);
      if (res?.error) {
        const target = stepForRegisterError(res.error);
        if (target !== null) go(target);
      }
      return res;
    },
    {},
  );
  const [, startTransition] = useTransition();
  // ⚠️ `onSubmit` + `startTransition`, NOT `<form action={action}>`. React 19 RESETS every uncontrolled
  // field after a form action settles — including when it settles with `{ error }`. Here a refusal
  // ("Email sudah terdaftar") emptied every step while `step` stayed put, and the emptied `required`
  // fields sat in hidden steps — so the next submit was blocked with no visible message. Dispatching the same action
  // from `onSubmit` keeps the values (native `required` validation still runs before `onSubmit`).
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The form is `noValidate` so the message is ours; the gate is the same one the browser applied —
    // an invalid field anywhere in the form never reaches the action.
    const invalid = firstInvalid(e.currentTarget);
    if (invalid) return fail(invalid);
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };

  // ── SIGNUP CODE (ADR 0019) ─────────────────────────────────────────────────────────────────────
  // Optional. A code made in Super Admin decides the store's shipping provider; none = the default. The
  // check below is advisory (UX): `provisionStore` re-reads the code in its transaction and refuses an
  // unknown one. What the check DOES decide is whether the Mengantar consent sentence is on screen —
  // only for a code that maps to Mengantar — and the hidden `mengantarConsentFor` field posts the code
  // the sentence was shown for, so the server records consent only for what the person actually saw.
  const [code, setCode] = React.useState(initialCode);
  const [check, setCheck] = React.useState<CodeCheck | null>(initialCheck);
  const codeRef = React.useRef<HTMLInputElement>(null);
  const norm = normalizeSignupCode(code);
  const current = check && norm && check.code === norm ? check : null;
  const codeBad = norm === null || current?.valid === false;
  React.useEffect(() => {
    if (!norm || check?.code === norm) return;
    let live = true;
    const t = setTimeout(() => {
      checkSignupCode(norm)
        .then((r) => live && setCheck({ ...r, code: norm }))
        .catch(() => {}); // a failed check leaves the field "unchecked"; the server still decides
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [norm, check?.code]);
  // A code we KNOW is wrong blocks "Lanjut" at step ① (`next()` reads `:invalid`) with the same sentence
  // the server would give — before three steps of typing, not after.
  React.useEffect(() => {
    codeRef.current?.setCustomValidity(codeBad ? SIGNUP_CODE_UNKNOWN_MSG : "");
  }, [codeBad]);

  // Pickup address (step ③) — the same cascade the shopper's checkout uses, through the same public
  // endpoint (`/api/public/ongkir`, ops `search` + `kelurahan`). Same origin as this page, already
  // rate-limited and body-capped, and the platform's courier key never leaves the server. A second
  // lookup route would have been a second public surface to guard.
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<{ id: number; text: string }[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [searched, setSearched] = React.useState(false);
  const [kec, setKec] = React.useState<{ id: number; text: string } | null>(null);
  const [kelOptions, setKelOptions] = React.useState<{ name: string; postcode: string }[]>([]);
  const [kel, setKel] = React.useState("");
  const [postcode, setPostcode] = React.useState("");

  const slug = slugify(storeName);

  const api = async (body: Record<string, unknown>) => {
    try {
      const r = await fetch("/api/public/ongkir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return r.ok ? await r.json() : null;
    } catch {
      return null; // a failed lookup must not break the signup — steps ②/③ are optional
    }
  };

  const doSearch = async () => {
    if (!q.trim()) return;
    setSearching(true);
    const res = await api({ op: "search", q: q.trim() });
    setResults(res?.results ?? []);
    setSearched(true);
    setSearching(false);
  };

  const pickKecamatan = async (r: { id: number; text: string }) => {
    setKec(r);
    setResults([]);
    setQ("");
    setKel("");
    setPostcode("");
    // ⚠️ ~4% of districts have no kelurahan rows at all. There the select stays empty and the kodepos
    // must remain TYPEABLE — an empty required dropdown is a dead end, not a validation. The same
    // rule the checkout learned.
    const res = await api({ op: "kelurahan", destinationId: r.id });
    // The route answers under `kelurahan` (rows are `{name, postcode}`); no second guess.
    setKelOptions(res?.kelurahan ?? []);
  };

  const pickKelurahan = (name: string) => {
    setKel(name);
    const hit = kelOptions.find((k) => k.name === name);
    if (hit?.postcode) setPostcode(hit.postcode);
  };

  // Advance only when the CURRENT step's own controls are valid — `checkValidity()` scoped to the
  // step's container, so step ① cannot be walked past empty while its inputs sit hidden two steps on.
  const next = () => {
    const invalid = firstInvalid(stepRef.current);
    if (invalid) return fail(invalid);
    go(Math.min(step + 1, STEPS.length - 1));
  };

  // Enter (the keyboard's "next" key on a phone) walks the step's fields and, on the last one, is
  // "Lanjut" (or, on step ③, "Selesai"). Without this, Enter did nothing on step ① (no submit button there) and on step ② it
  // pressed the first submit button in the form — "Lewati" — creating the shop mid-typing.
  const onStepEnter = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // `defaultPrevented`: the kecamatan search box already took this Enter for itself.
    if (e.key !== "Enter" || e.defaultPrevented || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    const inputs = [...e.currentTarget.querySelectorAll<HTMLInputElement>("input:not([type=hidden])")];
    const following = inputs[inputs.indexOf(e.target) + 1];
    if (following) following.focus();
    else if (step < STEPS.length - 1) next();
    else e.target.form?.requestSubmit(); // last field of the last step: same as "Selesai & buat toko"
  };

  const google = googleEnabled && step === 0 ? (
    <GoogleButton mode="daftar" label="Daftar dengan Google" signupCode={norm || undefined} mengantarConsent />
  ) : null;
  const divider = (
    <div className="flex items-center gap-3">
      <span className="h-px flex-1 bg-border" />
      <span className="text-xs text-muted-foreground">atau</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );

  return (
    <div className="flex flex-col gap-4 lg:gap-3 max-lg:[&_[data-mengantar-consent]]:text-[0.8125rem]">
      {/* Google sits ABOVE the form on desktop and BELOW "Lanjut" on a phone (same order as /login).
          Above, it and its divider cost 92px before the first field on a 360px screen. Two placements,
          one of them `display: none`, rather than CSS `order`: tab and reading order stay the visual one. */}
      {/* On a short laptop (1366×768) the "atau" rule is dropped: with it the page scrolled 58px. */}
      {google && <div className="hidden flex-col gap-3 lg:flex">{google}<div className="[@media(min-width:1024px)_and_(max-height:820px)]:hidden">{divider}</div></div>}

      {/* Where they are and how much is left. On a phone the three labels do not fit side by side
          ("Alamat penjemputan" wrapped and pushed its bar out of line), so there the bars stand alone
          and one line names the current step. */}
      <div ref={stepperRef} className="flex flex-col gap-1.5">
        <div className="flex items-start gap-2">
          {STEPS.map((label, i) => (
            <div key={label} className="flex flex-1 flex-col gap-1">
              <span className={`h-1 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`} />
              <span className={`hidden text-xs lg:block ${i === step ? "font-medium text-foreground" : "text-muted-foreground"}`}>{label}</span>
            </div>
          ))}
        </div>
        <p className="text-[0.8125rem] text-muted-foreground lg:hidden">
          Langkah {step + 1} dari {STEPS.length} · <span className="font-medium text-foreground">{STEPS[step]}</span>
        </p>
      </div>

      {/* 🔴 `action={action}` stays too: without it a tap before hydration submitted NATIVELY as a GET, with
          the email and new PASSWORD in the URL (login form, found 2026-12-20). `submit` prevents the
          default once hydrated and dispatches the same action itself. */}
      <form action={action} onSubmit={submit} onInput={() => setFieldError(null)} noValidate className="flex flex-col gap-4 lg:gap-3">
        {/* SOM-7a: Mengantar consent sentence renders unconditionally below for every new store. */}
        <input type="hidden" name="mengantarConsent" value="1" />
        {/* ── ① account ─────────────────────────────────────────────────────────────────────── */}
        <div ref={step === 0 ? stepRef : undefined} data-step={0} onKeyDown={onStepEnter} className={step === 0 ? "flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:gap-x-4 lg:gap-y-3" : "hidden"}>
          <div data-field className="flex flex-col gap-2 lg:col-span-2">
            <Label htmlFor="storeName">Nama toko</Label>
            <Input
              id="storeName"
              name="storeName"
              required
              minLength={3}
              maxLength={60}
              placeholder="Masukkan nama toko"
              autoComplete="organization"
              autoCapitalize="words"
              enterKeyHint="next"
              className="h-11"
              {...errorProps("storeName", fieldError)}
              value={storeName}
              onChange={(e) => {
                setStoreName(e.target.value);
                // Platnya ada di KOLOM LAIN (panel kanan), cabang React yang berbeda. Satu event
                // jauh lebih murah daripada mengangkat state ke atas dan mengubah seluruh pintu
                // depan jadi client component — lihat alasannya di `address-plate.tsx`.
                window.dispatchEvent(new CustomEvent(STORE_NAME_EVENT, { detail: e.target.value }));
              }}
            />
            {/* The shop's permanent public address, derived by the SAME rule the server uses
                (`@tokophi/lib/store-slug`), so the preview cannot promise an address the server would
                spell differently — "Café Senja" → `cafe-senja`, never `caf-senja`. */}
            {/* Di ≥lg plat di panel kanan yang memegang peran ini; di bawah itu panelnya disembunyikan,
                jadi preview-nya harus tetap ada di sini. Bukan duplikasi — dua viewport, satu peran. */}
            <p className="font-mono text-[0.8125rem] text-muted-foreground lg:hidden">
              {slug || "nama-toko"}<span className="text-muted-foreground/60">.tokophi.id</span>
            </p>
            <FieldErrorText id="storeName" error={fieldError} />
          </div>
          <div data-field className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" inputMode="email" enterKeyHint="next" autoCapitalize="none" autoCorrect="off" spellCheck={false} required placeholder="Masukkan email, mis. nama@toko.id" autoComplete="email" className="h-11" {...errorProps("email", fieldError)} />
            <FieldErrorText id="email" error={fieldError} />
          </div>
          <div data-field className="flex flex-col gap-2">
            <Label htmlFor="password">Kata sandi</Label>
            <PasswordInput id="password" name="password" required minLength={8} placeholder="Buat kata sandi" enterKeyHint="next" autoComplete="new-password" {...errorProps("password", fieldError, "password-hint")} />
            {/* The rule and its violation are the same sentence, so the error REPLACES the hint. */}
            {fieldError?.id === "password" ? (
              <FieldErrorText id="password" error={fieldError} />
            ) : (
              <p id="password-hint" className="text-[0.8125rem] text-muted-foreground lg:text-xs">Minimal 8 karakter.</p>
            )}
          </div>
          <div data-field className="flex flex-col gap-2">
            <Label htmlFor="mengantarEmail">
              Email akun Mengantar <span className="font-normal text-muted-foreground">(opsional)</span>
            </Label>
            <Input
              id="mengantarEmail"
              name="mengantarEmail"
              type="email"
              inputMode="email"
              enterKeyHint="next"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Sama dengan email login"
              autoComplete="off"
              className="h-11"
              {...errorProps("mengantarEmail", fieldError)}
            />
            <FieldErrorText id="mengantarEmail" error={fieldError} />
            <p className="text-[0.8125rem] text-muted-foreground lg:text-xs">
              Isi email berbeda bila email loginmu sudah terdaftar di Mengantar.
            </p>
          </div>
          <div data-field className="flex flex-col gap-2">
            <Label htmlFor="signupCode">
              Kode <span className="font-normal text-muted-foreground">(opsional)</span>
            </Label>
            <Input
              ref={codeRef}
              id="signupCode"
              name="signupCode"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              enterKeyHint="next"
              spellCheck={false}
              maxLength={32}
              placeholder="Mis. MITRA-2026"
              className="h-11 font-mono uppercase placeholder:font-sans placeholder:normal-case"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={codeBad || undefined}
              aria-describedby="signupCode-hint"
            />
            <p id="signupCode-hint" aria-live="polite" className={`text-[0.8125rem] lg:text-xs ${codeBad ? "text-destructive" : "text-muted-foreground"}`}>
              {!norm && !codeBad
                ? "Punya kode referral atau kode dari tim TokoΦ? Masukkan di sini. Kosongkan bila tidak ada."
                : codeBad
                  ? SIGNUP_CODE_UNKNOWN_MSG
                  : current?.valid
                    ? current.discountIdr > 0
                      // ADR 0020 — say what the code gives, in the same words the faktur will print.
                      ? `Kode diterima — potongan ${IDR(current.discountIdr)} untuk tagihan langganan pertama.`
                      : "Kode diterima."
                    : current
                      ? "Kode diperiksa saat toko dibuat."
                      : "Memeriksa kode…"}
            </p>
          </div>
        </div>

        {/* ── ② owner profile ───────────────────────────────────────────────────────────────── */}
        <div ref={step === 1 ? stepRef : undefined} data-step={1} onKeyDown={onStepEnter} className={step === 1 ? "flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-4 lg:gap-y-3" : "hidden"}>
          <div data-field className="flex flex-col gap-2">
            <Label htmlFor="ownerName">
              Nama lengkap <span className="font-normal text-muted-foreground">(opsional)</span>
            </Label>
            <Input id="ownerName" name="ownerName" maxLength={60} placeholder="Masukkan nama lengkap" autoComplete="name" autoCapitalize="words" enterKeyHint="next" className="h-11" {...errorProps("ownerName", fieldError)} />
            <FieldErrorText id="ownerName" error={fieldError} />
            <p className="text-[0.8125rem] text-muted-foreground lg:text-xs">Kosongkan bila ingin memakai nama toko dulu.</p>
          </div>
          <div data-field className="flex flex-col gap-2">
            <Label htmlFor="ownerPhone">WhatsApp</Label>
            <Input id="ownerPhone" name="ownerPhone" type="tel" inputMode="tel" enterKeyHint="next" placeholder="Masukkan nomor WhatsApp" autoComplete="tel" className="h-11" />
            <p className="text-[0.8125rem] text-muted-foreground lg:text-xs">Dipakai kurir saat menjemput paket. Bisa diisi nanti.</p>
          </div>
        </div>

        {/* ── ③ pickup address ──────────────────────────────────────────────────────────────── */}
        <div ref={step === 2 ? stepRef : undefined} data-step={2} onKeyDown={onStepEnter} className={step === 2 ? "flex flex-col gap-4 lg:grid lg:grid-cols-[9.5rem_1fr] lg:items-start lg:gap-x-4 lg:gap-y-3" : "hidden"}>
          <div className="flex flex-col gap-2 lg:col-span-2">
            <Label htmlFor="kecamatan-q">Kecamatan</Label>
            {kec ? (
              <div className="flex min-h-11 items-center justify-between gap-2 rounded-lg border bg-muted/40 py-1 pl-3 pr-1 text-sm">
                <span className="flex items-center gap-2"><Check className="size-4 shrink-0 text-success" aria-hidden /> {kec.text}</span>
                <Button type="button" variant="ghost" className="h-9 shrink-0 max-lg:h-11" onClick={() => setKec(null)}>Ganti</Button>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <Input
                    id="kecamatan-q"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); doSearch(); } }}
                    placeholder="Ketik nama kecamatan, mis. Gubeng"
                    inputMode="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className="h-11"
                  />
                  <Button type="button" variant="outline" className="size-11 shrink-0" disabled={searching} onClick={doSearch} aria-label="Cari kecamatan">
                    {searching ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
                  </Button>
                </div>
                {/* ⚠️ `resolveArea` matches ONE term — a district name OR a city name, not both. A
                    two-word query like "Depok Sleman" comes back empty, so the placeholder must not
                    teach that shape and a zero-result answer has to say what to do instead. Measured:
                    "Depok Sleman" → 0 results, "Sleman" → 17, "Gubeng" → 1. */}
                {searched && results.length === 0 && !searching && (
                  <p role="status" className="text-[0.8125rem] text-muted-foreground lg:text-xs">
                    Tidak ditemukan. Coba <b>satu kata</b> saja — nama kecamatan (mis. “Gubeng”) atau nama kota (mis. “Sleman”).
                  </p>
                )}
                {results.length > 0 && (
                  <ul className="max-h-44 overflow-auto rounded-lg border text-sm">
                    {results.map((r) => (
                      <li key={r.id}>
                        <button type="button" className="min-h-11 w-full px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none" onClick={() => pickKecamatan(r)}>
                          {r.text}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          {kec && kelOptions.length > 0 && (
            <div className="flex flex-col gap-2 lg:col-span-2">
              <Label htmlFor="kelurahan">Kelurahan / desa</Label>
              <select
                id="kelurahan"
                className="h-11 w-full rounded-md border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
                value={kel}
                onChange={(e) => pickKelurahan(e.target.value)}
              >
                <option value="">Pilih kelurahan…</option>
                {kelOptions.map((k) => (
                  <option key={k.name} value={k.name}>{k.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="senderPostcode">Kode pos</Label>
            {/* Filled from the kelurahan and ALWAYS editable — the districts with no kelurahan data
                have to be typed, and a locked field would strand exactly those sellers. */}
            <Input id="senderPostcode" name="senderPostcode" inputMode="numeric" enterKeyHint="next" autoComplete="postal-code" maxLength={5} placeholder="5 angka" value={postcode} onChange={(e) => setPostcode(e.target.value)} className="h-11 font-mono" />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="senderAddress">Alamat lengkap</Label>
            <Input id="senderAddress" name="senderAddress" placeholder="Nama jalan, nomor, RT/RW" autoComplete="street-address" enterKeyHint="done" className="h-11" />
            <p className="text-[0.8125rem] text-muted-foreground lg:text-xs">Titik jemput kurir. Bisa diisi nanti di Pengaturan → Pengiriman.</p>
          </div>
        </div>

        {/* The picked row's own id and label, carried as hidden fields: a district id cannot be
            mistyped, and it cannot drift from the name shown to the seller. */}
        <input type="hidden" name="senderKecamatanId" value={kec?.id ?? ""} />
        <input type="hidden" name="senderKecamatanName" value={kec?.text ?? ""} />
        <input type="hidden" name="senderKelurahanName" value={kel} />

        {(state?.error || notice) && (
          <div role="alert" className="rounded-lg border border-destructive/25 bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive">
            <p>{state?.error ?? notice}</p>
            {step > 0 && state?.error && (
              <button type="button" onClick={() => go(0)} className="mt-1 inline-flex min-h-11 items-center font-medium underline underline-offset-4 lg:min-h-0">
                Periksa langkah 1
              </button>
            )}
          </div>
        )}

        <div className="flex gap-2">
          {step > 0 && (
            <Button type="button" variant="ghost" className="h-11" onClick={() => go(step - 1)} disabled={pending}>Kembali</Button>
          )}
          {step < STEPS.length - 1 ? (
            <>
              <Button type="button" className="h-11 flex-1 text-[0.9375rem] transition-transform motion-safe:active:scale-[0.985]" onClick={next} disabled={pending}>Lanjut</Button>
              {/* "Lewati" is a SUBMIT, not a jump to the last step: the shop is created with whatever
                  has been filled so far, which is the promise that makes the later steps optional. */}
              {step > 0 && (
                <Button type="submit" variant="outline" className="h-11" disabled={pending}>{pending ? "Membuat…" : "Lewati"}</Button>
              )}
            </>
          ) : (
            <Button type="submit" className="h-11 flex-1 text-[0.9375rem] transition-transform motion-safe:active:scale-[0.985]" disabled={pending}>{pending ? "Membuat toko…" : "Selesai & buat toko"}</Button>
          )}
        </div>

        {/* Phone placement of the Google door (see above). It is a link, not a control of this form; it
            lives inside `<form>` only so the consent sentence stays the first thing after `</form>`,
            which `mengantar-consent.test.ts` pins. */}
        {google && <div className="flex flex-col gap-4 lg:hidden">{divider}{google}</div>}
      </form>

      {/* Every path that creates the store — "Daftar dengan Google" on step ①, "Lewati" mid-way, "Selesai"
          at the end — is on this page, so the Mengantar agreement renders unconditionally on every step
          (SOM-7a / ADR 0023: every new store gets its own Partner-registered Mengantar account). */}
      <MengantarConsent action="signup" />
    </div>
  );
}
