import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly, textWithoutComments } from "../../../test/source-code";

// UI-UNIFY phase 1 (2026-11-30). `@tokophi/ui` is THE design-system source for both Next surfaces.
// Two regressions this pins, both of which a build would not notice:
//   1. An app copies the token block again instead of importing it. Super Admin carried a byte-identical
//      copy of `styles/globals.css` and Seller a near-identical one, while nothing imported the package
//      file — so a token change in the package changed nothing on screen.
//   2. A component added with the shadcn CLI keeps the registry's `import { cn } from "cn"` (an npm
//      package this repo does not install; CLI 4.23 writes it whatever `aliases.utils` says). After
//      `npx shadcn add <name>` from `packages/ui`, change that line to `import { cn } from "../../lib/utils"`.

const REPO = join(__dirname, "..", "..", "..");
const PKG_CSS = join(__dirname, "styles", "globals.css");
const read = (p: string) => readFileSync(p, "utf8");

describe("one token source", () => {
  for (const app of ["admin", "super-admin"]) {
    const css = read(join(REPO, "apps", app, "app", "globals.css"));
    it(`${app} imports the package stylesheet`, () => {
      expect(css).toMatch(/@import\s+["']@tokophi\/ui\/styles\.css["']/);
    });
    it(`${app} does not redefine the shared tokens`, () => {
      // Any shadcn token name declared in the package must not be declared again in the app.
      const shared = [...read(PKG_CSS).matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((m) => m[1]);
      expect(shared.length).toBeGreaterThan(30);
      const redeclared = shared.filter((name) => new RegExp(`^\\s*${name}\\s*:`, "m").test(css));
      expect(redeclared).toEqual([]);
    });
    it(`${app} does not re-import tailwind or point @source into the package`, () => {
      expect(css).not.toMatch(/@import\s+["']tailwindcss["']/);
      expect(css).not.toMatch(/@source\s+["'][^"']*packages\/ui/);
    });
  }
});

describe("shared components resolve cn from the package", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(p);
    }
  };
  walk(join(__dirname, "components"));

  it("scans the component tree", () => {
    expect(files.length).toBeGreaterThan(20);
  });
  it('no file imports the "cn" npm package', () => {
    // CODE, not text (CLAUDE.md "A guard reads a file's CODE"): a comment explaining the CLI quirk must not
    // trip it. `codeOnly` blanks comments but keeps string contents, so the import specifier stays visible.
    const offenders = files.filter((p) => /from\s+["']cn["']/.test(codeOnly(read(p)))).map((p) => relative(REPO, p));
    expect(offenders).toEqual([]);
  });
});

// UI-UNIFY phase 3 (2026-11-30). `@tokophi/ui/admin/*` holds the composed admin patterns MOVED out of
// apps/admin so Super Admin can use them. They must stay DOMAIN-FREE, or the package turns into a back
// door that drags a tenant's data layer into both apps: no DB types, no app aliases, no server modules,
// no RBAC/session. `next/link` is the one framework import allowed (a peer dependency).
describe("the shared package stays domain-free", () => {
  const all: string[] = [];
  const walkAll = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walkAll(p);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) all.push(p);
    }
  };
  walkAll(__dirname);
  const FORBIDDEN: [RegExp, string][] = [
    [/from\s+["']@tokophi\/db(?:\/[^"']*)?["']/, "@tokophi/db"],
    [/from\s+["']@\//, "an app alias (@/)"],
    [/from\s+["'](?:\.\.\/){3,}(?:apps|packages)\//, "a relative path out of the package"],
    [/from\s+["']next\/(?:headers|server|navigation)["']/, "a Next server/navigation module"],
    [/["']server-only["']/, "server-only"],
    [/["']use server["']/, "a server action"],
  ];

  it("scans the whole package source", () => {
    expect(all.some((p) => p.includes(`${join("components", "admin")}`))).toBe(true);
  });
  for (const [re, what] of FORBIDDEN) {
    it(`no file imports ${what}`, () => {
      // WHICH MODULE is a claim about string literals, which `codeOnly` blanks, so this reads the
      // comment-stripped TEXT (CLAUDE.md: choose per assertion) — a comment naming a module cannot trip it.
      const offenders = all.filter((p) => re.test(textWithoutComments(read(p)))).map((p) => relative(REPO, p));
      expect(offenders).toEqual([]);
    });
  }
});
