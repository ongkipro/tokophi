import { NextResponse, type NextRequest } from "next/server";
import { cronIntervalSec, recordCronRun } from "../record-run";
import { cronAuthorized } from "@/lib/cron-auth";
import { sweepMengantarTracking, type MgSweepSummary } from "@/lib/mengantar-tracking";
import { retryMengantarAccounts, type MgAccountSweep } from "@tokophi/db/mengantar-account";

// Tracking POLLER (SOM-9 / ADR 0023): Mengantar-only polling sweep.
// Sweeps booked Mengantar orders per store (round-robin, using each store's own seller key),
// fills AWBs, advances order status forward-only via `shipment-tracking-sync.ts`, and finishes
// queued Mengantar account registrations + seller-state sync (`retryMengantarAccounts`).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  if (!cronAuthorized(req, "cron/tracking")) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  try {
    let mg: MgSweepSummary & { accounts?: MgAccountSweep };
    try {
      mg = await sweepMengantarTracking();
    } catch (err) {
      console.error("[cron/tracking] mg sweep failed", err instanceof Error ? err.name : err);
      mg = { scanned: 0, advanced: 0, awbFilled: 0, problems: 0, cancelsReconciled: 0, errors: 1, accountMissing: 0 };
    }
    try {
      mg.accounts = await retryMengantarAccounts();
    } catch (err) {
      console.error("[cron/tracking] mg account retry failed", err instanceof Error ? err.name : err);
      mg.errors++;
    }

    const summary = {
      ok: mg.errors === 0,
      scanned: mg.scanned,
      advanced: mg.advanced,
      awbFilled: mg.awbFilled,
      problems: mg.problems,
      cancelsReconciled: mg.cancelsReconciled,
      errors: mg.errors,
      mg,
    };
    await recordCronRun("tracking", {
      ok: summary.ok,
      startedAt,
      intervalSec: cronIntervalSec(req),
      result: summary,
    });
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[cron/tracking] fatal error", err instanceof Error ? err.name : err);
    await recordCronRun("tracking", {
      ok: false,
      startedAt,
      intervalSec: cronIntervalSec(req),
      result: { error: err instanceof Error ? err.message : "unknown" },
    });
    return NextResponse.json({ ok: false, error: "tracking sweep failed" }, { status: 500 });
  }
}
