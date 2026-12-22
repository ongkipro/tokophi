"use client";
import * as React from "react";
import { PasswordInput as SharedPasswordInput } from "@tokophi/ui/admin/password-input";

export {
  FieldErrorText,
  errorProps,
  fieldMessage,
  firstInvalid,
  revealField,
  type FieldError,
} from "@tokophi/ui/admin/field-error";

/** Front-door password input: 44px tall (`h-11`) with the shared show/hide toggle. */
export function PasswordInput({ className = "", ...props }: React.ComponentProps<typeof SharedPasswordInput>) {
  return <SharedPasswordInput {...props} className={`h-11 ${className}`} />;
}
