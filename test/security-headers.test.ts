import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSP_ENFORCED } from "../packages/lib/src/csp";
import { serviceEnvKeys } from "./compose-env";

// The two static sites sent no security header at all until 2026-12-22. Their config is not TypeScript the apps
// share, so the claim is made about the served configuration itself.
const read = (f: string) => readFileSync(path.resolve(__dirname, "..", f), "utf8");
const NAMES = ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy", "Content-Security-Policy"];

describe("security headers on every public surface", () => {
  it("landing: the production command is the server that sets them", () => {
    const serve = read("apps/landing/serve.mjs");
    for (const n of NAMES) expect(serve).toContain(`"${n}"`);
    expect(read("apps/landing/Dockerfile")).toMatch(/^CMD \["node", "apps\/landing\/serve\.mjs"\]$/m);
    expect(read("apps/landing/Dockerfile")).toMatch(/^COPY --from=build \/app\/apps\/landing\/serve\.mjs /m);
  });
  it("panduan: set at server level; a location with its own add_header repeats nosniff", () => {
    const conf = read("apps/docs/nginx.conf");
    for (const n of NAMES) expect(conf).toMatch(new RegExp(`^  add_header ${n} .* always;$`, "m"));
    for (const [, body] of conf.matchAll(/location [^{]*\{([^}]*)\}/g)) if (body.includes("add_header")) expect(body).toContain("X-Content-Type-Options");
  });
  it("signed-in surfaces enforce framing, base and object, and leave form-action out (MCP consent redirects)", () => {
    expect(APP_CSP_ENFORCED).toBe("frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
    for (const f of ["apps/admin/next.config.ts", "apps/super-admin/next.config.ts"]) {
      expect(read(f)).toContain('{ key: "Content-Security-Policy", value: APP_CSP_ENFORCED }');
      expect(read(f)).toContain("poweredByHeader: false");
    }
    for (const a of ["affiliate", "account"]) expect(read(`apps/${a}/src/middleware.ts`)).toContain('"Content-Security-Policy", APP_CSP_ENFORCED');
  });
  it("every app that sends security notices receives the mail settings", () => {
    const compose = read("docker-compose.coolify.yml");
    for (const app of ["admin", "super-admin", "affiliate"]) for (const v of ["CF_EMAIL_ACCOUNT_ID", "CF_EMAIL_TOKEN"]) expect(serviceEnvKeys(compose, app)?.has(v), `${app} ${v}`).toBe(true);
  });
  it("the Astro servers cap a request body (the adapter's default is 1 GB)", () => {
    for (const a of ["storefront", "account", "affiliate"]) expect(read(`apps/${a}/astro.config.mjs`)).toMatch(/bodySizeLimit:\s*\d+ \* 1024/);
  });
});
