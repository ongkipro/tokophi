import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// ONE primitive library for the whole product (shadcn-ui skill, single-primitive-library.md §5).
// `npx shadcn@latest info --json` in packages/ui reports `base: "base"`, style `base-nova`, icons `lucide`
// (2026-12-08). Every app imports components from `@tokophi/ui`; only packages/ui may import the
// primitive itself. A second library ships two focus/portal/dismissal implementations and two prop
// conventions (`asChild` vs `render`), and agents copy whichever file they opened last.
const ROOT = path.resolve(__dirname, "../../..");
// Module specifiers, not raw text: comments cannot trip it, and `import()`, `require()`, side-effect
// imports and subpaths (`antd/es/button`) cannot hide from it (Gemini review 2026-12-08).
const FORBIDDEN_PKG = /^(?:radix-ui|@radix-ui\/.+|react-aria-components|@ui-sdk\/react|@headlessui\/react|@mui\/.+|@chakra-ui\/.+|@mantine\/.+|antd|cmdk|vaul)(?:\/.*)?$/;
const BASE_UI_PKG = /^@base-ui\/react(?:\/.*)?$/;
const OTHER_ICON_PKG = /^(?:react-icons|@heroicons\/.+|@tabler\/icons-react|@phosphor-icons\/react|@radix-ui\/react-icons|@fortawesome\/.+)(?:\/.*)?$/;

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === ".next" || name === "dist" || name.startsWith(".")) return [];
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx?|astro)$/.test(name) ? [p] : [];
  });
}
const APPS = readdirSync(path.join(ROOT, "apps")).map((a) => path.join(ROOT, "apps", a));
const ALL = [...APPS, path.join(ROOT, "packages")].flatMap(files);
const rel = (f: string) => path.relative(ROOT, f);

/** Every module a file loads: static/side-effect imports, re-exports, `import()`, `require()`. */
function specifiers(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const walk = (n: ts.Node) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) out.push(n.moduleSpecifier.text);
    if (ts.isCallExpression(n) && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]) &&
        (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === "require"))) out.push(n.arguments[0].text);
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return out;
}
const uses = (re: RegExp) => (f: string) => specifiers(f).some((m) => re.test(m));

describe("one shadcn primitive library (base = @base-ui/react)", () => {
  it("scans a real tree (a scan that matches nothing is green forever)", () => {
    expect(ALL.length).toBeGreaterThan(300);
    expect(ALL.some(uses(BASE_UI_PKG))).toBe(true);
  });

  it("no second headless/component library is imported anywhere", () => {
    expect(ALL.filter(uses(FORBIDDEN_PKG)).map(rel)).toEqual([]);
  });

  it("@base-ui/react is imported only inside packages/ui (apps use @tokophi/ui)", () => {
    const outside = ALL.filter((f) => !rel(f).startsWith("packages/ui/") && uses(BASE_UI_PKG)(f));
    expect(outside.map(rel)).toEqual([]);
  });

  it("one icon set: lucide (components.json iconLibrary)", () => {
    expect(ALL.filter(uses(OTHER_ICON_PKG)).map(rel)).toEqual([]);
  });

  it("no app keeps its own components/ui copy", () => {
    const copies = APPS.flatMap((a) => [path.join(a, "components/ui"), path.join(a, "src/components/ui")]).filter(existsSync);
    expect(copies.map(rel)).toEqual([]);
  });

  it("no package.json declares a second primitive library", () => {
    const pkgs = [path.join(ROOT, "package.json"), ...APPS.map((a) => path.join(a, "package.json")), ...readdirSync(path.join(ROOT, "packages")).map((p) => path.join(ROOT, "packages", p, "package.json"))].filter(existsSync);
    const extra = pkgs.flatMap((p) => {
      const j = JSON.parse(readFileSync(p, "utf8"));
      return Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies })
        .filter((n) => FORBIDDEN_PKG.test(n) || OTHER_ICON_PKG.test(n))
        .map((n) => `${rel(p)}: ${n}`);
    });
    expect(extra).toEqual([]);
  });
});
