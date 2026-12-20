"use server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { schema } from "@tokophi/db";
import { getSession } from "@/lib/auth";
import { requireCapability } from "@/lib/rbac";
import { can } from "@/lib/rbac-policy";
import { withCurrentTenant, withTenant } from "@/lib/tenant";
import { bankTransferNotice, type BankTransferNotice } from "@/lib/bank-readiness";

// The store bank account, read + manual-transfer toggle side. It lives in its own module rather than
// in lib/actions/ledger so the Pengaturan card does not have to pull in the whole payout surface.
//
// The bank-details WRITE stays in lib/actions/ledger.ts (`saveBankAccount`): one writer, so
// Pengaturan → Rekening and Saldo → Rekening can never drift into disagreeing.
export type BankAccount = {
  bankName: string | null;
  bankAccount: string | null;
  bankHolder: string | null;
  transferEnabled: boolean;
};

export async function getBankAccount(): Promise<BankAccount> {
  if (!(await getSession())) {
    return { bankName: null, bankAccount: null, bankHolder: null, transferEnabled: false };
  }
  return withCurrentTenant(async (db, storeId) => {
    const [[s], [pm]] = await Promise.all([
      db
        .select({
          bankName: schema.storeSettings.bankName,
          bankAccount: schema.storeSettings.bankAccount,
          bankHolder: schema.storeSettings.bankHolder,
        })
        .from(schema.storeSettings)
        .where(eq(schema.storeSettings.storeId, storeId))
        .limit(1),
      db
        .select({ enabled: schema.storePaymentMethods.enabled })
        .from(schema.storePaymentMethods)
        .where(
          and(
            eq(schema.storePaymentMethods.storeId, storeId),
            eq(schema.storePaymentMethods.method, "transfer"),
          ),
        )
        .limit(1),
    ]);
    return {
      bankName: s?.bankName ?? null,
      bankAccount: s?.bankAccount ?? null,
      bankHolder: s?.bankHolder ?? null,
      transferEnabled: Boolean(pm?.enabled),
    };
  });
}

/**
 * SOM-1c: toggle whether manual bank transfer (`method='transfer'`) appears on this store's checkout.
 * Refuses enabling while `store_settings.bank_*` is incomplete.
 */
export async function setManualTransferEnabled(
  enabled: boolean,
): Promise<{ ok: boolean; enabled?: boolean; error?: string }> {
  const { storeId } = await requireCapability("settings:write");
  const out = await withTenant(storeId, async (db) => {
    if (enabled) {
      const [s] = await db
        .select({
          bankName: schema.storeSettings.bankName,
          bankAccount: schema.storeSettings.bankAccount,
          bankHolder: schema.storeSettings.bankHolder,
        })
        .from(schema.storeSettings)
        .where(eq(schema.storeSettings.storeId, storeId))
        .limit(1);
      const complete = Boolean(
        s?.bankName?.trim() && s?.bankAccount?.trim() && s?.bankHolder?.trim(),
      );
      if (!complete) {
        return {
          ok: false as const,
          error: "Lengkapi nama bank, nomor rekening, dan nama pemilik terlebih dahulu.",
        };
      }
    }

    const [row] = await db
      .insert(schema.storePaymentMethods)
      .values({ storeId, method: "transfer", enabled })
      .onConflictDoUpdate({
        target: [schema.storePaymentMethods.storeId, schema.storePaymentMethods.method],
        set: { enabled },
      })
      .returning({ enabled: schema.storePaymentMethods.enabled });

    return { ok: true as const, enabled: Boolean(row?.enabled) };
  });

  if (out.ok) {
    revalidatePath("/pengaturan");
    revalidatePath("/");
  }
  return out;
}

/** Dashboard banner when the store has not filled its bank account to accept manual transfers. */
export async function getBankTransferDashboardNotice(): Promise<BankTransferNotice | null> {
  const session = await getSession();
  if (!session) return null;
  const canWriteSettings = can(session.role, "settings:write");
  if (!canWriteSettings) return null;
  return withCurrentTenant(async (db, storeId) => {
    const [s] = await db
      .select({
        bankName: schema.storeSettings.bankName,
        bankAccount: schema.storeSettings.bankAccount,
        bankHolder: schema.storeSettings.bankHolder,
      })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.storeId, storeId))
      .limit(1);
    const bankComplete = Boolean(
      s?.bankName?.trim() && s?.bankAccount?.trim() && s?.bankHolder?.trim(),
    );
    return bankTransferNotice({ canWriteSettings, bankComplete });
  });
}

// The ONE writer of the bank details (moved here from lib/actions/ledger.ts when Saldo was removed,
// 2026-12-20). Declared here, never re-exported: a "use server" module may only export async
// functions it DECLARES — `export { x } from "…"` makes Turbopack reject the whole file at runtime
// while `tsc` passes.
/** The Seller's own bank account — where a buyer's bank transfer lands (and the Transfer method's destination). */
export async function saveBankAccount(input: {
  bankName: string;
  bankAccount: string;
  bankHolder: string;
}): Promise<{ ok: boolean; error?: string }> {
  // `allowSuspended`: this moves no money. Blocking it only stopped a suspended merchant from FIXING
  // where their own money would go — while the read actions a few lines up deliberately stay open,
  // with the comment "a suspended merchant is entitled to look at their own money … that is precisely
  // when they need it".
  const { storeId } = await requireCapability("settings:write", { allowSuspended: true });
  const bankName = input.bankName.trim();
  const bankAccount = input.bankAccount.trim();
  const bankHolder = input.bankHolder.trim();
  if (!bankName || !bankAccount || !bankHolder) {
    return { ok: false, error: "Nama bank, nomor rekening, dan nama pemilik wajib diisi." };
  }

  await withTenant(storeId, async (db) => {
    const [prev] = await db
      .select({
        bankName: schema.storeSettings.bankName,
        bankAccount: schema.storeSettings.bankAccount,
        bankHolder: schema.storeSettings.bankHolder,
      })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.storeId, storeId))
      .limit(1);
    const wasComplete = Boolean(
      prev?.bankName?.trim() && prev?.bankAccount?.trim() && prev?.bankHolder?.trim(),
    );

    await db
      .insert(schema.storeSettings)
      .values({ storeId, bankName, bankAccount, bankHolder })
      .onConflictDoUpdate({
        target: schema.storeSettings.storeId,
        set: { bankName, bankAccount, bankHolder },
      });

    // SOM-1a (ADR 0023): completing a bank account enables bank transfer by default; editing an
    // already-complete account preserves any explicit seller toggle on `store_payment_methods`.
    if (!wasComplete) {
      await db
        .insert(schema.storePaymentMethods)
        .values({ storeId, method: "transfer", enabled: true })
        .onConflictDoUpdate({
          target: [schema.storePaymentMethods.storeId, schema.storePaymentMethods.method],
          set: { enabled: true },
        });
    } else {
      await db
        .insert(schema.storePaymentMethods)
        .values({ storeId, method: "transfer", enabled: true })
        .onConflictDoNothing();
    }
  });
  revalidatePath("/pengaturan");
  return { ok: true };
}
