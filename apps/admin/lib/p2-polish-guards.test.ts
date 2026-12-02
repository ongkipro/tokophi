import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  codeOnly,
  isTestFile,
  REPO_ROOT,
  SOURCE_SCAN_TIMEOUT_MS,
  textOfFile,
  textWithoutComments,
  trackedSources,
} from "../../../test/source-code";

// REV-1130 P2 polish guards:
//   - O-17: Seller order detail gates Cek Ongkir on `canWrite && !isTerminal`, excludes COD and
//           terminal orders from Buat Tagihan (`canBill`), and confirms order cancel behind
//           ConfirmDelete (never firing `setOrderStatus(..., "batal")` on one click).
//   - O-24: Seller admin pages/editors emit real storefront URLs (`/halaman/`, `/blog/`, actual
//           store host) — never `/pages/`, `/blogs/`, or `tokoanda.com`.
//   - O-25: Obrolan Composer preserves draft text until `await onSend(b)` succeeds (`!== false`).

const ORDER_DETAIL_PATH = path.join(REPO_ROOT, "apps/admin/app/(admin)/pesanan/[id]/order-detail.tsx");
const THREAD_PATH = path.join(REPO_ROOT, "apps/admin/components/admin/obrolan/thread.tsx");

// `textWithoutComments` joins scanner tokens with single spaces, so JSX text `tokoanda.com` and
// `/pages/` scan as `tokoanda . com` and `/ pages /`; match whitespace-tolerantly.
const WRONG_PREVIEW_URL = /tokoanda\s*\.\s*com|\/\s*(?:pages|blogs)\s*\//g;

function wrongPreviewUrls(text: string): string[] {
  return [...new Set([...text.matchAll(WRONG_PREVIEW_URL)].map((m) => m[0].replace(/\s+/g, "")))];
}

function orderDetailViolations(source: string): string[] {
  const code = codeOnly(source);
  const errs: string[] = [];
  // Cek Ongkir must sit inside a `canWrite && !isTerminal` gate.
  if (!/canWrite\s*&&\s*!\s*isTerminal\s*&&\s*\(\s*<\s*Button[\s\S]{0,400}onClick\s*=\s*\{\s*checkOngkir\s*\}/.test(code)) {
    errs.push("Cek Ongkir button is not gated on canWrite && !isTerminal");
  }
  // `canBill` must exclude COD and terminal orders.
  const canBillMatch = code.match(/const\s+canBill\s*=([\s\S]{0,300});/);
  if (!canBillMatch || !/!\s*isCod/.test(canBillMatch[1]) || !/!\s*isTerminal/.test(canBillMatch[1])) {
    errs.push("canBill does not exclude isCod and isTerminal");
  }
  // Cancel order on detail must go through ConfirmDelete (`onConfirm={cancelOrder}`), never onClick={cancelOrder}.
  if (!/onConfirm\s*=\s*\{\s*cancelOrder\s*\}/.test(code)) {
    errs.push("cancelOrder is not wired to ConfirmDelete onConfirm");
  }
  if (/onClick\s*=\s*\{\s*cancelOrder\s*\}/.test(code)) {
    errs.push("cancelOrder is fired directly from onClick without ConfirmDelete");
  }
  return errs;
}

function composerClearsBeforeSend(source: string): boolean {
  const code = codeOnly(source);
  const fnMatch = code.match(/const\s+send\s*=\s*(?:async\s*)?\(\s*\)\s*=>\s*\{([\s\S]{0,450})\}\s*;/);
  if (!fnMatch) return true;
  const body = fnMatch[1];
  const clearIdx = body.indexOf("setBody");
  const sendIdx = body.indexOf("onSend");
  if (clearIdx < 0 || sendIdx < 0) return true;
  return clearIdx < sendIdx || !/await\s+onSend/.test(body);
}

describe("O-17 Seller order detail guards & confirmed cancel", () => {
  it("gates Cek Ongkir, excludes COD/terminal from Buat Tagihan, and confirms Batalkan", () => {
    const src = readFileSync(ORDER_DETAIL_PATH, "utf8");
    expect(orderDetailViolations(src)).toEqual([]);
  });

  it("mutation proof: goes red when guards or confirm are removed", () => {
    const src = readFileSync(ORDER_DETAIL_PATH, "utf8");
    const ungatedOngkir = src.replace("{canWrite && !isTerminal && (\n            <Button", "{(\n            <Button");
    expect(ungatedOngkir).not.toBe(src);
    expect(orderDetailViolations(ungatedOngkir)).toContain("Cek Ongkir button is not gated on canWrite && !isTerminal");

    const codBill = src.replace("!isCod &&", "");
    expect(codBill).not.toBe(src);
    expect(orderDetailViolations(codBill)).toContain("canBill does not exclude isCod and isTerminal");

    const directCancel = src.replace("onClick={() => setCancelOrderOpen(true)}", "onClick={cancelOrder}");
    expect(directCancel).not.toBe(src);
    expect(orderDetailViolations(directCancel)).toContain("cancelOrder is fired directly from onClick without ConfirmDelete");
  });
});

describe("O-24 Seller previews use real storefront routes and store host", () => {
  it(
    "zero non-test Seller admin files emit tokoanda.com, /pages/, or /blogs/",
    () => {
      const offenders: string[] = [];
      for (const rel of trackedSources()) {
        if (!rel.startsWith("apps/admin/app/(admin)/") || isTestFile(rel)) continue;
        // textOfFile strips comments while preserving JSX string literals (the emitted preview URLs).
        const hits = wrongPreviewUrls(textOfFile(rel));
        if (hits.length > 0) offenders.push(`${rel}: ${hits.join(", ")}`);
      }
      expect(offenders).toEqual([]);
    },
    SOURCE_SCAN_TIMEOUT_MS,
  );

  it("mutation proof: planted /pages/ or tokoanda.com fails the detector", () => {
    const orig = readFileSync(
      path.join(REPO_ROOT, "apps/admin/app/(admin)/halaman/[id]/page-editor.tsx"),
      "utf8",
    );
    const mutated = orig.replaceAll("/halaman/", "/pages/").replace("{storeHost}", "tokoanda.com");
    expect(mutated).not.toBe(orig);
    expect(wrongPreviewUrls(textWithoutComments(mutated))).toEqual(["tokoanda.com", "/pages/"]);
  });
});

describe("O-25 Obrolan Composer preserves text until send succeeds", () => {
  it("awaits onSend before clearing the composer draft", () => {
    const src = readFileSync(THREAD_PATH, "utf8");
    expect(composerClearsBeforeSend(src)).toBe(false);
  });

  it("mutation proof: clearing setBody before onSend fails the guard", () => {
    const broken = `
      export function Composer({ onSend }: { onSend: (b: string) => void }) {
        const send = () => { const b = body.trim(); if (!b) return; setBody(""); onSend(b); };
      }
    `;
    expect(composerClearsBeforeSend(broken)).toBe(true);
  });
});
