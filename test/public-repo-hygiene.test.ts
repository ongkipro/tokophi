import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Two-tier public/private repository boundary (2026-12-02):
// `ongkipro/tokophi` is PUBLIC (source code + machine-checked engineering contracts).
// Live infrastructure identifiers (VPS IPv4, Coolify UUIDs in docs), security/account-rotation
// runbooks, detailed security/system audits, partner UAT captures, and wireframe archives live in
// the PRIVATE companion repository `ongkipro/tokophi-internal`.
//
// This guard scans raw text (not codeOnly) intentionally because the protected secrets, IPs, and
// private operational notes leak inside Markdown prose and comments, not only executable code.

const LIVE_VPS_IP = ["207", "148", "76", "131"].join(".");
const COOLIFY_UUID = ["qbd85i0y", "faugxctv", "8pb15djw"].join("");

const SECRET_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "PEM private key", re: new RegExp(["-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE ", "KEY-----"].join("")) },
  { label: "AWS access key", re: new RegExp(["\\bAK", "IA[0-9A-Z]{16}\\b"].join("")) },
  { label: "GitHub classic PAT", re: new RegExp(["\\bgh", "p_[A-Za-z0-9]{36}\\b"].join("")) },
  { label: "GitHub OAuth token", re: new RegExp(["\\bgh", "o_[A-Za-z0-9]{36}\\b"].join("")) },
  { label: "Stripe live key", re: new RegExp(["\\bsk_li", "ve_[A-Za-z0-9]{16,}\\b"].join("")) },
];

const PRIVATE_PATHS_FORBIDDEN_IN_PUBLIC = [
  "specs/wireframes",
  "specs/docs/uat",
  "specs/docs/audit-2026-08-01",
  "specs/docs/AUDIT_SECURITY_PRIVACY.md",
  "specs/docs/AUDIT_PAYMENT_CHECKOUT.md",
  "specs/docs/AUDIT_ORDER_STOCK_DISPATCH.md",
  "specs/docs/AUDIT_TRACKING_SHIPPING.md",
  "specs/docs/AUDIT_DOCUMENTATION.md",
  "specs/docs/AUDIT_TYPE_A11Y_PERFORMANCE.md",
  "specs/docs/tasks/2026-08-03-rotate-exposed-owners.md",
  "specs/docs/tasks/2026-09-17-go-live-runbook.md",
  "specs/docs/tasks/2026-11-01-dedicated-vps-bootstrap.md",
  "specs/docs/tasks/2026-12-01-mengantar-only-readiness.md",
  "specs/docs/tasks/2026-12-02-tokophi-full-system-review.md",
];

// Named exception: ops/tokophi-watchdog.sh keeps the Coolify UUID as a functional default
// overridable via TOKOPHI_APP_UUID (not a credential, deployed directly to the host).
const COOLIFY_UUID_ALLOWED_FILES = new Set(["ops/tokophi-watchdog.sh"]);

function scanPublicText(relPath: string, text: string): string[] {
  const hits: string[] = [];
  if (text.includes(LIVE_VPS_IP)) hits.push(`${relPath}: contains live production VPS IP`);
  if (!COOLIFY_UUID_ALLOWED_FILES.has(relPath) && text.includes(COOLIFY_UUID)) {
    hits.push(`${relPath}: contains live Coolify app UUID (belongs in ongkipro/tokophi-internal)`);
  }
  for (const { label, re } of SECRET_PATTERNS) {
    if (re.test(text)) hits.push(`${relPath}: matches ${label}`);
  }
  return hits;
}

function isForbiddenTrackedFile(relPath: string): boolean {
  const base = relPath.split("/").pop() ?? relPath;
  if (/^\.env($|\.)/.test(base) && !/\.example$/.test(base)) return true;
  if (/\.(pem|key|p12|pfx)$/i.test(base)) return true;
  return false;
}

describe("public repository hygiene (ongkipro/tokophi vs private tokophi-internal)", () => {
  const tracked = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter(Boolean);

  it("no private .env, .pem, .key, .p12, or .pfx file is tracked", () => {
    const bad = tracked.filter(isForbiddenTrackedFile);
    expect(bad, `forbidden secret files tracked: ${bad.join(", ")}`).toEqual([]);
  });

  it("moved private audits, ops runbooks, UAT captures, and wireframes stay out of public HEAD", () => {
    const present = PRIVATE_PATHS_FORBIDDEN_IN_PUBLIC.filter((p) => existsSync(p));
    expect(present, `private docs present in public repo: ${present.join(", ")}`).toEqual([]);
  });

  it("no tracked text file leaks live VPS IP, Coolify UUID in docs, or raw secret tokens", () => {
    const violations: string[] = [];
    for (const f of tracked) {
      if (/\.(png|webp|jpg|jpeg|gif|ico|woff2?|ttf|pdf)$/i.test(f)) continue;
      let src = "";
      try {
        src = readFileSync(f, "utf8");
      } catch {
        continue;
      }
      violations.push(...scanPublicText(f, src));
    }
    expect(violations).toEqual([]);
  });

  it("mutation proof: scanner catches planted live IP, Coolify UUID, PEM key, and .env path", () => {
    expect(scanPublicText("specs/docs/DEPLOY.md", `egress ${LIVE_VPS_IP}`)).toHaveLength(1);
    expect(scanPublicText("BUILD-LOG.md", `uuid=${COOLIFY_UUID}`)).toHaveLength(1);
    expect(scanPublicText("ops/tokophi-watchdog.sh", `APP_UUID="${COOLIFY_UUID}"`)).toEqual([]);
    expect(
      scanPublicText(
        "notes.md",
        ["-----BEGIN OPENSSH PRIVATE ", "KEY-----\nfake"].join(""),
      ),
    ).toHaveLength(1);
    expect(isForbiddenTrackedFile(".env.local")).toBe(true);
    expect(isForbiddenTrackedFile(".env.example")).toBe(false);
    expect(isForbiddenTrackedFile("apps/admin/.env.production")).toBe(true);
  });
});
