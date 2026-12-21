import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { codeOnly } from "../../../test/source-code";

// MCP-1. `checkCapability` is the ONE answer to "may this role do this?". The cookie gate
// (`requireCapability`) and the later bearer-token gate (Seller MCP) both call it, so they cannot
// drift. Two halves:
//   1. behaviour — the pure function refuses a missing principal and a role without the capability;
//   2. the pin — `requireCapability`'s CODE calls `checkCapability(session, cap)` and no longer asks
//      `can(...)` itself (a second, private role check is exactly the drift this exists to stop).

vi.mock("@tokophi/db", () => ({ db: null, schema: {} }));
vi.mock("./auth", () => ({ getSession: async () => null }));
vi.mock("./data/billing", () => ({ getBilling: async () => null }));
vi.mock("./impersonation", () => ({ logImpersonation: async () => {} }));

describe("checkCapability (pure)", () => {
  it("allows a role that holds the capability, refuses one that does not, refuses no principal", async () => {
    const { checkCapability, ForbiddenError } = await import("./rbac");
    expect(() => checkCapability({ role: "owner" }, "landing:html")).not.toThrow();
    expect(() => checkCapability({ role: "admin" }, "landing:html")).toThrow(ForbiddenError);
    expect(() => checkCapability(null, "orders:write")).toThrow(ForbiddenError);
    expect(() => checkCapability(undefined, "orders:write")).toThrow(ForbiddenError);
  });
});

/** The body of `function <name>(…) { … }` in `code`, by brace matching (code is comment- and literal-free). */
function functionBody(code: string, name: string): string {
  const start = code.search(new RegExp(`function\\s+${name}\\s*\\(`));
  if (start < 0) return "";
  // The first `{` after the parameter list's `)` — skipping a `{ … }` that is an object type in the
  // return type (`asserts p is { role: Role }`), i.e. one followed directly by another `{`.
  let i = code.indexOf("{", code.indexOf(")", start));
  for (;;) {
    let depth = 0;
    let j = i;
    for (; j < code.length; j++) {
      if (code[j] === "{") depth++;
      else if (code[j] === "}" && --depth === 0) break;
    }
    const after = code.slice(j + 1).trimStart();
    if (after.startsWith("{")) {
      i = code.indexOf("{", j + 1);
      continue;
    }
    return code.slice(i, j + 1);
  }
}

function requireCapabilityPinned(source: string): string[] {
  const code = codeOnly(source);
  const problems: string[] = [];
  const req = functionBody(code, "requireCapability");
  if (!req) return ["requireCapability not found"];
  if (!/\bcheckCapability\s*\(\s*session\s*,\s*cap\s*\)/.test(req)) {
    problems.push("requireCapability does not call checkCapability(session, cap)");
  }
  if (/(?<![\w.])can\s*\(/.test(req)) problems.push("requireCapability runs its own can(...) role check");
  const chk = functionBody(code, "checkCapability");
  if (!chk) problems.push("checkCapability not found");
  else if (!/\bcan\s*\(\s*principal\s*\.\s*role\s*,\s*cap\s*\)/.test(chk)) {
    problems.push("checkCapability does not ask can(principal.role, cap)");
  }
  return problems;
}

describe("requireCapability → checkCapability (source pin)", () => {
  it("the cookie gate delegates its role check to the pure checkCapability", () => {
    const src = readFileSync(join(__dirname, "rbac.ts"), "utf8");
    expect(requireCapabilityPinned(src)).toEqual([]);
  });
});
