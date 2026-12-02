import { NextResponse, type NextRequest } from "next/server";
import { db } from "@tokophi/db";
import { cronAuthorized } from "@/lib/cron-auth";
import { settlePluginPaymentCallback } from "@/lib/plugin-payment-settlement";
import { runOrderCreated, runPluginCron, runPluginPaymentReconcile } from "@/lib/plugins/registry";
import { releasePurchase } from "@/lib/tracking-events";
import { cronIntervalSec, recordCronRun } from "../record-run";

// FIRST-PARTY PLUGIN WORKER (ADR 0021, KEL-001, SOM-4) — runs payment-status Advice reconciliation
// for active payment plugins (settling verified 00/PAID within expiry via core settlement), then
// the retry + lead leg of every active plugin (Kelola CRM).
//
// ⚠️ CROSS-TENANT BY NECESSITY, SCOPED BY HAND — owner pool, so every query in `lib/plugins/**`
// carries an explicit `store_id`; a store whose credential was refused (`broken_at`) is skipped.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  if (!cronAuthorized(req, "cron/plugins")) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const now = new Date();
    const reconcile = await runPluginPaymentReconcile(now);
    let paymentsSettled = 0;
    const settleFailures: string[] = [];
    for (const item of reconcile.outcomes) {
      try {
        const res = await settlePluginPaymentCallback(db, item.pluginId, item.outcome, {
          sourceLabel: "Advice (00/PAID)",
        });
        if (res.settled && res.paid) {
          paymentsSettled += 1;
          await releasePurchase(item.outcome.storeId, res.orderId).catch((err) =>
            console.error("[cron/plugins] releasePurchase failed", { order: res.orderNumber, err }),
          );
          await runOrderCreated(item.outcome.storeId, res.orderId).catch((err) =>
            console.error("[cron/plugins] order hook failed after advice settle", { order: res.orderNumber, err }),
          );
        }
      } catch (err) {
        settleFailures.push(`${item.pluginId}:${item.outcome.orderNumber}`);
        console.error("[cron/plugins] payment settle failed", {
          plugin: item.pluginId,
          order: item.outcome.orderNumber,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const summary = await runPluginCron(now);
    const failures = [...reconcile.failures, ...settleFailures, ...summary.failures];
    const result = {
      ...summary,
      paymentAdviceAsked: reconcile.asked,
      paymentsSettled,
      failures,
    };
    const ok = failures.length === 0;
    await recordCronRun("plugins", { ok, startedAt, intervalSec: cronIntervalSec(req), result });
    return NextResponse.json({ ok, ...result });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error("[cron/plugins] tick failed", err);
    await recordCronRun("plugins", { ok: false, startedAt, intervalSec: cronIntervalSec(req), result: { error } });
    return NextResponse.json({ ok: false, error }, { status: 500 });
  }
}
