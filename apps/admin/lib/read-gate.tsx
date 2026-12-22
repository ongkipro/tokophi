import "server-only";
import type { ReactElement } from "react";
import { NoAccess } from "@/components/admin/no-access";
import { getSession } from "@/lib/auth";
import { can, type Capability } from "@/lib/rbac-policy";

export type ReadCapability = Extract<Capability, "orders:read" | "customers:read" | "finance:read">;
const WHAT: Record<ReadCapability, string> = { "orders:read": "Pesanan", "customers:read": "data pelanggan", "finance:read": "Keuangan" };

/** The role half of a page read, before any query. RLS already keeps the store; this keeps the ROLE. */
export async function mayRead(cap: ReadCapability): Promise<boolean> {
  const session = await getSession();
  return !!session && can(session.role, cap);
}

/**
 * First line of a page that shows buyers or money: `const denied = await readGate("finance:read"); if (denied) return denied;`
 * In the PAGE, not in a layout: a layout is not re-run on client navigation, so it is no boundary.
 * `read-gate.test.ts` fails when a page under these routes forgets it.
 */
export async function readGate(cap: ReadCapability): Promise<ReactElement | null> {
  return (await mayRead(cap)) ? null : <NoAccess what={WHAT[cap]} />;
}
