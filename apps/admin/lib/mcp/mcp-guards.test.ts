import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
      return { name: path.slice(ADMIN.length + 1), code: codeOnly(src), sqlText: textWithoutComments(src) };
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
 * Values a file imports from `@/lib/data/*` that are NOT tenant-transaction (`…Rows`) functions. The plain getters
 * there (`getOrderList`, …) read the COOKIE tenant through `withCurrentTenant`; an MCP tool must take the token's
 * transaction instead. Type-only imports are fine. Reads import TEXT (module paths are string literals).
 */
export function cookieDataImports(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*["']@\/lib\/data\/[^"']+["']/g)) {
    if (m[1]) continue;
    for (const raw of m[2].split(",")) {
      const name = raw.trim();
      if (!name || name.startsWith("type ")) continue;
      const local = name.split(/\s+as\s+/)[0].trim();
      if (!/Rows$/.test(local)) out.push(local);
    }
  }
  return out;
}

/** The registered handler hands the gated value to `toolResult` (the 32 KB ceiling), never straight to the client. */
export function resultThroughCeiling(code: string): boolean {
  return /\breturn\s+toolResult\s*\(\s*await\s+mcpGate\s*\(\s*principal\s*,\s*tool\s*\.\s*capability\s*,/.test(code);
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
    for (const f of mcpSources()) expect(cookieDataImports(f.sqlText), f.name).toEqual([]);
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

    expect(cookieDataImports(`import { getOrderList, orderListRows } from "@/lib/data/orders";`)).toEqual(["getOrderList"]);
    expect(cookieDataImports(`import { getOrderDetail as g } from "@/lib/data/order-detail";`)).toEqual(["getOrderDetail"]);
    expect(cookieDataImports(`import type { OrderDetail } from "@/lib/data/order-detail";`)).toEqual([]);
    expect(cookieDataImports(`import { type OrderTab, orderListRows } from "@/lib/data/orders";`)).toEqual([]);
    const bypass = server.replace(/return\s+toolResult\s*\(/, "return wrap (");
    expect(bypass).not.toBe(server);
    expect(resultThroughCeiling(bypass)).toBe(false);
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
