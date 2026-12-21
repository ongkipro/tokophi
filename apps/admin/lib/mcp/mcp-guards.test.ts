import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { codeOnly, textWithoutComments } from "../../../../test/source-code";

/**
 * MCP-4 source guards (plan §8) — what a later edit could quietly break:
 *
 *  1. Nothing under `lib/mcp/**` or `app/mcp/**` reads a cookie, a session or the cookie tenant: an MCP call has a
 *     bearer token and nothing else, and `withCurrentTenant` with no cookie scopes to the nil store and returns
 *     empty results that read as "no orders".
 *  2. The tool surface is registered in ONE place (`server.ts`), and the only call into a tool body is the one
 *     wrapped in `mcpGate(principal, tool.capability, …)`.
 *  3. Nothing under `lib/mcp/**` writes `orders` (status has ONE writer, `applyOrderStatusChange`).
 *  4. Enrolling a second factor ends the person's AI connections (`enable2FA` → `revokeUserGrants`), right after
 *     the enrolment succeeds.
 *
 * Each rule is a pure function of source text, proven red below against a mutated copy.
 */
const ADMIN = join(__dirname, "..", "..");
const MCP_DIR = __dirname;

const mcpSources = () =>
  // Recursive: tools live in lib/mcp/tools/, and a guard that skips a directory is a guard with a hole.
  (readdirSync(MCP_DIR, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => join(MCP_DIR, f))
    .concat([join(ADMIN, "app/mcp/route.ts")])
    .map((path) => {
      const src = readFileSync(path, "utf8");
      // `code` for calls (comments and literals inert); `sqlText` keeps literals, because raw SQL lives in them.
      return { name: path.slice(ADMIN.length + 1), src, code: codeOnly(src), sqlText: textWithoutComments(src) };
    });

export function readsCookieContext(code: string): string[] {
  return [/\bwithCurrentTenant\b/, /\bgetSession\b/, /\bcookies\s*\(/, /["']next\/headers["']/, /\brequireCapability\b/]
    .filter((re) => re.test(code))
    .map(String);
}

/** `registerTool(` sites, and whether every call into a tool body is the gated one. */
export function gatedToolCalls(code: string): { registers: number; runs: number; gatedRuns: number } {
  return {
    registers: (code.match(/\.\s*registerTool\s*\(/g) ?? []).length,
    runs: (code.match(/\btool\s*\.\s*run\s*\(/g) ?? []).length,
    gatedRuns: (
      code.match(
        /\bmcpGate\s*\(\s*principal\s*,\s*tool\s*\.\s*capability\s*,\s*\(\s*tx\s*\)\s*=>\s*tool\s*\.\s*run\s*\(/g,
      ) ?? []
    ).length,
  };
}

/**
 * How a file reaches the data layer other than by a named `…Rows` value. The plain getters there (`getOrderList`, …)
 * read the COOKIE tenant through `withCurrentTenant`; an MCP tool must take the token's transaction instead.
 *
 * Parsed with the TypeScript compiler, not matched with regexes: every import/export declaration, `import()` and
 * `require()` is visited, its specifier RESOLVED (the `@/` alias and relative paths, `..` segments included) and
 * flagged when it lands in `apps/admin/lib/data` (a file there or the folder itself). Flagged: a named value not
 * ending in `Rows`, a namespace/default/side-effect import, any re-export, any dynamic `import()`/`require()` of it —
 * and any dynamic `import()`/`require()` whose specifier is not a plain string (it cannot be resolved, so it fails).
 * Type-only imports are fine.
 */
const DATA_DIR = join(ADMIN, "lib", "data");
export function cookieDataImports(source: string, file = join(MCP_DIR, "x.ts")): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const inData = (spec: string) => {
    const abs = spec.startsWith("@/") ? join(ADMIN, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(file), spec) : null;
    if (!abs) return false;
    const rel = relative(DATA_DIR, abs);
    return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/"));
  };
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && inData(n.moduleSpecifier.text)) {
      const c = n.importClause;
      if (!c) out.push(`side-effect ${n.moduleSpecifier.text}`);
      else if (!c.isTypeOnly) {
        if (c.name) out.push(c.name.text);
        const b = c.namedBindings;
        if (b && ts.isNamespaceImport(b)) out.push(`* as ${b.name.text}`);
        if (b && ts.isNamedImports(b)) {
          for (const e of b.elements) {
            const name = (e.propertyName ?? e.name).text;
            // `…Rows` functions take the caller's transaction; SCREAMING_CASE constants read nothing.
            if (!e.isTypeOnly && !/Rows$/.test(name) && !/^[A-Z][A-Z0-9_]*$/.test(name)) out.push(name);
          }
        }
      }
    }
    if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && inData(n.moduleSpecifier.text)) {
      if (!n.isTypeOnly) out.push(`re-export ${n.moduleSpecifier.text}`);
    }
    if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === "require"))) {
      const a = n.arguments[0];
      if (!a || !ts.isStringLiteralLike(a)) out.push(`dynamic ${a ? a.getText(sf) : "()"}`);
      else if (inData(a.text)) out.push(`dynamic ${a.text}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/**
 * Every gated tool value goes to `toolResult` (the 32 KB ceiling), and nothing else in server.ts serialises one:
 * every `mcpGate(` call is exactly `return toolResult(await mcpGate(`, `toJsonText(` appears only as its definition
 * plus the one call inside `toolResult`, and `JSON.stringify` appears once (inside `toJsonText`).
 */
export function resultThroughCeiling(code: string): boolean {
  const gates = (code.match(/\bmcpGate\s*\(/g) ?? []).length;
  const ceilinged = (code.match(/\breturn\s+toolResult\s*\(\s*await\s+mcpGate\s*\(/g) ?? []).length;
  const serialised = (code.match(/\btoJsonText\s*\(/g) ?? []).length;
  const stringify = (code.match(/\bJSON\s*\.\s*stringify\b/g) ?? []).length; // only inside toJsonText
  return gates > 0 && gates === ceilinged && serialised === 2 && stringify === 1;
}

export function writesOrders(code: string): boolean {
  return (
    /\.\s*(?:update|insert|delete)\s*\(\s*(?:schema\s*\.\s*)?orders\b/.test(code) ||
    /\b(?:update|insert\s+into|delete\s+from)\s+orders\b/i.test(code)
  );
}

/** Enrolment and revocation share ONE transaction: `confirmEnrolment(tx, …)` then, on success, `revokeUserGrants(…, tx)`. */
export function enrolmentRevokesGrants(code: string): boolean {
  return /export\s+async\s+function\s+enable2FA[\s\S]*?\bdb\s*\.\s*transaction\s*\(\s*async\s*\(\s*tx\s*\)\s*=>\s*\{\s*const\s+done\s*=\s*await\s+confirmEnrolment\s*\(\s*tx\s*,[^;]*;\s*if\s*\(\s*done\s*\.\s*ok\s*\)\s*await\s+revokeUserGrants\s*\(\s*session\s*\.\s*userId\s*,\s*"second_factor"\s*,\s*tx\b/.test(
    code,
  );
}

describe("MCP-4 source guards", () => {
  it("scans the MCP sources (a guard over zero files is green forever)", () => {
    expect(mcpSources().length).toBeGreaterThanOrEqual(10);
  });

  it("no cookie, session or cookie-tenant read under lib/mcp or app/mcp", () => {
    for (const f of mcpSources()) expect(readsCookieContext(f.code), f.name).toEqual([]);
  });

  it("tools are registered only in server.ts, and every tool body runs inside mcpGate", () => {
    for (const f of mcpSources()) {
      const g = gatedToolCalls(f.code);
      if (f.name === "lib/mcp/server.ts") {
        expect(g.registers).toBe(1);
        expect(g.runs).toBe(1);
        expect(g.gatedRuns).toBe(1);
      } else {
        expect(g.registers, f.name).toBe(0);
      }
    }
  });

  it("tools read through the token's transaction (…Rows), never a cookie-tenant getter from lib/data", () => {
    for (const f of mcpSources()) expect(cookieDataImports(f.src, join(ADMIN, f.name)), f.name).toEqual([]);
  });

  it("every tool result passes the 32 KB ceiling", () => {
    const server = mcpSources().find((f) => f.name === "lib/mcp/server.ts")!;
    expect(resultThroughCeiling(server.code)).toBe(true);
  });

  it("nothing under lib/mcp writes orders", () => {
    for (const f of mcpSources()) expect(writesOrders(f.sqlText), f.name).toBe(false);
  });

  it("enable2FA ends the person's AI connections once the enrolment succeeds", () => {
    expect(enrolmentRevokesGrants(codeOnly(readFileSync(join(ADMIN, "lib/actions/security.ts"), "utf8")))).toBe(true);
  });
});

describe("MCP-4 guards are proven red on mutated copies", () => {
  it("each rule catches its violation", () => {
    expect(readsCookieContext(codeOnly(`const s = await getSession();`))).not.toEqual([]);
    expect(readsCookieContext(codeOnly(`return withCurrentTenant((db) => db);`))).not.toEqual([]);
    expect(readsCookieContext(codeOnly(`import { cookies } from "next/headers"; cookies();`))).not.toEqual([]);
    expect(readsCookieContext(codeOnly(`// getSession is not used here\nconst x = 1;`))).toEqual([]);

    const server = codeOnly(readFileSync(join(MCP_DIR, "server.ts"), "utf8"));
    const ungated = server.replace(
      /mcpGate\s*\(\s*principal\s*,\s*tool\s*\.\s*capability\s*,\s*\(\s*tx\s*\)\s*=>/,
      "withTenant ( principal . storeId , ( tx ) =>",
    );
    expect(ungated).not.toBe(server);
    expect(gatedToolCalls(ungated).gatedRuns).toBe(0);
    const twoRuns = `${server}\nconst leak = tool.run({}, db, principal);`;
    expect(gatedToolCalls(twoRuns).runs).toBe(2);

    expect(writesOrders(textWithoutComments(`await tx.update(schema.orders).set({ status: "batal" })`))).toBe(true);

    const tool = join(MCP_DIR, "tools", "x.ts");
    const bad = (src: string) => cookieDataImports(src, tool);
    expect(bad(`import { getOrderList, orderListRows } from "@/lib/data/orders";`)).toEqual(["getOrderList"]);
    expect(bad(`import { getOrderDetail as g } from "@/lib/data/order-detail";`)).toEqual(["getOrderDetail"]);
    expect(bad(`import type { OrderDetail } from "@/lib/data/order-detail";`)).toEqual([]);
    expect(bad(`import { type OrderTab, orderListRows } from "@/lib/data/orders";`)).toEqual([]);
    expect(bad(`import { getOrderList } from "../../data/orders";`)).toEqual(["getOrderList"]);
    expect(bad(`import { getOrderList } from "../../mcp/../data/orders";`)).toEqual(["getOrderList"]);
    expect(bad(`import { getOrderList } from "@/lib/data";`)).toEqual(["getOrderList"]);
    expect(bad(`import * as data from "@/lib/data/orders";`)).toEqual(["* as data"]);
    expect(bad(`import orders from "../../data/orders";`)).toEqual(["orders"]);
    expect(bad(`import "@/lib/data/orders";`)).toHaveLength(1);
    expect(bad(`import type { A } from "zod"\nimport { getOrderList } from "@/lib/data/orders"`)).toEqual(["getOrderList"]);
    expect(bad(`import{getOrderList}from"@/lib/data/orders";`)).toEqual(["getOrderList"]);
    expect(bad(`export{getOrderList}from"@/lib/data/orders";`)).toHaveLength(1);
    expect(bad("const m = await import(`@/lib/data/orders`);")).toHaveLength(1);
    expect(bad(`const m = require(name);`)).toHaveLength(1);
    expect(bad(`import { McpTool } from "../tool"; import { z } from "zod";`)).toEqual([]);
    expect(bad(`import { LOW_STOCK, productListRows } from "@/lib/data/dashboard";`)).toEqual([]);
    expect(bad(`import { lowStock } from "@/lib/data/dashboard";`)).toEqual(["lowStock"]);

    expect(resultThroughCeiling(server)).toBe(true);
    const bypass = server.replace(/return\s+toolResult\s*\(/, "return wrap (");
    expect(bypass).not.toBe(server);
    expect(resultThroughCeiling(bypass)).toBe(false);
    const branch = `${server}\nif (x) return { content: [{ type: "text", text: toJsonText(await mcpGate(principal, tool.capability, f)) }] };`;
    expect(resultThroughCeiling(branch)).toBe(false);
    const stringified = `${server}\nif (cached) return { content: [{ type: "text", text: JSON.stringify(cached) }] };`;
    expect(resultThroughCeiling(stringified)).toBe(false);
    const discarded = server.replace(/return\s+toolResult\s*\(\s*await/, "toolResult ( await");
    expect(discarded).not.toBe(server);
    expect(resultThroughCeiling(discarded)).toBe(false);
    expect(writesOrders(textWithoutComments("await tx.execute(sql`update orders set status = 'batal'`)"))).toBe(true);
    expect(writesOrders(textWithoutComments(`await tx.select().from(schema.orders)`))).toBe(false);
    expect(writesOrders(textWithoutComments(`// update orders set status — not code`))).toBe(false);

    const security = codeOnly(readFileSync(join(ADMIN, "lib/actions/security.ts"), "utf8"));
    const call = /await\s+revokeUserGrants\s*\(\s*session\s*\.\s*userId\s*,\s*"second_factor"\s*,\s*tx[^;]*;/;
    const dropped = security.replace(call, ";");
    expect(dropped).not.toBe(security);
    expect(enrolmentRevokesGrants(dropped)).toBe(false);
    // Outside the enrolment's transaction (the review-1 finding): no longer atomic → red.
    const detached = security.replace(call, 'await revokeUserGrants ( session . userId , "second_factor" ) ;');
    expect(detached).not.toBe(security);
    expect(enrolmentRevokesGrants(detached)).toBe(false);
  });
});
