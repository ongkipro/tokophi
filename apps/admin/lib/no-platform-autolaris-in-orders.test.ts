import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

// SOM-5 (ADR 0023 / PAYMENT_PLUGIN_SPEC.md §6) — TokoΦ's platform AutoLaris account serves
// merchant subscription invoices ONLY. It must NEVER be imported or consulted by any buyer order
// checkout, payment start, payment retry, seller re-bill, or storefront channel reader; and the
// platform payment callback + advice cron must never touch buyer `payments` rows.
//
// Reads CODE via `codeOnly()` (test/source-code.ts), never comments or prose strings.
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const ORDER_PATH_PREFIXES = [
  "apps/admin/app/api/public/order/",
  "apps/admin/app/api/public/pay/retry/",
  "apps/storefront/src/",
];
const ORDER_EXPLICIT_FILES = [
  "apps/admin/lib/actions/payments.ts",
  "apps/admin/lib/transfer-payment.ts",
];

// `codeOnly` keeps import specifiers as empty `""` literals, so match identifiers / calls in code
// AND check module specifier imports via raw non-comment import statements.
const FORBIDDEN_IN_ORDER_CODE =
  /\b(autolarisConfigured|alCreateOrder|alCreatePayment|alAdvice|platformPaymentChannels)\b/;
const FORBIDDEN_AUTOLARIS_IMPORT =
  /\bfrom\s+["']@tokophi\/lib\/(?:autolaris|provider-config)["']/;

const SUBSCRIPTION_ONLY_ROUTES = [
  "apps/admin/app/api/public/pay/callback/route.ts",
  "apps/admin/app/api/cron/payment-advice/route.ts",
];
const FORBIDDEN_IN_SUBSCRIPTION_ROUTES =
  /schema\s*\.\s*payments\b|\bcreditSaleForPayment\b|\brefundUncreditedPayment\b/;

function orderRuntimeFiles(): string[] {
  return execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((f) => {
      if (!f || !/\.(tsx?|astro)$/.test(f) || f.includes(".test.")) return false;
      return (
        ORDER_EXPLICIT_FILES.includes(f) ||
        ORDER_PATH_PREFIXES.some((p) => f.startsWith(p))
      );
    });
}

function scanOrderSource(raw: string): string[] {
  const code = codeOnly(raw);
  const hits: string[] = [];
  const m = code.match(FORBIDDEN_IN_ORDER_CODE);
  if (m) hits.push(`forbidden identifier: ${m[0]}`);
  // Strip comments before checking import specifiers so comments naming the module never trip.
  const withoutComments = raw
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  const imp = withoutComments.match(FORBIDDEN_AUTOLARIS_IMPORT);
  if (imp) hits.push(`forbidden import: ${imp[0]}`);
  return hits;
}

function scanSubscriptionRoute(raw: string): string[] {
  const code = codeOnly(raw);
  const m = code.match(FORBIDDEN_IN_SUBSCRIPTION_ROUTES);
  return m ? [`forbidden buyer-payment reference: ${m[0]}`] : [];
}

describe("SOM-5: platform AutoLaris key never reaches buyer order paths", () => {
  const files = orderRuntimeFiles();

  it("scans order routes, seller re-bill, transfer helper, and the whole storefront", () => {
    expect(files).toContain("apps/admin/app/api/public/order/route.ts");
    expect(files).toContain("apps/admin/app/api/public/pay/retry/route.ts");
    expect(files).toContain("apps/admin/lib/actions/payments.ts");
    expect(files).toContain("apps/admin/lib/transfer-payment.ts");
    expect(files).toContain("apps/storefront/src/data/catalog.ts");
    expect(files.length).toBeGreaterThan(20);
  });

  it("finds no platform AutoLaris resolver, call, or platform_payment_channels read in any order path", () => {
    const violations: string[] = [];
    for (const f of files) {
      const hits = scanOrderSource(readFileSync(join(ROOT, f), "utf8"));
      for (const h of hits) violations.push(`${f}: ${h}`);
    }
    expect(violations).toEqual([]);
  });

  it("pay/callback and cron/payment-advice touch subscription invoices only, never buyer payments", () => {
    const violations: string[] = [];
    for (const f of SUBSCRIPTION_ONLY_ROUTES) {
      const hits = scanSubscriptionRoute(readFileSync(join(ROOT, f), "utf8"));
      for (const h of hits) violations.push(`${f}: ${h}`);
    }
    expect(violations).toEqual([]);
  });

  it("mutation proof: goes RED if an order path imports @tokophi/lib/autolaris or calls autolarisConfigured", () => {
    const orderSrc = readFileSync(
      join(ROOT, "apps/admin/app/api/public/order/route.ts"),
      "utf8",
    );
    const mutatedImport = `import { autolarisConfigured } from "@tokophi/lib/autolaris";\n${orderSrc}`;
    expect(scanOrderSource(mutatedImport).length).toBeGreaterThan(0);

    const paymentsSrc = readFileSync(
      join(ROOT, "apps/admin/lib/actions/payments.ts"),
      "utf8",
    );
    const mutatedCall = `${paymentsSrc}\nconst _x = autolarisConfigured();\n`;
    expect(scanOrderSource(mutatedCall).length).toBeGreaterThan(0);

    const callbackSrc = readFileSync(
      join(ROOT, "apps/admin/app/api/public/pay/callback/route.ts"),
      "utf8",
    );
    const mutatedCb = `${callbackSrc}\nconst _p = schema.payments.id;\n`;
    expect(scanSubscriptionRoute(mutatedCb).length).toBeGreaterThan(0);
  });
});
