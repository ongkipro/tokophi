"use client";

import * as React from "react";

/**
 * Shared client-side form validation helpers (`noValidate` + Indonesian inline messages).
 * Keeps native HTML constraints (`required`, `type="email"`, `minLength`) while replacing
 * browser-locale floating bubbles with accessible inline messages under the offending field.
 */
export type FieldError = { id: string; message: string };

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** The Indonesian sentence for whatever the browser says is wrong with this control. */
export function fieldMessage(el: Control): string {
  const v = el.validity;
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

/** Focus the field and scroll its `[data-field]` wrapper into view. */
export function revealField(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.focus({ preventScroll: true });
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  (el.closest("[data-field]") ?? el).scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
}

/** The inline error message for one field; renders nothing unless the current error belongs to it. */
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
