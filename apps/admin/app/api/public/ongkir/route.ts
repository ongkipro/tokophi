import { NextResponse } from "next/server";
import { db, schema } from "@tokophi/db";
import { eq } from "drizzle-orm";
import { resolveArea, kelurahanForDistrict } from "@/lib/data/areas";
import { rateLimited, readPublicBody, MAX_CART_ITEMS, SHIPPING_QUOTE_UNAVAILABLE } from "@/lib/public-guard";
import { quoteShipping, shippingConfigured, FAST_COURIERS } from "@/lib/shipping-quote";

// Public (no-auth) storefront-facing shipping endpoint. The storefront checkout calls this to
// (a) search a destination area — answered from OUR database (`kiriminaja_areas` + `kelurahan`, no
// provider call) — and (b) get live Mengantar rates, quoted with the STORE's own Mengantar account
// (SOM-9 / ADR 0023). Provider credentials stay server-side, never in the storefront bundle.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

// The storefront lives on a DIFFERENT origin (<slug>.tokophi.com → app.tokophi.com), so a response
// without CORS headers is unreadable to it. Every explicit return below carries them — but an
// UNCAUGHT throw does not: Next renders its own 500, the browser sees a missing
// Access-Control-Allow-Origin, and the console reports a CORS problem. That is how a missing
// `kelurahan` table showed up as a CORS error for hours: the message pointed at the wrong layer.
// Wrap the handler so a failure looks like a failure.
export async function POST(req: Request) {
  try {
    return await handle(req);
  } catch (err) {
    console.error("[ongkir] unhandled:", err);
    return NextResponse.json({ ok: false, error: "Gagal menghitung ongkir." }, { status: 500, headers: CORS });
  }
}

