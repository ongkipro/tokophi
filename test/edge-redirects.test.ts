import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The edge rule that sends `<store>.tokophi.com` to `.tokophi.id` must never match a PLATFORM host. Its low priority
 * is no protection while a deploy replaces a container: the container's own router is gone then, and on 2026-12-22
 * app.tokophi.com answered a permanent redirect to .id, which browsers kept after the deploy.
 */
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const code = (yaml: string) => yaml.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const rule = (yaml: string, router: string) => new RegExp(`^ {4}${router}:\\s*\\n\\s+rule:\\s*'([^']+)'`, "m").exec(code(yaml))?.[1] ?? "";
/** A Traefik rule built from HostRegexp terms joined by `&&`, each optionally negated. */
const matches = (r: string, host: string) => {
  const terms = [...r.matchAll(/(!?)HostRegexp\(`([^`]+)`\)/g)];
  return terms.length > 0 && terms.every(([, not, re]) => new RegExp(re).test(host) !== (not === "!"));
};

const REDIRECT = read("ops/tokophi-com-to-id-redirect.yaml");
const hosts = [
  ...new Set([
    // app./rich./toko. are domains set in Coolify, so no file names them.
    "app.tokophi.com",
    "rich.tokophi.com",
    "toko.tokophi.com",
    ...[...code(read("docker-compose.coolify.yml")).matchAll(/Host\(`([a-z0-9-]+\.tokophi\.com)`\)/g)].map((m) => m[1]),
  ]),
];

describe("edge redirects: platform hosts stay on .com", () => {
  it("finds the platform hosts in the compose file", () => {
    expect(hosts).toEqual(expect.arrayContaining(["account.tokophi.com", "affiliate.tokophi.com", "panduan.tokophi.com", "www.tokophi.com"]));
  });

  it.each(hosts)("%s is never sent to .id and has the 503 fallback", (host) => {
    expect(matches(rule(REDIRECT, "tokophi-com-to-id"), host)).toBe(false);
    expect(matches(rule(REDIRECT, "tokophi-platform-down"), host)).toBe(true);
  });

  it("a merchant host is still redirected, also one that starts like a platform host", () => {
    for (const host of ["batiknusantara.tokophi.com", "app-store.tokophi.com", "apparel.tokophi.com"]) {
      expect(matches(rule(REDIRECT, "tokophi-com-to-id"), host), host).toBe(true);
      expect(matches(rule(REDIRECT, "tokophi-platform-down"), host), host).toBe(false);
    }
  });

  it("goes red on the rule that shipped before", () => {
    const old = REDIRECT.replace(/ && !HostRegexp\(`[^`]+`\)/, "");
    expect(matches(rule(old, "tokophi-com-to-id"), "app.tokophi.com")).toBe(true);
  });
});
