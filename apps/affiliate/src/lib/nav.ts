/** A post-sign-in destination: a path on THIS origin only — never an open redirect. Resolved the way
 *  the browser will resolve `Location` (the URL parser drops tabs/newlines, so "/\t/evil" is "//evil"),
 *  and only a same-origin result survives, re-serialised. (Same rule as apps/account/src/lib/nav.ts.) */
export function safeNext(raw: string | null | undefined): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.length >= 300) return "/";
  try {
    const u = new URL(raw, "http://self.invalid");
    return u.origin === "http://self.invalid" ? u.pathname + u.search + u.hash : "/";
  } catch {
    return "/";
  }
}

/** Redirect to sign-in, remembering where the visitor was going. */
export function signInUrl(url: URL): string {
  return `/masuk?next=${encodeURIComponent(url.pathname + url.search)}`;
}

/** The store's public storefront (the share link's base): active primary custom domain or `<slug>.<base>`. */
export function storefrontOrigin(slug: string, primaryHost?: string | null): string {
  const host = primaryHost?.trim();
  if (host) return `https://${host}`;
  const base = (process.env.STOREFRONT_BASE_DOMAIN || "tokophi.id").trim().replace(/^\.+/, "");
  return `https://${slug}.${base}`;
}

/** `batiknusantara`, `batiknusantara.tokophi.id` and a pasted `https://batiknusantara.tokophi.id/produk/…`
 *  all name the same store slug. */
export function slugFromInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split(/[/?#]/)[0]!
    .split(".")[0]!;
}

/** Extract lower-cased host (without scheme/port/path) when `raw` looks like a domain or URL, else `""`. */
export function hostFromInput(raw: string): string {
  const host = raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split(/[/?#]/)[0]
    ?.replace(/:\d+$/, "") ?? "";
  return host.includes(".") ? host : "";
}

/**
 * Build a shareable `?ref=CODE` URL on `baseOrigin` from a store path (`/produk/batik`) or pasted store URL.
 * Rebases onto `baseOrigin` so links always use the store's canonical host and never point off-site.
 */
export function buildAffiliateLink(baseOrigin: string, code: string, rawPathOrUrl: string): string {
  const base = baseOrigin.replace(/\/+$/, "");
  const fallback = `${base}/?ref=${encodeURIComponent(code)}`;
  const raw = rawPathOrUrl.trim();
  if (!raw) return fallback;
  let pathWithSearch = "/";
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      pathWithSearch = `${parsed.pathname || "/"}${parsed.search}`;
    } catch {
      return fallback;
    }
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    return fallback;
  } else {
    pathWithSearch = raw.startsWith("/") ? raw : `/${raw}`;
  }
  try {
    const out = new URL(pathWithSearch, base);
    if (out.origin !== base) return fallback;
    out.searchParams.set("ref", code);
    out.hash = "";
    return out.toString();
  } catch {
    return fallback;
  }
}
