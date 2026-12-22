"use server";
import { schema } from "@tokophi/db";
import { mailConfigured } from "@tokophi/lib/mail";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { requireCapability } from "@/lib/rbac";
import { withCurrentTenant, withTenant } from "@/lib/tenant";

// Pengaturan → Notifikasi → "Email status pesanan ke pembeli" (0149). `available` = this server can send email.
export async function getBuyerEmailSetting(): Promise<{ enabled: boolean; available: boolean }> {
  if (!(await getSession())) return { enabled: false, available: false };
  const [s] = await withCurrentTenant((db) => db.select({ enabled: schema.storeSettings.buyerEmailEnabled }).from(schema.storeSettings).limit(1));
  return { enabled: s?.enabled ?? false, available: mailConfigured() };
}

export async function setBuyerEmailEnabled(enabled: boolean): Promise<{ ok: boolean; error?: string }> {
  const { storeId } = await requireCapability("settings:write");
  const value = enabled === true;
  // The checkout promises these emails while the switch is on, so it cannot go on where nothing can be sent.
  if (value && !mailConfigured()) return { ok: false, error: "Pengiriman email sedang tidak tersedia. Coba lagi nanti." };
  await withTenant(storeId, (db) =>
    db.insert(schema.storeSettings).values({ storeId, buyerEmailEnabled: value }).onConflictDoUpdate({ target: schema.storeSettings.storeId, set: { buyerEmailEnabled: value } }),
  );
  revalidatePath("/pengaturan");
  return { ok: true };
}
