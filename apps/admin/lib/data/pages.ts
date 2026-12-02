import "server-only";
import { schema } from "@tokophi/db";
import { withCurrentTenant } from "@/lib/tenant";
import { desc, eq, getTableColumns } from "drizzle-orm";
import type { CmsPage } from "@/lib/types/domain";

// ⚠️ THE REAL CLOCK. This was `ADMIN_TODAY = 2026-06-30`, the seed's frame, so anything created or
// touched after the seed was written rendered a NEGATIVE age. The seed may be anchored; the app is not.

const { id, title, handle, body, status, seoTitle, seoDesc, updatedAt } = getTableColumns(schema.pages);
const fields = { id, title, handle, body, status, seoTitle, seoDesc, updatedAt };

function toPage(r: Pick<typeof schema.pages.$inferSelect, keyof typeof fields>): CmsPage {
  return {
    id: r.id,
    title: r.title,
    handle: r.handle,
    body: r.body ?? "",
    published: r.status === "terbit",
    seoTitle: r.seoTitle ?? "",
    seoDesc: r.seoDesc ?? "",
    updatedDaysAgo: Math.round((Date.now() - r.updatedAt.getTime()) / 86_400_000),
  };
}

export async function getPages(): Promise<CmsPage[]> {
  return withCurrentTenant(async (db) => {
    const rows = await db.select(fields).from(schema.pages).orderBy(desc(schema.pages.updatedAt));
    return rows.map(toPage);
  });
}

export async function getPage(id: string): Promise<CmsPage | null> {
  return withCurrentTenant(async (db) => {
    const rows = await db.select(fields).from(schema.pages).where(eq(schema.pages.id, id)).limit(1);
    return rows[0] ? toPage(rows[0]) : null;
  });
}
