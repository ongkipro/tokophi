import "server-only";
// Order emails to buyers (0149, ORDER-EMAIL): the text, and the sender that drains `order_emails`.
//
// ⚠️ Anyone can place an order with someone else's address, so an email carries NOTHING the shopper typed: no name,
// no street, no note. Items, amounts and the seller's own account come from the store's data.
// ⚠️ Cross-tenant by necessity (a cron drains every store on the owner connection): rows are addressed by primary key
// and joined on both order id and store id.
import { db as rootDb } from "@tokophi/db";
import { courierName } from "@tokophi/lib/couriers";
import { IDR, num } from "@tokophi/lib/format";
import { mailConfigured, renderMail, sendMail, type MailMessage, type MailResult } from "@tokophi/lib/mail";
import { sql, type SQL } from "drizzle-orm";
import { systemDomainFor } from "@/lib/data/domain";
import type { OrderEmailKind } from "./order-email-queue";

type Exec = { execute(q: SQL): Promise<unknown> };

export type OrderFacts = {
  kind: OrderEmailKind;
  to: string;
  store: string;
  storeUrl: string;
  number: string;
  status: string;
  financialStatus: string;
  /** What the buyer pays, payment fee included. */
  totalIdr: number;
  method: string | null;
  transfer: { bank: string; account: string; holder: string } | null;
  payBefore: Date | null;
  courier: string | null;
  awb: string | null;
  items: { title: string; qty: number }[];
};

const deadline = (d: Date) =>
  `${new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d)} WIB`;

/** Is the fact this email announces still true? A cancelled order must not be followed by "pesanan diterima". */
export function stillTrue(f: Pick<OrderFacts, "kind" | "status" | "financialStatus">): boolean {
  if (f.kind === "batal") return f.status === "batal";
  if (f.status === "batal" || f.status === "retur") return false;
  if (f.kind === "dibayar") return f.financialStatus === "dibayar";
  if (f.kind === "dikirim") return f.status === "dikirim" || f.status === "selesai";
  return true;
}

/** Pure: facts in, message out. */
export function orderEmail(f: OrderFacts): MailMessage {
  const paid = f.financialStatus === "dibayar";
  const total = IDR(f.totalIdr);
  const shown = f.items.slice(0, 10).map((i): [string, string] => [i.title, `${num(i.qty)} pcs`]);
  const more = f.items.length - shown.length;
  const rows: [string, string][] = [["Nomor pesanan", f.number], ...shown, ...(more > 0 ? ([["Barang lain", `${num(more)} macam`]] as [string, string][]) : [])];
  const sum: [string, string] = [f.method === "cod" && !paid ? "Bayar di tempat" : "Total", total];

  let subject: string;
  let paragraphs: string[];
  if (f.kind === "diterima") {
    subject = `Pesanan ${f.number} diterima ${f.store}`;
    rows.push(sum);
    if (paid) paragraphs = [`${f.store} sudah menerima pesanan dan pembayaran Anda.`];
    else if (f.method === "cod") paragraphs = [`${f.store} sudah menerima pesanan Anda. Siapkan ${total} untuk dibayar tunai ke kurir saat paket tiba.`];
    else if (f.method === "transfer" && f.transfer) {
      paragraphs = [`${f.store} sudah menerima pesanan Anda. Transfer sesuai rincian di bawah agar pesanan diproses.`];
      rows.push(["Bank", f.transfer.bank], ["Nomor rekening", f.transfer.account], ["Atas nama", f.transfer.holder]);
      if (f.payBefore) rows.push(["Batas transfer", deadline(f.payBefore)]);
    } else paragraphs = [`${f.store} sudah menerima pesanan Anda. Selesaikan pembayaran di halaman pesanan yang terbuka setelah checkout.`];
  } else if (f.kind === "dibayar") {
    subject = `Pembayaran pesanan ${f.number} diterima`;
    paragraphs = [`${f.store} sudah menerima pembayaran Anda. Pesanan sedang disiapkan.`];
    rows.push(sum);
  } else if (f.kind === "dikirim") {
    subject = `Pesanan ${f.number} sedang dikirim`;
    paragraphs = [
      `Paket dari ${f.store} sudah dibawa kurir.${f.awb ? " Lacak dengan nomor resi di situs atau aplikasi kurir." : ""}`,
      ...(f.method === "cod" && !paid ? [`Siapkan ${total} untuk dibayar tunai ke kurir.`] : []),
    ];
    if (f.courier) rows.push(["Kurir", courierName(f.courier)]);
    if (f.awb) rows.push(["Nomor resi", f.awb]);
    rows.push(sum);
  } else {
    subject = `Pesanan ${f.number} dibatalkan`;
    paragraphs = [
      `Pesanan Anda di ${f.store} dibatalkan.`,
      paid ? "Pembayaran Anda sudah diterima toko. Hubungi toko untuk pengembalian dana." : "Jika pesanan ini belum dibayar, jangan transfer lagi.",
    ];
    rows.push(["Total", total]);
  }
  const heading = { diterima: "Pesanan diterima", dibayar: "Pembayaran diterima", dikirim: "Pesanan sedang dikirim", batal: "Pesanan dibatalkan" }[f.kind];
  return {
    to: f.to,
    fromName: `${f.store} via TokoΦ`,
    subject,
    ...renderMail({
      brand: f.store,
      heading,
      paragraphs,
      rows,
      action: { label: "Hubungi toko", url: `${f.storeUrl}/kontak` },
      footer: `Email otomatis dari TokoΦ untuk pesanan di ${f.store}. Jangan membalas email ini. Merasa tidak memesan? Abaikan email ini.`,
    }),
  };
}

