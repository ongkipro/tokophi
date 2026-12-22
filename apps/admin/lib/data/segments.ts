import "server-only";
import { schema } from "@tokophi/db";
import { withCurrentTenant } from "@/lib/tenant";
import { asc } from "drizzle-orm";
import type { CustSegment } from "@/lib/types/domain";

// `member_count` and `growth` are NOT read: nothing evaluates a segment, so their only writer is the demo
// seed (a store with 24 customers showed "1.204"). Show them again when `rule` is evaluated.
export async function getSegments(): Promise<CustSegment[]> {
  return withCurrentTenant(async (db) => {
    const rows = await db.select().from(schema.customerSegments).orderBy(asc(schema.customerSegments.name));
    return rows.map((r) => ({ id: r.id, name: r.name, description: r.description ?? "" }));
  });
}
