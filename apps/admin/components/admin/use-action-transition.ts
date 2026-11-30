"use client";
import * as React from "react";
import { toast } from "sonner";
import { gateErrorMessage } from "@/lib/gate-error";

type Action = () => void | Promise<void>;

/**
 * `React.useTransition()`, except that a GATE REFUSAL becomes a toast instead of a crashed page.
 *
 * Every mutating Server Action opens with `requireCapability`, which THROWS when the role lacks the
 * capability or the store is read-only (a lapsed subscription, an operator suspension, a new store
 * awaiting review). Thrown inside a transition, that error went to `error.tsx`: the page was replaced
 * by "Halaman ini gagal dimuat", the reason was wrong, and the form the merchant had filled in was
 * gone (UI-REVIEW-1116 O-01, ~57 handlers). Here the refusal's own sentence — carried in the error's
 * digest, see `lib/gate-error.ts` — is shown as `toast.error`, and the page and its inputs stay.
 *
 * ⚠️ ONLY the two gate errors are absorbed. Anything else is RETHROWN unchanged: a database outage
 * is still a failed page, not friendly advice beside the Simpan button, and Next's own control-flow
 * errors (`redirect()`, `notFound()`) must keep propagating.
 *
 * Same tuple as `useTransition`, so a call site changes in its hook line only.
 * `admin-transitions.test.ts` fails on any bare `useTransition` left in `apps/admin`.
 */
export function useActionTransition(): [boolean, (action: Action) => void] {
  const [pending, startTransition] = React.useTransition();
  const start = React.useCallback(
    (action: Action) =>
      startTransition(async () => {
        try {
          await action();
        } catch (error) {
          const refusal = gateErrorMessage(error);
          if (refusal === null) throw error;
          toast.error(refusal);
        }
      }),
    [startTransition],
  );
  return [pending, start];
}