async function handle(req: Request) {
  const limited = rateLimited(req, "ongkir", 60, 60_000, CORS);
  if (limited) return limited;
  // Mengantar is the only provider (SOM-9). `shippingConfigured()` is false when MENGANTAR_ENV is not
  // named in this process — then nothing can be quoted, and the checkout says so.
  if (!(await shippingConfigured())) {
    return NextResponse.json({ ok: false, error: "Shipping belum dikonfigurasi." }, { status: 200, headers: CORS });
  }
  let body: { op?: string; q?: string; destinationId?: number; kelurahan?: string; items?: { handle?: string; variant?: string; variantId?: string; qty?: number }[]; itemValue?: number; storeSlug?: string; all?: boolean; cod?: boolean };
  // Capped read — see `lib/public-guard.ts`. `req.json()` buffers whatever arrives, and a 64 MB body
  // was accepted here before this line existed.
  const raw = await readPublicBody(req, CORS);
  if (raw.res) return raw.res;
  try {
    body = JSON.parse(raw.text);
  } catch {
    return NextResponse.json({ ok: false, error: "Body tidak valid." }, { status: 400, headers: CORS });
  }

  // area autocomplete
  if (body.op === "search") {
    const results = body.q ? await resolveArea(body.q) : [];
    return NextResponse.json({ ok: true, results }, { headers: CORS });
  }

  // kelurahan of a district → the checkout fills the kodepos from the one the shopper picks.
  // A kodepos is assigned per kelurahan, not per kecamatan (17% of kecamatan span several — the
  // urban ones), so it cannot be derived from the district alone. Districts we could not match to
  // the Kemendagri dataset (~4%) return an empty list, and the checkout keeps kodepos manual for
  // them — an unmatched district must degrade to "the shopper types it", never to a guess.
  if (body.op === "kelurahan") {
    const id = Number(body.destinationId);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ ok: true, kelurahan: [] }, { headers: CORS });
    }
    return NextResponse.json({ ok: true, kelurahan: await kelurahanForDistrict(id) }, { headers: CORS });
  }

  // NOTE: `op === "instant"` (GoSend/Grab same-day pricing) was REMOVED — the product ships via
  // regular expedition couriers only. It was the only consumer of shopper/store coordinates.

  // rates — the price itself is produced by lib/shipping-quote.ts, the SAME function
  // /api/public/order re-quotes with before it writes `orders.shipping_idr`. Two copies of this
  // logic would be two prices, and the one the order keeps is the one that decides what the merchant
  // gets paid.
  if (body.op === "rates") {
    // One quote covers the whole cart, so a longer array buys no extra rate call — but
    // `weightForCart` still walks it per line against every matched row, and the checkout has no
    // reason to send more lines than the order endpoint will accept. Same cap, same message.
    if ((body.items?.length ?? 0) > MAX_CART_ITEMS) {
      return NextResponse.json(
        { ok: false, error: `Keranjang terlalu panjang (maksimum ${MAX_CART_ITEMS} baris produk).` },
        { status: 413, headers: CORS },
      );
    }
    // Fail closed on a missing slug rather than defaulting to a hardcoded demo store (see order route).
    const slug = (body.storeSlug ?? "").trim();
    if (!slug) return NextResponse.json({ ok: false, error: "Toko tidak dikenali." }, { headers: CORS });
    const [store] = await db
      .select({ id: schema.stores.id, city: schema.stores.city })
      .from(schema.stores)
      .where(eq(schema.stores.slug, slug))
      .limit(1);
    if (!store) return NextResponse.json({ ok: false, error: "Toko tidak ditemukan." }, { headers: CORS });

    // TWO-STAGE QUOTE. `all: true` = the shopper opened "Pilih ekspedisi lain"; otherwise quote only
    // the fast couriers (`FAST_COURIERS`) out of the same Mengantar answer.
    //
    // History: under the previous provider (KiriminAja, removed in SOM-9) every-courier quotes took
    // ~5.5 s vs ~0.6 s for the fast pair, which is why this split exists. Mengantar answers all couriers
    // in one `GET /order/estimate` call (measured 2026-12-02 via this route: ~3.5 s cold, ~0.2 s from
    // the 10-min cache in `quoteMengantar`), so the split now narrows the LIST, not the wait.
    //
    // Nothing is hidden by policy: the full list is one click away. The client chooses the SCOPE,
    // never the price, the origin, or which couriers are allowed — platform ∩ store filtering happens
    // inside quoteShipping either way, so `all: true` from a hostile caller buys them nothing.
    const q = await quoteShipping({
      storeId: store.id,
      storeCity: store.city,
      destinationId: Number(body.destinationId),
      // Optional, and the storefront does not send it today: a NAME, re-matched exactly inside the
      // district (never an id from the browser). Absent = the district's representative area.
      kelurahan: typeof body.kelurahan === "string" ? body.kelurahan : null,
      items: body.items ?? [],
      itemValue: body.itemValue || 0,
      couriers: body.all === true ? undefined : [...FAST_COURIERS],
      // Optional SCOPE hint (like `all`): `cod: true` = the shopper chose COD, so Mengantar is asked
      // with a COD amount and returns its per-courier COD capability — the same quote
      // `/api/public/order` will re-make.
      cod: body.cod === true,
    });
    // ADR 0004 — the aggregator's own words never reach the shopper (see SHIPPING_QUOTE_UNAVAILABLE).
    // They go to the container log, where whoever can fix an expired key or a bad origin will see them.
    if (!q.ok) {
      if (q.fromProvider) console.error("[ongkir] courier API refused the quote:", q.error);
      return NextResponse.json(
        { ok: false, error: q.fromProvider ? SHIPPING_QUOTE_UNAVAILABLE : q.error },
        { headers: CORS },
      );
    }

    // `origin`/`originFrom` are returned so the caller can never be confused about which address the
    // price was built from — a missing pickup address is visible instead of silently priced from a
    // fuzzy city guess.
    return NextResponse.json(
      {
        ok: true,
        rates: q.rates,
        weight: q.grams,
        billableWeight: q.billableGrams,
        weightFallback: q.weightFallback,
        codEnabled: q.codEnabled,
        // SOM-8: Mengantar quotes COD directly with per-courier `cod` flags; the client never needs a
        // second COD-specific round-trip. Kept in the response for older checkout bundles.
        codRequote: false,
        origin: q.origin,
        originFrom: q.originFrom,
        originName: q.originName,
      },
      { headers: CORS },
    );
  }

  return NextResponse.json({ ok: false, error: "op tidak dikenal." }, { status: 400, headers: CORS });
}
