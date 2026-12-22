import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import { can } from "@/lib/rbac-policy";
import { ForbiddenError } from "@/lib/rbac";
import { McpScopeError, mcpGate } from "./gate";
import type { McpPrincipal } from "./principal-rule";
import { MAX_RESULT_BYTES } from "./redact";
import type { McpTool } from "./tool";
import { CATALOG_TOOLS } from "./tools/catalog";
import { CUSTOMER_TOOLS } from "./tools/customers";
import { ORDER_TOOLS } from "./tools/orders";
import { REPORT_TOOLS } from "./tools/reports";
import { SUPPORT_TOOLS } from "./tools/support";

export type { McpTool } from "./tool";

/** Every tool the endpoint offers (plan §5.1). Each is pinned by `tool-contract.test.ts`. */
export const MCP_TOOLS: readonly McpTool[] = [
  ...ORDER_TOOLS,
  ...CATALOG_TOOLS,
  ...CUSTOMER_TOOLS,
  ...REPORT_TOOLS,
  ...SUPPORT_TOOLS,
];

/** May this connection call the tool? Role AND grant scope — the same two checks `mcpGate` repeats at call time. */
export function toolVisible(principal: McpPrincipal, tool: McpTool): boolean {
  return can(principal.role, tool.capability) && principal.scopes.includes(tool.capability);
}

const SERVER_INFO = { name: "tokophi-seller", version: "1.0.0" };

/**
 * A tool result as JSON text. Money columns are `bigint` (IDR), which `JSON.stringify` refuses: a safe-integer
 * bigint becomes a number, anything larger a string (never silently rounded). `undefined` becomes `null`.
 */
export function toJsonText(value: unknown): string {
  const safe = (v: bigint) => v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER);
  return JSON.stringify(value ?? null, (_k, v) => (typeof v === "bigint" ? (safe(v) ? Number(v) : v.toString()) : v));
}

/**
 * A tool's value as the MCP result. Over `MAX_RESULT_BYTES` (UTF-8) it is refused WHOLE — never truncated into
 * invalid or misleading JSON — with a sentence the model can act on.
 */
export function toolResult(out: unknown): { isError?: true; content: { type: "text"; text: string }[] } {
  const text = toJsonText(out);
  if (Buffer.byteLength(text, "utf8") > MAX_RESULT_BYTES) {
    return { isError: true, content: [{ type: "text", text: "Hasil terlalu besar. Persempit filter atau kurangi `limit`." }] };
  }
  return { content: [{ type: "text", text }] };
}

/**
 * A fresh server for ONE request (stateless; plan §3). Only the tools this principal may call are registered, so a
 * model never sees a tool it would be refused; each handler still runs behind `mcpGate`, so a hidden tool reached
 * anyway is refused the same way. A refusal is a tool error the model can read; anything else is logged and
 * answered with one generic sentence (no internal text reaches the client).
 */
export function buildMcpServer(principal: McpPrincipal, tools: readonly McpTool[] = MCP_TOOLS): McpServer {
  const server = new McpServer(SERVER_INFO, { capabilities: { tools: {} } });
  for (const tool of tools) {
    if (!toolVisible(principal, tool)) continue;
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async (args: Record<string, unknown>) => {
        try {
          return toolResult(await mcpGate(principal, tool.capability, (tx) => tool.run(args, tx, principal)));
        } catch (e) {
          if (e instanceof ForbiddenError || e instanceof McpScopeError) {
            return {
              isError: true,
              content: [{ type: "text" as const, text: e.message }],
            };
          }
          console.error(`[mcp] tool ${tool.name} failed (grant ${principal.grantId}):`, e);
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Terjadi kesalahan di TokoΦ. Coba lagi sebentar lagi.",
              },
            ],
          };
        }
      },
    );
  }
  return server;
}
