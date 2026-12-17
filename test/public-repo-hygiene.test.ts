import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Two-tier public/private repository boundary (2026-12-02, DEC-014):
// `ongkipro/tokophi` is PUBLIC (source code + machine-checked engineering contracts).
// Live infrastructure identifiers (VPS IPv4, Coolify UUIDs, home firewall rules, tailnet hosts),
// security/account-rotation runbooks, detailed audits, partner UAT captures, and wireframe archives
// live in the PRIVATE companion repository `ongkipro/tokophi-internal` or owner-local docs.
//
// This guard scans raw text (not codeOnly) intentionally because secrets, IPs, and private ops
// notes leak inside Markdown prose and comments, not only executable code.

function parseBlocklistEnv(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

// SHA-256 of the high-entropy 24-char Coolify app UUID (~124 bits; not brute-forceable).
// Low-entropy values (IPv4s, merchant slugs) must NEVER be hashed here — use live-doc IPv4
// scanning or optional TOKOPHI_FORBIDDEN_IDENTIFIERS / TOKOPHI_FORBIDDEN_UUIDS env vars.
const FORBIDDEN_UUID_SHA256 = new Set([
  "8df7d5020b76ce794d28ccd7e60bccae044ca86a5a82da8480a8262b3b7b9858",
]);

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

// Named exception: ops/tokophi-watchdog.sh carries a runtime-overridable default UUID
// (TOKOPHI_APP_UUID) until Task 9.6 moves it into VPS cron env; it runs directly on the host.
const FORBIDDEN_UUID_ALLOWED_FILES = new Set(["ops/tokophi-watchdog.sh"]);

// Historical pre-Nov-2026 archives retain the retired Vultr host IP per DEC-014 (history not
// rewritten). Every other `.md` file — including Dec 2026+ BUILD-LOG.md entries — is IP-scanned.
const HISTORICAL_IP_ARCHIVE_FILES = new Set([
  "CHANGELOG.md",
  "specs/docs/CUSTOM_DOMAIN.md",
  "specs/docs/DEPLOY.md",
  "specs/docs/KIRIMINAJA.md",
  "specs/docs/REQUIREMENTS.md",
  "specs/docs/SLA-DRP.md",
  "specs/docs/TASKS.md",
  "specs/docs/WORKLOG.md",
  "specs/docs/tasks/NEXT.md",
]);

export function liveIpScannableText(relPath: string, text: string): string | null {
  if (!relPath.endsWith(".md")) return null;
  if (
    HISTORICAL_IP_ARCHIVE_FILES.has(relPath) ||
    relPath.startsWith("docs/archive/") ||
    /^specs\/docs\/tasks\/2026-(?:0[1-9]|1[01])-.*\.md$/.test(relPath)
  ) {
    return null;
  }
  if (relPath === "BUILD-LOG.md") {
    // Split at entry headings so every Dec 2026+ entry (including out-of-order 2026-12-01 blocks
    // further down in the log) is scanned while pre-Dec 2026 history stays intact per DEC-014.
    const sections = text.split(/^(?=### \[)/m);
    return sections.filter((section) => !/^### \[2026-(?:0[1-9]|1[01])-/.test(section)).join("");
  }
  return text;
}

function classifyIpv4(a: number, b: number, c: number, d: number): "ok" | "tailnet" | "public" {
  if ([a, b, c, d].some((octet) => octet < 0 || octet > 255)) return "ok";
  if (a === 0 && b === 0 && c === 0 && d === 0) return "ok";
  if (a === 127 || a === 10) return "ok";
  if (a === 172 && b >= 16 && b <= 31) return "ok";
  if (a === 192 && b === 168) return "ok";
  // RFC-5737 documentation/example ranges
  if ((a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) {
    return "ok";
  }
  if (a === 100 && b >= 64 && b <= 127) return "tailnet";
  return "public";
}

export function scanPublicIpInLiveDocs(relPath: string, text: string): string[] {
  const hits: string[] = [];
  const ipv4Re = /(?<![\dv.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.])/g;
  for (const match of text.matchAll(ipv4Re)) {
    const kind = classifyIpv4(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]));
    if (kind === "tailnet") hits.push(`${relPath}: contains Tailscale IPv4 in live doc`);
    else if (kind === "public") hits.push(`${relPath}: contains public IPv4 in live doc`);
  }
  const sshRootRe = /ssh[^\n]*root@(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.])/g;
  for (const match of text.matchAll(sshRootRe)) {
    const [a, b, c, d] = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
    if (a === 127 || (a === 0 && b === 0 && c === 0 && d === 0)) continue;
    hits.push(`${relPath}: contains ssh root@<ip> command in live doc`);
  }
  return hits;
}

export function scanPublicText(
  relPath: string,
  text: string,
  opts?: { identifiers?: string[]; uuids?: string[]; uuidHashes?: ReadonlySet<string> },
): string[] {
  const hits: string[] = [];
  const identifiers = opts?.identifiers ?? parseBlocklistEnv("TOKOPHI_FORBIDDEN_IDENTIFIERS");
  const uuids = opts?.uuids ?? parseBlocklistEnv("TOKOPHI_FORBIDDEN_UUIDS");
  const uuidHashes = opts?.uuidHashes ?? FORBIDDEN_UUID_SHA256;

  for (const identifier of identifiers) {
    if (text.includes(identifier)) hits.push(`${relPath}: contains blocklisted infrastructure identifier`);
  }
  if (!FORBIDDEN_UUID_ALLOWED_FILES.has(relPath)) {
    for (const uuid of uuids) {
      if (text.includes(uuid)) hits.push(`${relPath}: contains blocklisted internal UUID`);
    }
    const candidateIdRe = /(?<![A-Za-z0-9])[a-z0-9]{24}(?![A-Za-z0-9])/g;
    for (const match of text.matchAll(candidateIdRe)) {
      const digest = createHash("sha256").update(match[0]).digest("hex");
      if (uuidHashes.has(digest)) {
        hits.push(`${relPath}: contains blocklisted internal UUID (SHA-256 match)`);
      }
    }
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

  it("no tracked text file leaks raw secret tokens, blocklisted app UUIDs, or env-blocklisted infra IDs", () => {
    expect(FORBIDDEN_UUID_SHA256.size).toBeGreaterThan(0);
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

  it("live Markdown docs and Dec 2026+ BUILD-LOG sections contain no public IPv4, Tailscale IP, or ssh root@ip", () => {
    for (const archived of HISTORICAL_IP_ARCHIVE_FILES) {
      expect(existsSync(archived), `stale historical IP exemption missing: ${archived}`).toBe(true);
    }
    const violations: string[] = [];
    for (const f of tracked) {
      if (!f.endsWith(".md")) continue;
      let src = "";
      try {
        src = readFileSync(f, "utf8");
      } catch {
        continue;
      }
      const slice = liveIpScannableText(f, src);
      if (slice !== null) violations.push(...scanPublicIpInLiveDocs(f, slice));
    }
    expect(violations).toEqual([]);
  });

  it("mutation proof: default CI and synthetic guards catch UUIDs, env blocklists, public/tailnet/ssh IPs, PEM keys, and .env paths", () => {
    const fakeId = "203.0.113.42";
    const fakeUuid = "testuuid0123456789abcdef";
    const fakeUuidHashes = new Set([createHash("sha256").update(fakeUuid).digest("hex")]);

    // Default CI SHA-256 guard (no opts, no env vars): real watchdog UUID fails in docs, allowed in watchdog.
    const watchdogSrc = readFileSync("ops/tokophi-watchdog.sh", "utf8");
    expect(scanPublicText("specs/docs/DEPLOY.md", watchdogSrc)).toHaveLength(1);
    expect(scanPublicText("ops/tokophi-watchdog.sh", watchdogSrc)).toEqual([]);

    expect(scanPublicText("BUILD-LOG.md", `uuid=${fakeUuid}`, { uuidHashes: fakeUuidHashes })).toHaveLength(1);
    expect(scanPublicText("ops/tokophi-watchdog.sh", `APP_UUID="${fakeUuid}"`, { uuidHashes: fakeUuidHashes })).toEqual([]);
    expect(scanPublicText("specs/docs/DEPLOY.md", `egress ${fakeId}`, { identifiers: [fakeId], uuids: [] })).toHaveLength(1);

    const prevIds = process.env.TOKOPHI_FORBIDDEN_IDENTIFIERS;
    const prevUuids = process.env.TOKOPHI_FORBIDDEN_UUIDS;
    process.env.TOKOPHI_FORBIDDEN_IDENTIFIERS = fakeId;
    process.env.TOKOPHI_FORBIDDEN_UUIDS = fakeUuid;
    try {
      expect(scanPublicText("STATUS.md", `host=${fakeId}`)).toHaveLength(1);
      expect(scanPublicText("STATUS.md", `app=${fakeUuid}`)).toHaveLength(1);
    } finally {
      if (prevIds === undefined) delete process.env.TOKOPHI_FORBIDDEN_IDENTIFIERS;
      else process.env.TOKOPHI_FORBIDDEN_IDENTIFIERS = prevIds;
      if (prevUuids === undefined) delete process.env.TOKOPHI_FORBIDDEN_UUIDS;
      else process.env.TOKOPHI_FORBIDDEN_UUIDS = prevUuids;
    }

    const realStatus = readFileSync("STATUS.md", "utf8");
    expect(scanPublicIpInLiveDocs("STATUS.md", liveIpScannableText("STATUS.md", `${realStatus}\norigin 198.18.0.1\n`)!)).toHaveLength(1);
    expect(scanPublicIpInLiveDocs("STATUS.md", liveIpScannableText("STATUS.md", `${realStatus}\ntailnet 100.64.0.1\n`)!)).toHaveLength(1);

    const realBuildLog = readFileSync("BUILD-LOG.md", "utf8");
    const decMutated = realBuildLog.replace("### [2026-12-", "host 198.18.0.1\n### [2026-12-");
    expect(scanPublicIpInLiveDocs("BUILD-LOG.md", liveIpScannableText("BUILD-LOG.md", decMutated)!)).toHaveLength(1);
    expect(
      scanPublicIpInLiveDocs(
        "BUILD-LOG.md",
        liveIpScannableText("BUILD-LOG.md", "# log\n\n### [2026-11-15 UTC] — old\nhost 198.18.0.1\n")!,
      ),
    ).toEqual([]);
    expect(
      scanPublicIpInLiveDocs(
        "BUILD-LOG.md",
        liveIpScannableText(
          "BUILD-LOG.md",
          "# log\n\n### [2026-11-30 UTC] — old\n### [2026-12-01 UTC] — late dec\nhost 198.18.0.1\n",
        )!,
      ),
    ).toHaveLength(1);

    // Unlisted new Markdown files are automatically IP-scanned (no allowlist bypass).
    expect(
      scanPublicIpInLiveDocs(
        "specs/docs/UNLISTED_NEW_DOC.md",
        liveIpScannableText("specs/docs/UNLISTED_NEW_DOC.md", "origin 198.18.0.1")!,
      ),
    ).toHaveLength(1);

    expect(scanPublicIpInLiveDocs("STATUS.md", "ssh -i ~/.ssh/id root@203.0.113.10")).toHaveLength(1);
    expect(scanPublicIpInLiveDocs("STATUS.md", "ssh root@127.0.0.1")).toEqual([]);
    expect(scanPublicIpInLiveDocs("STATUS.md", "release v1.2.3.4 deployed")).toEqual([]);
    expect(
      scanPublicIpInLiveDocs(
        "CODEMAP.md",
        "safe 0.0.0.0 127.0.0.1 10.0.0.1 172.16.0.1 192.168.1.1 192.0.2.1 198.51.100.1 203.0.113.1",
      ),
    ).toEqual([]);

    expect(scanPublicText("notes.md", ["-----BEGIN OPENSSH PRIVATE ", "KEY-----\nfake"].join(""))).toHaveLength(1);
    expect(isForbiddenTrackedFile(".env.local")).toBe(true);
    expect(isForbiddenTrackedFile(".env.example")).toBe(false);
    expect(isForbiddenTrackedFile("apps/admin/.env.production")).toBe(true);
  });
});
