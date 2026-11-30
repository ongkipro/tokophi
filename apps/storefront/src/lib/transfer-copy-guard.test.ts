import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { textWithoutComments } from "../../../../test/source-code";

// SOM-1c / SOM-2: manual bank transfer on /checkout/sukses must show bank transfer details and ask
// the buyer to send proof via WhatsApp — never promise automatic verification for a manual transfer —
// and the landing page must not claim "Anda tidak perlu mencocokkan bukti transfer".
// Uses `textWithoutComments` because the claim is about emitted prose/template strings.
const SUKSES = join(__dirname, "../pages/checkout/sukses.astro");
const LANDING_PAY = join(__dirname, "../../../landing/src/pages/pembayaran-pengiriman.astro");

function suksesHasTransferCopy(src: string): boolean {
  const text = textWithoutComments(src);
  return (
    /transferDestination/.test(text) &&
    /Kirim bukti ke penjual lewat WhatsApp/.test(text) &&
    /state\s*===\s*"pending"\s*&&\s*isTransfer/.test(text)
  );
}

function landingAvoidsFalseAutoPromise(src: string): boolean {
  return !/Anda tidak perlu mencocokkan bukti transfer/i.test(textWithoutComments(src));
}

describe("manual transfer copy invariants (SOM-1c, SOM-2)", () => {
  const suksesSrc = readFileSync(SUKSES, "utf8");
  const landingSrc = readFileSync(LANDING_PAY, "utf8");

  it("checkout/sukses renders transfer destination and WhatsApp proof step for transfer orders", () => {
    expect(suksesHasTransferCopy(suksesSrc)).toBe(true);
  });

  it("landing pembayaran-pengiriman no longer promises no transfer-proof matching", () => {
    expect(landingAvoidsFalseAutoPromise(landingSrc)).toBe(true);
  });

  it("mutation proof: fails if transfer copy or WhatsApp proof step is removed from sukses.astro", () => {
    const mutated = suksesSrc.replace(/Kirim bukti ke penjual lewat WhatsApp/g, "Pembayaran terverifikasi otomatis");
    expect(mutated).not.toBe(suksesSrc);
    expect(suksesHasTransferCopy(mutated)).toBe(false);
  });

  it("mutation proof: fails if the old false promise returns to pembayaran-pengiriman.astro", () => {
    const mutated = `${landingSrc}\nconst old = "Anda tidak perlu mencocokkan bukti transfer.";`;
    expect(landingAvoidsFalseAutoPromise(mutated)).toBe(false);
  });
});
