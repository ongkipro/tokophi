import { db, schema } from "@tokophi/db";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";

import { alAdvice, autolarisConfigured, classifyAdvice, type AdviceOutcome } from "@tokophi/lib/autolaris";
import { cronAuthorized } from "@/lib/cron-auth";
import { cronIntervalSec, recordCronRun } from "../record-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── SUBSCRIPTION PAYMENT RECONCILIATION — THE OBSERVE-ONLY HALF (SOM-5) ───────────────────────────
//
// Platform AutoLaris keys serve TokoΦ subscription invoices only (`invoices`, ADR 0020 / ADR 0023);
// buyer orders are never swept with the platform key. This loop reads pending subscription invoices
// carrying a provider `transaction_id`, calls `/advice` (bounded & idempotent), and records the
// observed outcomes in `cron_runs.result` without mutating any invoice state.
//
// Settlement stays in `api/public/pay/callback` (`status === "PAID"` → `invoices.status = 'dibayar'`).
const MAX_PER_TICK = 40;
const SAMPLE_MAX = 20;

type Candidate = { kind: "invoice"; id: string; trxId: string; storeId: string | null };

type AdviceSummary = {
  scanned: number;
  asked: number;
  transportErrors: number;
  outcomes: Record<AdviceOutcome, number>;
  /** exact provider answers, e.g. `"rc=02 ket=FAILED": 6` */
  answers: Record<string, number>;
  /** first SAMPLE_MAX rows with their answer, so an operator can name a transaction */
  sample: { kind: Candidate["kind"]; id: string; trxId: string; rc: string; ket: string; outcome: AdviceOutcome }[];
  errors: number;
};

async function candidates(): Promise<Candidate[]> {
  const invs = await db
    .select({ id: schema.invoices.id, trxId: schema.invoices.trxId, storeId: schema.invoices.storeId })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.status, "menunggu"), isNotNull(schema.invoices.trxId)))
    .orderBy(asc(schema.invoices.id))
    .limit(MAX_PER_TICK);
  return invs
    .map((i) => ({ kind: "invoice" as const, id: i.id, trxId: i.trxId ?? "", storeId: i.storeId }))
    .filter((c) => c.trxId)
    .slice(0, MAX_PER_TICK);
}

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  if (!cronAuthorized(req, "cron/payment-advice")) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const summary: AdviceSummary = {
    scanned: 0,
    asked: 0,
    transportErrors: 0,
    outcomes: { paid: 0, pending: 0, failed: 0, unknown: 0 },
    answers: {},
    sample: [],
    errors: 0,
  };

  if (!autolarisConfigured()) {
    await recordCronRun("payment-advice", { ok: false, startedAt, intervalSec: cronIntervalSec(req), result: { error: "Payment gateway belum dikonfigurasi." } });
    return NextResponse.json({ ok: false, error: "Payment gateway belum dikonfigurasi." }, { status: 200 });
  }

  try {
    const rows = await candidates();
    summary.scanned = rows.length;
    for (const c of rows) {
      const a = await alAdvice(c.trxId);
      if (!a.ok) {
        summary.transportErrors += 1;
        continue;
      }
      summary.asked += 1;
      const { outcome } = classifyAdvice(a.rc, a.ket);
      summary.outcomes[outcome] += 1;
      const key = `rc=${a.rc || "?"} ket=${(a.ket || "?").toUpperCase()}`;
      summary.answers[key] = (summary.answers[key] ?? 0) + 1;
      if (summary.sample.length < SAMPLE_MAX) summary.sample.push({ kind: c.kind, id: c.id, trxId: c.trxId, rc: a.rc, ket: a.ket, outcome });
      // A settlement word would be news: ADVICE_SETTLED is empty, so this branch is unreachable
      // today, and when the vendor confirms a mapping it must STILL not settle from here — the
      // callback route is the one writer. It is logged loudly precisely because it is unexpected.
      if (outcome === "paid") console.error(`[cron/payment-advice] SETTLEMENT ANSWER for ${c.kind} ${c.id} trx ${c.trxId}: ${key} — not acted on here; verify via pay/callback path`);
    }
    await recordCronRun("payment-advice", { ok: true, startedAt, intervalSec: cronIntervalSec(req), result: summary });
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    summary.errors += 1;
    console.error("[cron/payment-advice] sweep failed", error);
    await recordCronRun("payment-advice", { ok: false, startedAt, intervalSec: cronIntervalSec(req), result: summary });
    return NextResponse.json({ ok: false, ...summary }, { status: 200 });
  }
}
