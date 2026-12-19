/**
 * The inside door of `POST /api/public/order`, for an order a SELLER records by hand (WhatsApp,
 * a shop counter). That handler is the one place an order is priced, stock-locked and written, so
 * the Seller action calls the very same function instead of growing a second copy of it.
 *
 * How the handler knows the caller is ours: the action builds the `Request` object itself and
 * registers THAT OBJECT here before calling `POST(req)`. The check is object identity. Nothing a
 * client can put in a URL, a header or a body produces a registered object, so there is no secret
 * to leak and no flag to forge. An HTTP request always reads as public.
 *
 * The registry hangs off `globalThis` under a `Symbol.for` key on purpose: Next can instantiate a
 * module once per bundle layer, and a per-module WeakMap would then be two maps. If the mark were
 * lost the order would be treated as a public one (rate limit, and a conversion enqueued with the
 * seller's own IP), so the action reads the mark back before it calls and refuses without it.
 */
export type InternalOrderContext = {
  source: "seller";
  /** The session's store. The handler refuses when the slug in the body resolves to another one. */
  storeId: string;
};

const KEY = Symbol.for("tokophi.internal-order-requests");
type Holder = { [KEY]?: WeakMap<Request, InternalOrderContext> };

function registry(): WeakMap<Request, InternalOrderContext> {
  const g = globalThis as Holder;
  return (g[KEY] ??= new WeakMap());
}

export function markInternalOrder(req: Request, ctx: InternalOrderContext): void {
  registry().set(req, ctx);
}

export function internalOrderContext(req: Request): InternalOrderContext | null {
  return registry().get(req) ?? null;
}
