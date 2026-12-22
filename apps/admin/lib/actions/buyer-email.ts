"use server";
import { schema } from "@tokophi/db";
import { rateLimit } from "@tokophi/lib/cache";
import { mailConfigured, sendMail } from "@tokophi/lib/mail";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { systemDomainFor } from "@/lib/data/domain";
import { sampleOrderEmail } from "@/lib/order-email";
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

/** Send one sample to the person at the keyboard: the operator under impersonation, never the merchant. */
export async function sendBuyerEmailSample(): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  const { storeId, email, imp } = await requireCapability("settings:write");
  const to = imp?.operatorEmail ?? email;
  if (!mailConfigured()) return { ok: false, error: "Pengiriman email sedang tidak tersedia. Coba lagi nanti." };
  if (!rateLimit(`mail-sample:${storeId}`, 5, 3_600_000).ok) return { ok: false, error: "Batas 5 email contoh per jam tercapai. Coba lagi nanti." };
  const d = schema.storeDomains;
  // Same host rule as `drainOrderEmails`: the active primary domain, else the TokoΦ one.
  const [s] = await withTenant(storeId, (db) =>
    db.select({ name: schema.stores.name, slug: schema.stores.slug, host: d.host }).from(schema.stores)
      .leftJoin(d, and(eq(d.storeId, schema.stores.id), eq(d.status, "active"), eq(d.isPrimary, true)))
      .where(eq(schema.stores.id, storeId)).limit(1),
  );
  if (!s) return { ok: false, error: "Toko tidak ditemukan." };
  const r = await sendMail(sampleOrderEmail({ to, store: s.name, storeUrl: `https://${s.host ?? systemDomainFor(s.slug)}` }));
  return r.ok ? { ok: true, to } : { ok: false, error: "Email contoh gagal dikirim. Coba lagi nanti." };
}
