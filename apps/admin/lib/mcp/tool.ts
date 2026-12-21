import type { z } from "zod";
import type { Tx } from "@/lib/tenant";
import type { McpScope } from "./config";
import type { McpPrincipal } from "./principal-rule";

/**
 * One Seller MCP tool. A tool never sees a store id from its input: it gets the tenant transaction and the
 * principal, both derived from the token (plan §4.2). `tool-contract.test.ts` pins every tool's shape.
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
