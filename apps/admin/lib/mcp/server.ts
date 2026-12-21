import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { can } from "@/lib/rbac-policy";
import { ForbiddenError } from "@/lib/rbac";
import type { Tx } from "@/lib/tenant";
import type { McpScope } from "./config";
import { McpScopeError, mcpGate } from "./gate";
import type { McpPrincipal } from "./principal-rule";

/**
 * One Seller MCP tool. A tool never sees a store id from its input: it gets the tenant transaction and the
 * principal, both derived from the token (plan §4.2). The tool-contract test (MCP-5) pins every tool's shape.
 */
export type McpTool = {
  name: string;
  title: string;
  description: string;
  /** The capability AND the OAuth scope the call needs (scopes are capability names). */
  capability: McpScope;
  inputSchema: z.ZodObject;
  run: (args: Record<string, unknown>, tx: Tx, principal: McpPrincipal) => Promise<unknown>;
};

/** Phase-1 tools land in MCP-5. Empty until then: the endpoint authenticates and answers, and exposes nothing. */
export const MCP_TOOLS: readonly McpTool[] = [];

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
          const out = await mcpGate(principal, tool.capability, (tx) => tool.run(args, tx, principal));
          return {
            content: [{ type: "text" as const, text: toJsonText(out) }],
          };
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
