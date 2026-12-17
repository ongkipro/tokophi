import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "./source-code";

// SOM-2 + SOM-6a + SOM-8 + SOM-10 (ADR 0023):
// Public landing pages and Seller Panduan docs must not advertise retired platform-held-money
// mechanics (platform saldo payout, platform-managed QRIS/VA, or saldo shipping-diff debits).
// Uses `textWithoutComments` so rendered copy is checked while source comments stay free to
// explain history.

const FORBIDDEN: { label: string; pattern: RegExp }[] = [
  { label: "platform saldo promise on landing", pattern: /Dana masuk ke saldo toko Anda/i },
  { label: "platform-managed QRIS/VA promise", pattern: /dikelola TokoΦ\.\s*Anda tidak perlu mendaftar ke penyedia pembayaran/i },
  { label: "retired Tarik saldo CTA", pattern: /klik\s+\*\*Tarik\*\*\s+di kartu\s+\*\*Tarik saldo\*\*/i },
  { label: "retired saldo shipping-diff debit", pattern: /Saldo Seller tidak cukup untuk selisih ongkir/i },
  { label: "retired SPX-only COD claim", pattern: /COD saat ini tersedia lewat \$\{COD\.courier\}/i },
];

function publicCopyFiles(): string[] {
  return execFileSync("git", ["ls-files"], { encoding: "utf8" })
    .split("\n")
    .filter(
      (f) =>
        (f.startsWith("apps/landing/src/") && /\.(astro|tsx?)$/.test(f) && !f.includes(".test.")) ||
        (f.startsWith("apps/docs/src/content/docs/") && /\.(md|mdx)$/.test(f)),
    )
    // A tracked file deleted in the working tree (not yet staged) ships no copy; reading it is ENOENT.
    .filter((f) => existsSync(f));
}

function scan(text: string): string[] {
  return FORBIDDEN.filter((r) => r.pattern.test(text)).map((r) => r.label);
}

describe("SOM public copy guard — landing & Panduan carry no retired platform-money promises", () => {
  const files = publicCopyFiles();

  it("scans the live landing and Panduan trees (never an empty list)", () => {
    expect(files.some((f) => f.startsWith("apps/landing/src/"))).toBe(true);
    expect(files.some((f) => f.startsWith("apps/docs/src/content/docs/"))).toBe(true);
  });

  it("finds zero retired platform-money or SPX-only COD claims across landing & Panduan", () => {
    const violations: string[] = [];
    for (const f of files) {
      const content = f.endsWith(".md") || f.endsWith(".mdx") ? readFileSync(f, "utf8") : textWithoutComments(readFileSync(f, "utf8"));
      for (const hit of scan(content)) violations.push(`${f}: ${hit}`);
    }
    expect(violations).toEqual([]);
  });

  it("mutation proof: every forbidden claim fails this guard", () => {
    const samples = [
      "VA BCA. Dana masuk ke saldo toko Anda.",
      "Layanan pembayaran non-tunai yang dikelola TokoΦ. Anda tidak perlu mendaftar ke penyedia pembayaran sendiri.",
      "Di Saldo, klik **Tarik** di kartu **Tarik saldo**.",
      "Saldo Seller tidak cukup untuk selisih ongkir Rp5.000.",
      "COD saat ini tersedia lewat ${COD.courier}.",
    ];
    for (const s of samples) expect(scan(s).length, s).toBeGreaterThan(0);
  });
});
