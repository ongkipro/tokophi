/**
 * The two REFUSALS every Seller write can meet — the role lacks the capability (`ForbiddenError`) or
 * the store is read-only (`SuspendedError`) — travel to the browser as a `digest`, not a message.
 *
 * ⚠️ WHY A DIGEST (UI-REVIEW-1116 O-01). `requireCapability` THROWS. A thrown Server Action error
 * reaches the client with its message replaced in production ("…omitted in production builds…"), and
 * inside a `startTransition` it propagates to `error.tsx`: on a lapsed, suspended or not-yet-approved
 * store, every Simpan replaced the whole page with "Halaman ini gagal dimuat — datanya tidak berhasil
 * diambil", gave the wrong reason, and threw away what the merchant had typed. Next keeps a digest
 * that is already set on the error (`create-error-handler.js`: "If the error already has a digest,
 * respect the original digest"), so the sentence rides in the digest and survives production.
 *
 * Client-safe on purpose (no `server-only`): `rbac.ts` stamps it, `useActionTransition` and
 * `error.tsx` read it. The prefix cannot collide with Next's own digests (`NEXT_REDIRECT;…`,
 * `NEXT_HTTP_ERROR_FALLBACK;…`, or the numeric hash it mints for every other error).
 */
export const GATE_DIGEST_PREFIX = "TOKOPHI_GATE:";

/** The digest a refusal carries: the prefix + the merchant-facing sentence, URI-encoded. */
export function gateDigest(message: string): string {
  return GATE_DIGEST_PREFIX + encodeURIComponent(message);
}

/**
 * What a `catch` shows the merchant: the gate's own sentence when the store is read-only or the role
 * lacks the capability, otherwise the caller's fallback. Most Seller handlers catch locally and toast
 * a fixed "Gagal menyimpan …" (or `e.message`, which a production build replaces with Next's generic
 * English); measured on a lapsed store, "Gagal menyimpan produk" told the merchant nothing about WHY.
 */
export function refusalOr(error: unknown, fallback: string): string {
  return gateErrorMessage(error) ?? fallback;
}

/** The refusal's sentence when `error` is one of the two gate errors; `null` for anything else. */
export function gateErrorMessage(error: unknown): string | null {
  const digest = (error as { digest?: unknown } | null)?.digest;
  if (typeof digest !== "string" || !digest.startsWith(GATE_DIGEST_PREFIX)) return null;
  try {
    const message = decodeURIComponent(digest.slice(GATE_DIGEST_PREFIX.length)).trim();
    return message || null;
  } catch {
    return null; // a malformed digest is not a refusal we minted
  }
}
