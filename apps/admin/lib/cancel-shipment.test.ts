import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { codeOnly, textWithoutComments } from "../../../test/source-code";

// Task 5.1 / F-S12 / SOM-9 — Mengantar cancellation records intent BEFORE the vendor call and the
// answer AFTER (`apps/admin/lib/mengantar-shipping.ts`).
//
// `cancelMengantar` flips `shipment_bookings.status` to `cancellation_requested` under the store's
// advisory lock + `FOR UPDATE` BEFORE awaiting `mgCancel`, never rolls back to `accepted` on an
// unknown transport error, restores `accepted` only on an explicit vendor refusal, and routes
// post-call updates through the best-effort `recordMgCancelAnswer` helper.

const PATH = fileURLToPath(new URL("./mengantar-shipping.ts", import.meta.url));
const raw = readFileSync(PATH, "utf8");
const src = codeOnly(raw);

describe("cancelMengantar records intent before the vendor call and the answer after", () => {
  const fn = src.slice(src.search(/export async function cancelMengantar/), src.search(/export async function payMengantarUnpaid/));
  const call = fn.search(/await mgCancel\s*\(/);

  it("flips the booking to cancellation_requested BEFORE mgCancel is awaited under advisory + row lock", () => {
    const intent = fn.search(/status\s*:\s*"cancellation_requested"/);
    expect(intent).toBeGreaterThan(-1);
    expect(call).toBeGreaterThan(-1);
    expect(intent).toBeLessThan(call);
    const before = fn.slice(0, call);
    expect(before).toMatch(/pg_advisory_xact_lock/);
    expect(before).toMatch(/\.\s*for\s*\(\s*"update"\s*\)/);
  });

  it("refuses a second click while cancellation_requested is already in flight", () => {
    const before = fn.slice(0, call);
    expect(before).toMatch(/booking\s*\?\.\s*status\s*===\s*"cancellation_requested"/);
  });

  it("keeps cancellation_requested on a transport error (never rolls back to accepted)", () => {
    const start = call + fn.slice(call).search(/catch\s*\(\s*error\s*\)\s*\{/);
    const end = fn.search(/if\s*\(\s*!\s*result\s*\.\s*ok\s*\)/);
    expect(start).toBeGreaterThan(call);
    const branch = fn.slice(start, end);
    expect(branch).toMatch(/status\s*:\s*"cancellation_requested"/);
    expect(branch).not.toMatch(/status\s*:\s*"accepted"/);
    expect(branch).toMatch(/pending\s*:/);
  });

  it("restores accepted on an explicit vendor refusal", () => {
    const start = fn.search(/if\s*\(\s*!\s*result\s*\.\s*ok\s*\)/);
    const end = fn.search(/await recordMgCancelAnswer\s*\(\s*storeId\s*,\s*intent\s*\.\s*bookingId\s*,\s*\{\s*status\s*:\s*"cancellation_requested"\s*,\s*failureNote\s*:\s*"Pembatalan diterima/);
    const branch = fn.slice(start, end);
    expect(branch).toMatch(/status\s*:\s*"accepted"/);
  });

  it("every post-call booking write goes through best-effort recordMgCancelAnswer", () => {
    const after = fn.slice(call);
    expect(after).not.toMatch(/\.\s*update\s*\(\s*schema\s*\.\s*shipmentBookings\s*\)/);
    expect((after.match(/recordMgCancelAnswer\s*\(/g) ?? []).length).toBe(3);
    const helper = src.slice(src.search(/async function recordMgCancelAnswer/), src.search(/export async function cancelMengantar/));
    expect(helper).toMatch(/try\s*\{/);
    expect(helper).toMatch(/catch\s*\(\s*error\s*\)/);
    expect(helper).not.toMatch(/throw\b/);
    const rawHelper = textWithoutComments(raw).slice(
      textWithoutComments(raw).search(/async function recordMgCancelAnswer/),
      textWithoutComments(raw).search(/export async function cancelMengantar/),
    );
    expect(rawHelper).toMatch(/eq\s*\(\s*schema\s*\.\s*shipmentBookings\s*\.\s*status\s*,\s*"cancellation_requested"\s*\)/);
  });
});
