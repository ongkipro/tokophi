import "server-only";
// Affiliate status emails (AFFILIATE-NOTIFY, 2026-12-07): approved, rejected, commission paid.
//
// Sent AFTER the seller's write has committed (the actions schedule this with `after()`), so an email can
// never undo, slow or fail the write. Best effort: no sender configured, no address, or a provider error ⇒
// nothing is sent and the in-app state is the record (the affiliate sees it at affiliate.tokophi.com).
//
// The recipient is the linked affiliate ACCOUNT's email when there is one (the address they sign in with),
// otherwise the email on the affiliate row (typed by the applicant or the seller). Never a guess.
import { db, schema } from "@tokophi/db";
import { IDR, num } from "@tokophi/lib/format";
import { mailConfigured, renderMail, sendMail, type MailMessage } from "@tokophi/lib/mail";
import { and, eq } from "drizzle-orm";
import { affiliateAppUrl } from "@/lib/affiliate-url";

export type AffiliateNotice =
  | { kind: "approved"; affiliateId: string; storeId: string }
  | { kind: "rejected"; affiliateId: string; storeId: string }
  | { kind: "paid"; commissionId: string; storeId: string; note: string | null }
  | { kind: "paidBatch"; affiliateId: string; storeId: string; count: number; totalIdr: number; note: string | null };

type Facts = { to: string | null; name: string; store: string; code: string; amount?: number; count?: number; order?: string; note?: string | null };

/** Build the email for a notice, or null when there is nobody to send it to. Pure — tested directly. */
export function noticeEmail(kind: AffiliateNotice["kind"], f: Facts, appUrl: string | null): MailMessage | null {
  if (!f.to) return null;
  const open = appUrl ? { label: "Buka Affiliate TokoΦ", url: appUrl } : undefined;
  if (kind === "approved") {
    return {
      to: f.to,
      subject: `Pendaftaran affiliate Anda di ${f.store} disetujui`,
      ...renderMail({
        paragraphs: [`Halo ${f.name},`, `${f.store} menyetujui pendaftaran affiliate Anda. Kode Anda: ${f.code}.`, "Link dan kode Anda sudah bisa dibagikan. Komisi dihitung otomatis dari pesanan yang memakai kode atau link Anda."],
        action: open,
      }),
    };
  }
  if (kind === "rejected") {
    return {
      to: f.to,
      subject: `Pendaftaran affiliate Anda di ${f.store} belum disetujui`,
      ...renderMail({
        paragraphs: [`Halo ${f.name},`, `${f.store} belum menyetujui pendaftaran affiliate Anda saat ini.`, "Untuk informasi lebih lanjut, hubungi toko tersebut langsung."],
        action: open,
      }),
    };
  }
  if (kind === "paidBatch") {
    return {
      to: f.to,
      subject: `Komisi ${IDR(f.amount ?? 0)} (${num(f.count ?? 0)} pesanan) dari ${f.store} sudah dibayar`,
      ...renderMail({
        paragraphs: [
          `Halo ${f.name},`,
          `${f.store} menandai ${num(f.count ?? 0)} komisi Anda dengan total ${IDR(f.amount ?? 0)} sudah dibayar.`,
          ...(f.note ? [`Catatan dari toko: ${f.note}`] : []),
          "Cek mutasi rekening Anda. Jika dana belum masuk, hubungi toko tersebut langsung.",
        ],
        action: open,
      }),
    };
  }
  return {
    to: f.to,
    subject: `Komisi ${IDR(f.amount ?? 0)} dari ${f.store} sudah dibayar`,
    ...renderMail({
      paragraphs: [
        `Halo ${f.name},`,
        `${f.store} menandai komisi Anda sebesar ${IDR(f.amount ?? 0)}${f.order ? ` (pesanan ${f.order})` : ""} sudah dibayar.`,
        ...(f.note ? [`Catatan dari toko: ${f.note}`] : []),
        "Cek mutasi rekening Anda. Jika dana belum masuk, hubungi toko tersebut langsung.",
      ],
      action: open,
    }),
  };
}

/** Look up who and what, then send. Never throws. */
export async function notifyAffiliate(n: AffiliateNotice): Promise<void> {
  if (!mailConfigured()) return;
  try {
    const a = schema.affiliates;
    const facts: Facts | null =
      n.kind === "paid"
        ? await (async () => {
            const c = schema.affiliateCommissions;
            const [r] = await db
              .select({ rowEmail: a.email, accEmail: schema.affiliateAccounts.email, name: a.name, code: a.code, store: schema.stores.name, amount: c.commissionIdr, order: schema.orders.number })
              .from(c)
              .innerJoin(a, and(eq(a.id, c.affiliateId), eq(a.storeId, n.storeId)))
              .innerJoin(schema.stores, eq(schema.stores.id, n.storeId))
              .leftJoin(schema.orders, and(eq(schema.orders.id, c.orderId), eq(schema.orders.storeId, n.storeId)))
              .leftJoin(schema.affiliateAccounts, eq(schema.affiliateAccounts.id, a.accountId))
              .where(and(eq(c.id, n.commissionId), eq(c.storeId, n.storeId), eq(c.status, "dibayar")))
              .limit(1);
            return r ? { to: r.accEmail ?? r.rowEmail, name: r.name, store: r.store, code: r.code, amount: r.amount, order: r.order ?? undefined, note: n.note } : null;
          })()
        : n.kind === "paidBatch"
          ? await (async () => {
              const [r] = await db
                .select({ rowEmail: a.email, accEmail: schema.affiliateAccounts.email, name: a.name, code: a.code, store: schema.stores.name })
                .from(a)
                .innerJoin(schema.stores, eq(schema.stores.id, n.storeId))
                .leftJoin(schema.affiliateAccounts, eq(schema.affiliateAccounts.id, a.accountId))
                .where(and(eq(a.id, n.affiliateId), eq(a.storeId, n.storeId)))
                .limit(1);
              return r ? { to: r.accEmail ?? r.rowEmail, name: r.name, store: r.store, code: r.code, amount: n.totalIdr, count: n.count, note: n.note } : null;
            })()
          : await (async () => {
              const [r] = await db
                .select({ rowEmail: a.email, accEmail: schema.affiliateAccounts.email, name: a.name, code: a.code, store: schema.stores.name, status: a.status })
                .from(a)
                .innerJoin(schema.stores, eq(schema.stores.id, n.storeId))
                .leftJoin(schema.affiliateAccounts, eq(schema.affiliateAccounts.id, a.accountId))
                .where(and(eq(a.id, n.affiliateId), eq(a.storeId, n.storeId)))
                .limit(1);
              // Re-read the status: only announce what the row actually says now.
              const want = n.kind === "approved" ? "aktif" : "ditolak";
              return r && r.status === want ? { to: r.accEmail ?? r.rowEmail, name: r.name, store: r.store, code: r.code } : null;
            })();
    const msg = facts ? noticeEmail(n.kind, facts, affiliateAppUrl()) : null;
    if (!msg) return;
    const res = await sendMail(msg);
    if (!res.ok) console.error(`[affiliate-notify] ${n.kind} not sent: ${res.reason}`);
  } catch (e) {
    console.error("[affiliate-notify] failed", e instanceof Error ? e.message : e);
  }
}
