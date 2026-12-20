// Google Tag Manager container id — client-safe, shared by the Kelola form and the server action.
//
// GTM issues `GTM-` + an upper-case alphanumeric suffix (seven characters today). The suffix range is
// kept loose on purpose so a longer id GTM may issue later is not refused, while anything that could
// break out of where the storefront puts it (quotes, slashes, spaces) is. Pasting lower case is normal
// and is folded, not rejected.
const GTM_ID = /^GTM-[A-Z0-9]{4,12}$/;

/** `""` = clear; a valid id upper-cased; `null` = not a container id. */
export function normalizeGtmId(raw: string): string | null {
  const v = raw.trim().toUpperCase();
  if (!v) return "";
  return GTM_ID.test(v) ? v : null;
}