/** The email a seller sends to THEMSELVES to see what buyers get, and to check that sending works. */
export function sampleOrderEmail(p: { to: string; store: string; storeUrl: string }): MailMessage {
  const m = orderEmail({
    ...p, kind: "dikirim", number: "CONTOH-1", status: "dikirim", financialStatus: "dibayar", totalIdr: 125_000, method: "transfer",
    transfer: null, payBefore: null, courier: "jne", awb: "CONTOH123456", items: [{ title: "Contoh barang", qty: 1 }],
  });
  return { ...m, subject: `[Contoh] ${m.subject}` };
}

const BATCH = 10;
const MAX_ATTEMPTS = 5;
/** New-order emails one address may receive in 24 hours, over all stores. */
export const PER_ADDRESS_PER_DAY = 10;

type Claimed = {
  id: string;
  attempts: number;
  kind: OrderEmailKind;
  stale: boolean;
  to: string | null;
  enabled: boolean;
  recent: number;
  store: string;
  slug: string;
  host: string | null;
  number: string;
  status: string;
  financial_status: string;
  total: string;
  method: string | null;
  transfer: OrderFacts["transfer"];
  pay_before: string | Date | null;
  courier: string | null;
  awb: string | null;
  items: { title: string; qty: number }[] | null;
};

/**
 * Send what is due. A row is claimed by moving its clock forward BEFORE the call, so an overlapping tick skips it and a
 * crash retries it later. That is at-least-once: a crash between "accepted" and the write can repeat one email.
 * A temporary refusal (quota, outage) ends the tick: the mail quota is shared with the password-reset emails.
 */
export async function drainOrderEmails(
  db: Exec = rootDb as unknown as Exec,
  send: (m: MailMessage) => Promise<MailResult> = (m) => sendMail(m),
): Promise<{ sent: number; failed: number; skipped: number }> {
  const out = { sent: 0, failed: 0, skipped: 0 };
  if (!mailConfigured()) return out;
  for (let i = 0; i < BATCH; i++) {
    const [row] = (await db.execute(sql`
      with due as (
        select id from order_emails
         where status = 'antre' and next_attempt_at <= now()
         order by next_attempt_at limit 1 for update skip locked
      ), claimed as (
        update order_emails e
           set attempts = e.attempts + 1, next_attempt_at = now() + least(power(4, e.attempts), 64) * interval '5 minutes'
          from due where e.id = due.id
        returning e.*
      )
      select e.id, e.attempts, e.kind, e.created_at < now() - interval '24 hours' as stale,
             o.buyer_email as "to", s.buyer_email_enabled as enabled,
             (select count(*)::int from order_emails x join orders y on y.id = x.order_id
               where y.buyer_email = o.buyer_email and x.kind = 'diterima' and x.sent_at > now() - interval '24 hours') as recent,
             st.name as store, st.slug,
             (select d.host from store_domains d where d.store_id = st.id and d.status = 'active' and d.is_primary limit 1) as host,
             o.number, o.status::text as status, o.financial_status::text as financial_status,
             coalesce(nullif(p.total, 0), nullif(p.amount_idr, 0), o.total_idr) as total,
             p.method::text as method, p.transfer_destination as transfer, p.expires_at as pay_before,
             o.courier, o.awb,
             (select json_agg(json_build_object('title', l.title, 'qty', l.qty)) from order_line_items l where l.order_id = o.id) as items
        from claimed e
        join orders o on o.id = e.order_id and o.store_id = e.store_id
        join stores st on st.id = e.store_id
        join store_settings s on s.store_id = e.store_id
        left join lateral (
          select * from payments p where p.order_id = o.id and p.store_id = o.store_id
           order by p.paid_at desc nulls last, p.id desc limit 1) p on true`)) as unknown as Claimed[];
    if (!row) return out;
    const f: OrderFacts = {
      kind: row.kind, to: row.to ?? "", store: row.store, storeUrl: `https://${row.host ?? systemDomainFor(row.slug)}`,
      number: row.number, status: row.status, financialStatus: row.financial_status, totalIdr: Number(row.total),
      method: row.method, transfer: row.transfer, payBefore: row.pay_before ? new Date(row.pay_before) : null,
      courier: row.courier, awb: row.awb, items: row.items ?? [],
    };
    const mark = (status: "terkirim" | "gagal" | "dilewati") =>
      db.execute(sql`update order_emails set status = ${status}, sent_at = ${status === "terkirim" ? sql`now()` : sql`null`} where id = ${row.id}`);
    if (row.stale || !row.enabled || !f.to || !stillTrue(f) || (row.kind === "diterima" && row.recent >= PER_ADDRESS_PER_DAY)) {
      await mark("dilewati");
      out.skipped++;
      continue;
    }
    const r = await send(orderEmail(f));
    if (r.ok) {
      await mark("terkirim");
      out.sent++;
      continue;
    }
    out.failed++;
    const retry = r.reason === "provider" && r.retry;
    if (!retry || row.attempts >= MAX_ATTEMPTS) await mark("gagal");
    // Ids and the reason only: never the address or the text.
    console.error(`[order-email] order=${row.number} kind=${row.kind} attempt=${row.attempts} not sent: ${r.reason}${retry ? " (retry)" : ""}`);
    if (retry) return out;
  }
  return out;
}
