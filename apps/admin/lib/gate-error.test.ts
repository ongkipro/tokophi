import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";
import { GATE_DIGEST_PREFIX, gateDigest, gateErrorMessage } from "./gate-error";

// UI-REVIEW-1116 O-01. A gate refusal thrown inside a transition replaced the whole Seller page with
// "Halaman ini gagal dimuat" and lost the merchant's input. Two halves keep it fixed:
//   1. the refusal carries its sentence in `digest`, which Next preserves through a production build;
//   2. every Seller transition goes through `useActionTransition`, which turns that digest into a toast.

describe("gateDigest / gateErrorMessage", () => {
  it("round-trips the sentence, punctuation and non-ASCII included", () => {
    const msg = "Toko ditangguhkan oleh TokoΦ — spam; hubungi kami lewat Bantuan.";
    expect(gateErrorMessage({ digest: gateDigest(msg) })).toBe(msg);
  });

  it("reads nothing from errors it did not mint", () => {
    expect(gateErrorMessage(new Error("boom"))).toBeNull();
    expect(gateErrorMessage({ digest: "2345678901" })).toBeNull(); // Next's numeric hash
    expect(gateErrorMessage({ digest: "NEXT_REDIRECT;replace;/login;307;" })).toBeNull();
    expect(gateErrorMessage({ digest: `${GATE_DIGEST_PREFIX}%E0%A4%A` })).toBeNull(); // malformed
    expect(gateErrorMessage({ digest: GATE_DIGEST_PREFIX })).toBeNull(); // empty
    expect(gateErrorMessage(null)).toBeNull();
    expect(gateErrorMessage("TOKOPHI_GATE:x")).toBeNull(); // a string is not an error with a digest
  });
});

describe("both gate errors carry a gate digest", () => {
  // rbac.ts is `server-only` and imports the DB, so it is checked as SOURCE: each class assigns
  // `this.digest = gateDigest(this.message)` in its own constructor.
  const code = codeOnly(readFileSync(join(__dirname, "rbac.ts"), "utf8"));
  for (const cls of ["ForbiddenError", "SuspendedError"]) {
    it(cls, () => {
      const start = code.search(new RegExp(`class\\s+${cls}\\b`));
      expect(start, `${cls} not found`).toBeGreaterThanOrEqual(0);
      const next = code.slice(start + 1).search(/\bclass\s+\w+/);
      const body = next < 0 ? code.slice(start) : code.slice(start, start + 1 + next);
      expect(body).toMatch(/this\s*\.\s*digest\s*=\s*gateDigest\s*\(\s*this\s*\.\s*message\s*\)/);
    });
  }
});

describe("no Seller screen uses a bare useTransition", () => {
  // Scans EVERY .ts/.tsx under apps/admin (except the hook itself and tests). A bare transition is
  // where a gate refusal crashes the page again. Exceptions are named here, with the reason.
  const ROOT = join(__dirname, "..");
  const ALLOWED = new Set([
    "components/admin/use-action-transition.ts", // the hook itself
    // Signed-out front doors: they dispatch a `useActionState` action (`signIn` / `completeSecondFactor` / `register`) that
    // returns `{ error }` and never calls `requireCapability` — there is no session to gate on.
    "app/login/login-form.tsx",
    "app/login/second-factor-form.tsx",
    "app/daftar/daftar-form.tsx",
    "app/lupa-sandi/request-form.tsx",
    "app/atur-sandi/set-form.tsx",
  ]);
  const SKIP_DIRS = new Set(["node_modules", ".next", "public"]);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(p);
      } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(p);
    }
  };
  walk(ROOT);

  it("scans a non-trivial tree", () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it("every transition is useActionTransition", () => {
    const offenders = files
      .map((p) => relative(ROOT, p))
      .filter((rel) => !ALLOWED.has(rel))
      .filter((rel) => /\buseTransition\b/.test(codeOnly(readFileSync(join(ROOT, rel), "utf8"))));
    expect(offenders).toEqual([]);
  });
});
