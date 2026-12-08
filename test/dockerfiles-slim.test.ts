import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { serviceEnvKeys } from "./compose-env";

// OPS-3 (2026-12-08): every production image used to BE its build stage — the whole monorepo, every
// workspace's dev dependencies and the npm cache, 1.3–2.9 GB per service per deploy, which filled the VPS
// disk on busy days. The rule now: an app's FINAL stage starts from a fresh base and copies only built
// output (+ pruned or traced node_modules), runs as `node`, and never runs `npm ci`/`npm run build` itself.
// Derived from the tree: a new app with a Dockerfile is checked without being listed here.
const ROOT = path.resolve(__dirname, "..");
const compose = readFileSync(path.join(ROOT, "docker-compose.coolify.yml"), "utf8");
const apps = readdirSync(path.join(ROOT, "apps")).filter((a) => existsSync(path.join(ROOT, "apps", a, "Dockerfile")));

/** The instructions of the LAST stage (comments dropped). */
function finalStage(file: string): string[] {
  const lines = readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const from = lines.map((l, i) => (/^FROM\s/i.test(l) ? i : -1)).filter((i) => i >= 0);
  return lines.slice(from.at(-1));
}

describe("production images ship built output, not the build stage", () => {
  it("finds the app Dockerfiles (a scan that matches nothing is green forever)", () => {
    expect(apps).toEqual(expect.arrayContaining(["admin", "super-admin", "storefront", "landing", "account", "affiliate", "docs"]));
  });

  it.each(apps)("%s: multi-stage, and the final stage neither installs nor builds", (app) => {
    const file = path.join(ROOT, "apps", app, "Dockerfile");
    const all = readFileSync(file, "utf8");
    expect((all.match(/^FROM\s/gim) ?? []).length, "needs a separate runtime stage").toBeGreaterThanOrEqual(2);
    const last = finalStage(file).join("\n");
    expect(last).not.toMatch(/^COPY \. \./m);
    expect(last).not.toMatch(/npm (ci|install|run build)/);
  });

  it.each(apps.filter((a) => a !== "docs"))("%s: the Node runtime stage runs as the unprivileged `node` user", (app) => {
    expect(finalStage(path.join(ROOT, "apps", app, "Dockerfile")).join("\n")).toMatch(/^USER node$/m);
  });

  it("the Next.js apps build standalone and start their traced server, not `npm run start`", () => {
    for (const app of ["admin", "super-admin"]) {
      const cfg = readFileSync(path.join(ROOT, "apps", app, "next.config.ts"), "utf8");
      expect(cfg, app).toMatch(/output:\s*"standalone"/);
      expect(cfg, app).toMatch(/outputFileTracingRoot/);
      expect(finalStage(path.join(ROOT, "apps", app, "Dockerfile")).join("\n"), app).toMatch(new RegExp(`CMD \\["node", "apps/${app}/server\\.js"\\]`));
      // The compose healthcheck probes `localhost` (busybox ⇒ ::1 first); standalone defaults to 0.0.0.0.
      expect(finalStage(path.join(ROOT, "apps", app, "Dockerfile")).join("\n"), app).toMatch(/HOSTNAME=::(\s|$)/);
    }
  });

  it("migrate and seed run on the db-jobs image, which carries drizzle-kit, tsx and the seed sources", () => {
    for (const svc of ["migrate", "seed"]) {
      expect(serviceEnvKeys(compose, svc), svc).not.toBeNull();
      const block = compose.slice(compose.indexOf(`\n  ${svc}:\n`), compose.indexOf("\n  ", compose.indexOf(`\n  ${svc}:\n`) + 4 + svc.length + 200));
      expect(block, svc).toMatch(/dockerfile: packages\/db\/Dockerfile/);
    }
    const db = readFileSync(path.join(ROOT, "packages/db/Dockerfile"), "utf8");
    expect(db).toMatch(/npm ci -w @tokophi\/db/);
    expect(db).toMatch(/sharp@/);
    for (const p of ["packages/db", "packages/lib", "apps/admin/public/products", "apps/admin/public/journal"]) expect(db).toContain(`COPY ${p} `);
    // compose runs `cd packages/db && …` from the image WORKDIR: it must be /app, as in the old image.
    expect(db.match(/^WORKDIR (.+)$/gm)?.at(-1)).toBe("WORKDIR /app");
    // The seeds write into the uploads volume the (non-root) Seller later deletes from: same uid.
    expect(db).toMatch(/^USER node$/m);
  });
});
