import "server-only";
import { db, schema } from "@tokophi/db";
import { desc, eq, sql } from "drizzle-orm";
import { DEFAULT_SHIPPING_PROVIDER, type ShippingProvider } from "@tokophi/lib/provider-config";

// Signup code reads (SOM-9 / ADR 0020). OWNER pool (`signup_codes` has RLS with no policy).

export type SignupCodeRow = {
  code: string;
  provider: ShippingProvider;
  /** ADR 0020 — IDR off a store's first paid subscription invoice (0 = no discount). */
  discountIdr: number;
  active: boolean;
  note: string | null;
  createdBy: string | null;
  createdAt: Date;
  /** DERIVED from `stores.signup_code` — never a counter that can drift. */
  used: number;
};

/** Every signup code, newest first, with its usage count (`signup_codes` has RLS with no policy: owner pool only). */
export async function listSignupCodes(): Promise<SignupCodeRow[]> {
  const rows = await db
    .select({
      code: schema.signupCodes.code,
      discountIdr: schema.signupCodes.discountFirstInvoiceIdr,
      active: schema.signupCodes.active,
      note: schema.signupCodes.note,
      createdBy: schema.platformAdmins.email,
      createdAt: schema.signupCodes.createdAt,
      used: sql<number>`(select count(*)::int from stores s where s.signup_code = "signup_codes"."code")`,
    })
    .from(schema.signupCodes)
    .leftJoin(schema.platformAdmins, eq(schema.platformAdmins.id, schema.signupCodes.createdBy))
    .orderBy(desc(schema.signupCodes.createdAt));
  return rows.map((r) => ({
    ...r,
    provider: DEFAULT_SHIPPING_PROVIDER,
    createdAt: new Date(r.createdAt),
    used: Number(r.used),
    discountIdr: Number(r.discountIdr),
  }));
}
