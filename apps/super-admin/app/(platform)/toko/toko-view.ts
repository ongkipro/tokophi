// The Toko list's views of the SAME rows. Kept out of the client file so the server page can parse
// `?tampilan=` itself (a function exported from a "use client" module is not callable on the server).
export const TOKO_VIEWS = ["tabel", "tahap", "status"] as const;
export type TokoView = (typeof TOKO_VIEWS)[number];

/** Anything that is not a known view is the table: today's screen stays the default. */
export function parseTokoView(raw: string | undefined): TokoView {
  return (TOKO_VIEWS as readonly string[]).includes(raw ?? "") ? (raw as TokoView) : "tabel";
}
