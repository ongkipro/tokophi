import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({ db: {}, schema: await import("@tokophi/db/schema") }));

/**
 * The shape every Seller MCP tool must keep (plan §4.2, §5, §6). Iterates `MCP_TOOLS` — a new tool is covered the
 * moment it is registered, with no list to update.
 */
const { MCP_TOOLS, toolResult } = await import("./server");
const { MAX_RESULT_BYTES, UNTRUSTED_NOTE } = await import("./redact");
const { MCP_READ_SCOPES } = await import("./config");

/** Every key an input schema accepts, at any depth. */
function keysOf(schema: z.ZodType, path = ""): string[] {
  const def = (schema as unknown as { def: { type: string; shape?: Record<string, z.ZodType>; innerType?: z.ZodType; element?: z.ZodType; in?: z.ZodType; out?: z.ZodType } }).def;
  if (def.type === "object") {
    return Object.entries(def.shape ?? {}).flatMap(([k, v]) => [`${path}${k}`, ...keysOf(v, `${path}${k}.`)]);
  }
  const inner = def.innerType ?? def.element ?? def.in;
  return inner ? keysOf(inner, path) : [];
}

describe("Seller MCP tool contract", () => {
  it("there are tools, with unique tokophi_ names", () => {
    expect(MCP_TOOLS.length).toBeGreaterThan(0);
    const names = MCP_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^tokophi_[a-z_]+$/);
  });

  for (const tool of MCP_TOOLS) {
    describe(tool.name, () => {
      it("needs a READ scope that a grant can hold (phase 1 is read-only)", () => {
        expect(MCP_READ_SCOPES).toContain(tool.capability);
        expect(tool.capability.endsWith(":read")).toBe(true);
      });

      it("accepts no tenant- or identity-like input, and refuses unknown keys", () => {
        for (const k of keysOf(tool.inputSchema)) {
          expect(k, `${tool.name} input ${k}`).not.toMatch(/store|tenant|user|owner|grant|account|token|session/i);
        }
        expect(tool.inputSchema.safeParse({ store_id: "00000000-0000-0000-0000-000000000000" }).success).toBe(false);
      });

      it("says how to read `untrusted` whenever it can return one", () => {
        if (/\buntrusted\b/.test(tool.run.toString())) expect(tool.description).toContain(UNTRUSTED_NOTE);
      });

      it("has a title and a description a model can choose by", () => {
        expect(tool.title.length).toBeGreaterThan(3);
        expect(tool.description.length).toBeGreaterThan(40);
      });
    });
  }
});

describe("toolResult — the 32 KB ceiling", () => {
  it("passes a result at the ceiling and refuses one byte over, whole", () => {
    const at = { s: "x".repeat(MAX_RESULT_BYTES - 8) }; // {"s":"…"} = 8 bytes of framing
    expect(Buffer.byteLength(JSON.stringify(at))).toBe(MAX_RESULT_BYTES);
    expect(toolResult(at).isError).toBeUndefined();
    const over = toolResult({ s: "x".repeat(MAX_RESULT_BYTES - 7) });
    expect(over.isError).toBe(true);
    expect(over.content[0].text).not.toContain("xxx");
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect(toolResult({ s: "€".repeat(12_000) }).isError).toBe(true); // 12 000 chars, 36 000 bytes
  });
});
