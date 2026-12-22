"use server";
import { schema } from "@tokophi/db";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireCapability } from "@/lib/rbac";
import { parseSegmentRule, segmentRuleError, type SegmentRule } from "@/lib/segment-rule";
import { withTenant } from "@/lib/tenant";
import { isUuid } from "@tokophi/lib/uuid";

/** Create (no id) or update a segment. `rule` null = a note without members. */
export async function saveSegment(input: { id?: string; name: string; description: string; rule: SegmentRule | null }): Promise<{ ok: boolean; error?: string }> {
  const { storeId } = await requireCapability("crm:write");
  if (input.id && !isUuid(input.id)) return { ok: false, error: "Segmen tidak ditemukan. Muat ulang halaman." };
  const name = input.name.trim().slice(0, 80);
  if (!name) return { ok: false, error: "Nama segmen wajib diisi." };
  const rule = parseSegmentRule(input.rule);
  const bad = segmentRuleError(rule);
  if (bad) return { ok: false, error: bad };
  const values = { name, description: input.description.trim().slice(0, 500) || null, rule };
  const s = schema.customerSegments;
  const rows = await withTenant(storeId, (db) =>
    input.id
      ? db.update(s).set(values).where(and(eq(s.id, input.id), eq(s.storeId, storeId))).returning({ id: s.id })
      : db.insert(s).values({ storeId, ...values }).returning({ id: s.id }),
  );
  if (!rows.length) return { ok: false, error: "Segmen tidak ditemukan. Muat ulang halaman." };
  revalidatePath("/pelanggan/segmen");
  return { ok: true };
}

export async function deleteSegment(id: string): Promise<void> {
  const { storeId: sid } = await requireCapability("crm:write");
  if (!isUuid(id)) return;
  await withTenant(sid, (db) => db.delete(schema.customerSegments).where(eq(schema.customerSegments.id, id)));
  revalidatePath("/pelanggan/segmen");
}
