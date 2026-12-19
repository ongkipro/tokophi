"use client";

import { useCallback, useSyncExternalStore } from "react";

// A localStorage value as React state, without `setState` inside an effect: the server and the first
// client render see `null` (so hydration matches), then the stored value arrives through
// `useSyncExternalStore`. Writes notify every component on the page that reads the same key, and the
// native `storage` event keeps other tabs in step.
const EVENT = "tokophi:stored";

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
};

export function useStoredRaw(key: string): [string | null, (value: string) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const write = useCallback(
    (value: string) => {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Storage refused (private mode): nothing persists, and the UI keeps showing the old value.
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [key],
  );
  return [raw, write];
}

const noop = () => () => {};
/** False on the server and during hydration, true afterwards. */
export const useMounted = () => useSyncExternalStore(noop, () => true, () => false);
