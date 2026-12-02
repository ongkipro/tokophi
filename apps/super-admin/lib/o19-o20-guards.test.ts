import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly, REPO_ROOT, textWithoutComments } from "../../../test/source-code";

// REV-1130 P2 polish guards for Super Admin:
//   - O-19: One-time passwords use non-backdrop-dismissable, copyable `CredentialRevealDialog`
//           (never transient toasts with no copy button).
//   - O-20: Honest Super Admin copy — Store detail "Kontribusi MRR" uses server-computed
//           `mrrContribution` (not `billing.nextAmount`), reminder button says "Catat pengingat
//           bayar" (not "Kirim"), and Dashboard/Analitik PPN wording gates on `subscriptionPpnEnabled`.

const SA = path.join(REPO_ROOT, "apps/super-admin");

const CRED_SCREENS = [
  "app/(platform)/pengaturan/pengaturan-client.tsx",
  "app/(platform)/toko/toko-client.tsx",
  "app/(platform)/toko/[id]/store-detail.tsx",
  "app/(platform)/affiliate/affiliate-accounts-client.tsx",
];

function credRevealViolations(file: string, source: string): string[] {
  const errs: string[] = [];
  const code = codeOnly(source);
  const text = textWithoutComments(source);
  if (!/<\s*CredentialRevealDialog\b/.test(code)) {
    errs.push(`${file}: missing <CredentialRevealDialog />`);
  }
  if (/toast\s*\.\s*(?:success|info)\s*\([\s\S]{0,260}Password sementara:/i.test(text)) {
    errs.push(`${file}: one-time password still revealed inside a toast`);
  }
  return errs;
}

describe("O-19 Super Admin one-time credentials use non-dismissable copyable dialog", () => {
  it("CredentialRevealDialog locks pointer/escape dismissal and hides the corner close button", () => {
    const src = readFileSync(path.join(SA, "components/credential-reveal-dialog.tsx"), "utf8");
    const code = codeOnly(src);
    expect(code).toMatch(/disablePointerDismissal/);
    expect(code).toMatch(/showCloseButton\s*=\s*\{\s*false\s*\}/);
    expect(code).toMatch(/clipboard\s*\.\s*writeText/);
  });

  it("every Super Admin temp-password screen renders CredentialRevealDialog and never puts passwords in toasts", () => {
    const errs = CRED_SCREENS.flatMap((rel) =>
      credRevealViolations(rel, readFileSync(path.join(SA, rel), "utf8")),
    );
    expect(errs).toEqual([]);
  });

  it("mutation proof: putting a temp password back into a toast trips the guard", () => {
    const rel = CRED_SCREENS[0];
    const orig = readFileSync(path.join(SA, rel), "utf8");
    const regressed = orig.replace(
      "toast.success(`Password ${m.email} direset.`);",
      'toast.success(`Password ${m.email} direset.`, { description: `Password sementara: ${r.password}` });',
    );
    expect(regressed).not.toBe(orig);
    expect(credRevealViolations(rel, regressed)).toContain(
      `${rel}: one-time password still revealed inside a toast`,
    );
  });
});

describe("O-20 Super Admin copy tells the truth (MRR, payment reminder, PPN toggle)", () => {
  it("store detail uses mrrContribution for Kontribusi MRR and says Catat pengingat bayar", () => {
    const src = readFileSync(path.join(SA, "app/(platform)/toko/[id]/store-detail.tsx"), "utf8");
    const text = textWithoutComments(src);
    expect(text).toContain("Kontribusi MRR");
    expect(text).toMatch(/IDR\s*\(\s*mrrContribution\s*\)/);
    expect(text).not.toMatch(/Kontribusi MRR[\s\S]{0,160}billing\s*\.\s*nextAmount/);
    expect(text).toContain("Catat pengingat bayar");
    expect(text).not.toContain("Kirim pengingat bayar");
  });

  it("Dashboard and Analitik gate PPN 11% copy on platformFinance.subscriptionPpnEnabled", () => {
    for (const rel of ["app/(platform)/page.tsx", "app/(platform)/analitik/page.tsx"]) {
      const src = readFileSync(path.join(SA, rel), "utf8");
      const code = codeOnly(src);
      const text = textWithoutComments(src);
      expect(code, rel).toMatch(/getPlatformFinance\s*\(/);
      expect(code, rel).toMatch(/subscriptionPpnEnabled/);
      expect(text, rel).not.toContain("Semua jumlah tagihan sudah termasuk PPN 11%");
    }
  });
});
