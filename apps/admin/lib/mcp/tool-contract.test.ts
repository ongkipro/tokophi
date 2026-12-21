import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", async () => ({ db: {}, schema: await import("@tokophi/db/schema") }));

/**
 * The shape every Seller MCP tool must keep (plan §4.2, §5, §6). Iterates `MCP_TOOLS` — a new tool is covered the
 * moment it is registered, with no list to update.
 */
const { MCP_TOOLS, toolResult } = await import("./server");
const { MAX_RESULT_BYTES } = await import("./redact");
const { MCP_READ_SCOPES } = await import("./config");

type Def = {
  type: string;
  shape?: Record<string, z.ZodType>;
  catchall?: z.ZodType;
  innerType?: z.ZodType;
  element?: z.ZodType;
  in?: z.ZodType;
  out?: z.ZodType;
  options?: z.ZodType[];
  left?: z.ZodType;
  right?: z.ZodType;
  keyType?: z.ZodType;
  valueType?: z.ZodType;
  items?: z.ZodType[];
  rest?: z.ZodType;
};
const defOf = (s: z.ZodType) => (s as unknown as { def: Def }).def;

/**
 * Walk an input schema: every accepted key (with its path) and every object node. Covers wrappers
 * (optional/default/nullable/pipe/…), arrays, unions, intersections and tuples — a key hidden in any of them is
 * still seen. A node type this walker does not know FAILS the test instead of being skipped; so does a `record`
 * (it accepts any key) and a `transform` that is not the output side of a `pipe` (it accepts anything).
 */
function walk(
  schema: z.ZodType,
  path = "",
  acc = { keys: [] as string[], objects: [] as Def[], unknown: [] as string[] },
  pipeOut = false,
) {
  const d = defOf(schema);
  const kids: z.ZodType[] = [];
  switch (d.type) {
    case "object":
      acc.objects.push(d);
      for (const [k, v] of Object.entries(d.shape ?? {})) {
        acc.keys.push(`${path}${k}`);
        walk(v, `${path}${k}.`, acc);
      }
      if (d.catchall) kids.push(d.catchall);
      break;
    case "union":
      kids.push(...(d.options ?? []));
      break;
    case "intersection":
      kids.push(d.left!, d.right!);
      break;
    case "tuple":
      kids.push(...(d.items ?? []), ...(d.rest ? [d.rest] : []));
      break;
    case "array":
      kids.push(d.element!);
      break;
    case "pipe":
      walk(d.in!, path, acc);
      walk(d.out!, path, acc, true); // a transform is allowed only here, after validated input
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "readonly":
    case "catch":
    case "nonoptional":
      kids.push(d.innerType!);
      break;
    case "string":
    case "number":
    case "int":
    case "boolean":
    case "enum":
    case "literal":
    case "never":
    case "null":
      break;
    case "transform":
      if (!pipeOut) acc.unknown.push(`${path}<transform outside a pipe>`);
      break;
    default:
      // Includes `record` (arbitrary keys, e.g. store_id) — never allowed in a tool input.
      acc.unknown.push(`${path}<${d.type}>`);
  }
  for (const k of kids) walk(k, path, acc);
  return acc;
}

/** Strict = unknown keys are refused: zod 4 stores `.strict()` as a `never` catchall. */
const isStrict = (o: Def) => o.catchall !== undefined && defOf(o.catchall).type === "never";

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

      it("accepts no tenant- or identity-like input, and every object in it refuses unknown keys", () => {
        const w = walk(tool.inputSchema);
        expect(w.unknown, `${tool.name}: schema nodes this test cannot see into`).toEqual([]);
        for (const k of w.keys) {
          expect(k, `${tool.name} input ${k}`).not.toMatch(/store|tenant|user|owner|grant|account|token|session/i);
        }
        expect(w.objects.length).toBeGreaterThan(0);
        for (const o of w.objects) expect(isStrict(o), `${tool.name}: an object schema is not .strict()`).toBe(true);
      });

      it("has a title and a description a model can choose by", () => {
        expect(tool.title.length).toBeGreaterThan(3);
        expect(tool.description.length).toBeGreaterThan(40);
      });
    });
  }
});

describe("every tool is exercised against real rows", () => {
  it("each MCP_TOOLS name appears in a tools-*.test.ts (whose `call` checks the untrusted note on real output)", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = import.meta.dirname;
    const tests = readdirSync(dir)
      .filter((f) => /^tools-.*\.test\.ts$/.test(f))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    for (const t of MCP_TOOLS) expect(tests, t.name).toContain(`suite("${t.name}"`);
  });
});

describe("the contract walker is proven red", () => {
  it("catches a loose object, a hidden key in a union/record/array, and an unknown node type", () => {
    expect(isStrict(walk(z.object({ number: z.string() })).objects[0])).toBe(false);
    expect(isStrict(walk(z.looseObject({ number: z.string() })).objects[0])).toBe(false);
    expect(isStrict(walk(z.object({ number: z.string() }).strict()).objects[0])).toBe(true);
    const nested = z
      .object({
        q: z.union([z.string(), z.object({ store_id: z.string() }).strict()]).optional(),
        f: z.array(z.object({ tenant: z.string() }).strict()),
      })
      .strict();
    const w = walk(nested);
    expect(w.keys).toEqual(expect.arrayContaining(["q.store_id", "f.tenant"]));
    expect(w.unknown).toEqual([]);
    expect(walk(z.object({ d: z.date() }).strict()).unknown).toEqual(["d.<date>"]);
    expect(walk(z.object({ meta: z.record(z.string(), z.string()) }).strict()).unknown).toEqual(["meta.<record>"]);
    expect(walk(z.object({ f: z.transform((v) => v) }).strict()).unknown).toEqual(["f.<transform outside a pipe>"]);
    expect(walk(z.object({ n: z.string().transform((s) => s.trim()) }).strict()).unknown).toEqual([]);
  });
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
