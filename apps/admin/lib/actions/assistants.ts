"use server";
import { dateShort, timeAgo } from "@tokophi/lib/format";
import { getSession } from "@/lib/auth";
import { disconnectAssistant, listAssistants } from "@/lib/mcp/assistants-store";
import { MCP_SCOPE_LABEL, mcpIssuer, mcpResource, mcpStoreOpen, type McpScope } from "@/lib/mcp/config";
import { can } from "@/lib/rbac-policy";
import { requireCapability } from "@/lib/rbac";
import { isUuid } from "@/lib/uuid";

export type AssistantRow = { id: string; client: string; person: string | null; access: string; connected: string; lastUsed: string };

/** Null = this person may not see the list, or the feature is off. */
export async function getAssistants(): Promise<AssistantRow[] | null> {
  const me = await getSession();
  const issuer = mcpIssuer();
  if (!me || !issuer || !can(me.role, "mcp:connect") || !mcpStoreOpen(me.storeId)) return null;
  return (await listAssistants(me, mcpResource(issuer))).map((g) => ({
    id: g.id,
    client: g.client,
    person: g.userId === me.userId ? null : g.person || g.email,
    access: g.scopes.map((s) => MCP_SCOPE_LABEL[s as McpScope]?.title ?? s).join(" · "),
    connected: dateShort(g.createdAt.getTime()),
    lastUsed: g.lastUsedAt ? `Dipakai ${timeAgo((Date.now() - g.lastUsedAt.getTime()) / 60_000)}` : "Belum pernah dipakai",
  }));
}

export async function endAssistant(id: string): Promise<{ ok: boolean; error?: string }> {
  const me = await requireCapability("mcp:connect");
  if (me.imp) return { ok: false, error: "Asisten AI hanya bisa diputus oleh Seller sendiri, bukan dari mode Super Admin." };
  if (!isUuid(id) || !(await disconnectAssistant(me, id))) return { ok: false, error: "Koneksi ini sudah berakhir." };
  return { ok: true };
}
