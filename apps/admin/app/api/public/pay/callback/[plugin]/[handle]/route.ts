import { after, NextResponse } from "next/server";
import { db } from "@tokophi/db";
import { rateLimit } from "@tokophi/lib/cache";
import { runOrderCreated, runPluginCallback } from "@/lib/plugins/registry";
import { settlePluginPaymentCallback } from "@/lib/plugin-payment-settlement";
import { clientIp } from "@/lib/public-guard";
import { releasePurchase } from "@/lib/tracking-events";

// Per-store payment plugin callback route (SOM-4 / ADR 0021 amendment + ADR 0023).
// Each store receives an opaque callback handle + per-store per-payment HMAC signature; the named
// plugin authenticates and validates the payload (read-only), and THIS core route performs atomic
// DB settlement (payments CAS + applyOrderStatusChange + releasePurchase + Kelola order hook) with
// ZERO ledger entries (seller-owned money).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PLUGIN_ID_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const HANDLE_RE = /^[a-f0-9]{16,64}$/;

export async function POST(
  req: Request,
  context: { params: Promise<{ plugin: string; handle: string }> },
) {
  try {
    if (!rateLimit(`paycb-plugin:${clientIp(req)}`, 60, 60_000).ok) {
      return NextResponse.json({ ok: false }, { status: 429 });
    }

    const { plugin, handle } = await context.params;
    if (!PLUGIN_ID_RE.test(plugin) || !HANDLE_RE.test(handle)) {
      return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
    }

    const outcome = await runPluginCallback(plugin, req, handle);
    if (outcome.kind === "refused") {
      return NextResponse.json({ ok: false, error: outcome.error }, { status: outcome.status });
    }
    if (outcome.kind === "ignored") {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const result = await settlePluginPaymentCallback(db, plugin, outcome);
    if (result.settled && result.paid) {
      try {
        await releasePurchase(outcome.storeId, result.orderId);
      } catch (err) {
        console.error("[pay/callback/plugin] releasePurchase failed for", result.orderNumber, err);
      }
      try {
        after(() => runOrderCreated(outcome.storeId, result.orderId));
      } catch (err) {
        console.error("[pay/callback/plugin] order plugin hook not scheduled for", result.orderNumber, err);
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[pay/callback/plugin] handler error", err);
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}
