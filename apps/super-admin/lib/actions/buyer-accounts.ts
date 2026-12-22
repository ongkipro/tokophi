"use server";
import { db } from "@tokophi/db";
import { revalidatePath } from "next/cache";
import { platformGate } from "@/lib/platform-auth";
import { BUYER_ACCOUNT_MIN_RANK } from "@/lib/route-roles";
import { setBuyerSuspended, type SuspendResult } from "@/lib/buyer-accounts";

/** Suspend (reason required, every session revoked) or restore a buyer account. `platformGate` is the boundary. */
export async function setBuyerAccountSuspended(accountId: string, suspended: boolean, reason?: string): Promise<SuspendResult> {
  const gate = await platformGate(BUYER_ACCOUNT_MIN_RANK);
  if (!gate.ok) return gate;
  const r = await setBuyerSuspended(db, accountId, suspended === true, reason, gate.admin.email);
  revalidatePath("/pembeli");
  return r;
}
