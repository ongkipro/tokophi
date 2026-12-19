"use client";
import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@tokophi/ui/input";

/**
 * Shared field bits for the two front doors (`/login`, `/daftar`).
 *
 * Both forms are `noValidate` and show their own message under the field. The browser's own bubble
 * speaks the BROWSER's language ("Please fill out this field." on an en-US phone), floats over the
 * layout and vanishes on the first tap; on a phone it also lands behind the on-screen keyboard as
 * often as not. The RULES are still the browser's — `required`, `type="email"`, `minLength` — read
 * through `ValidityState`; only the sentence and where it is shown are ours.
 */
export type FieldError = { id: string; message: string };

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** The Indonesian sentence for whatever the browser says is wrong with this control. */
export function fieldMessage(el: Control): string {
  const v = el.validity;
  // A custom validity is already our own sentence (the signup code check).
  if (v.customError) return el.validationMessage;
  if (v.valueMissing) return "Kolom ini wajib diisi.";
  if (v.typeMismatch && el.type === "email") return "Format email belum benar. Contoh: nama@toko.id";
  if (v.tooShort && "minLength" in el) return `Minimal ${el.minLength} karakter.`;
  if (v.tooLong && "maxLength" in el) return `Maksimal ${el.maxLength} karakter.`;
  return "Periksa lagi isian ini.";
}

/** First invalid control inside `root`, as a `FieldError` — or `null` when everything is valid. */
export function firstInvalid(root: ParentNode | null | undefined): (FieldError & { el: Control }) | null {
  const el = root?.querySelector<Control>("input:invalid, select:invalid, textarea:invalid");
  return el ? { id: el.id, message: fieldMessage(el), el } : null;
}

/**
 * Focus the field and bring it AND the message under it into view. `block: "center"` matters on a
 * phone: plain `focus()` scrolls the input to the nearest edge, which leaves the message one line
 * below the fold of the scrolling column (or under the keyboard).
 */
export function revealField(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.focus({ preventScroll: true });
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  (el.closest("[data-field]") ?? el).scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
}

/** The message for one field; renders nothing unless the current error belongs to it. */
export function FieldErrorText({ id, error }: { id: string; error: FieldError | null }) {
  if (error?.id !== id) return null;
  return (
    <p id={`${id}-error`} role="alert" className="text-[0.8125rem] leading-snug text-destructive">
      {error.message}
    </p>
  );
}

/** `aria-invalid` + `aria-describedby` for a field, merged with a hint it may already point at. */
export function errorProps(id: string, error: FieldError | null, describedBy?: string) {
  const bad = error?.id === id;
  return {
    "aria-invalid": bad || undefined,
    "aria-describedby": [describedBy, bad ? `${id}-error` : undefined].filter(Boolean).join(" ") || undefined,
  };
}

/** Password input with a show/hide toggle. The toggle is 44px wide and as tall as the field. */
export function PasswordInput({ className = "", ...props }: Omit<React.ComponentProps<typeof Input>, "type">) {
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? "text" : "password"} className={`h-11 pr-11 ${className}`} />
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
  );
}
