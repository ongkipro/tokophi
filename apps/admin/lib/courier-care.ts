import "server-only";
import { and, desc, eq, ilike, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { schema } from "@tokophi/db";
import { openFailureMessage, openStoreMengantar } from "@tokophi/db/mengantar-account";
import { cacheGet, cacheSet } from "@tokophi/lib/cache";
import { COURIER_TICKET_CATEGORIES, COURIER_TICKET_TYPES, TICKET_MESSAGE, TICKET_PHOTO_MAX_BYTES, TICKET_PHOTOS_MAX, ticketRefusal, ticketTypesFor, type CourierTicket, type CourierTicketDetail, type CourierTicketType } from "@tokophi/lib/courier-ticket";
import { likeContains } from "@tokophi/lib/like";
import { MengantarNotWhitelistedError, MengantarOutcomeUnknownError, mgTrackByOrderId, type MgCallOptions, type MgProof, type MgResult } from "@tokophi/lib/mengantar";
import { mgCreateTicket, mgRepliedTicketCount, mgReplyTicket, mgTicketDetail, mgTickets, mgUploadTicketPhoto } from "@tokophi/lib/mengantar-ticket";
import { withTenant } from "@/lib/tenant";
import type { OrderStatus } from "@/lib/types/domain";

// Proof of delivery + courier tickets for the Seller. Everything is read LIVE from the store's own Mengantar account:
// TokoΦ keeps no copy, so there is nothing to sync and nothing to go stale.
// The waybill always comes from OUR order row (read under the tenant), never from the browser.
// A suspended store keeps this open, like tracking: its parcels are still on the road.

export type CareOptions = Omit<MgCallOptions, "cfg">;
type Failed = { ok: false; error: string; code?: string };
const FAILED = "Mengantar sedang tidak bisa dihubungi. Coba lagi sebentar.";

/** Runs one provider call and turns every failure into a sentence for the seller. */
async function ask<T>(call: () => Promise<MgResult<T>>, unknown = FAILED): Promise<{ ok: true; data: T } | Failed> {
  try {
    const r = await call();
    if (r.ok) return r;
    // The code, never the text: a provider sentence can carry a waybill. A key without the permission shows up here.
    console.error("[courier-care] refused", r.httpStatus, r.code ?? "NO_CODE");
    return { ok: false, error: ticketRefusal(r), code: r.code };
  } catch (e) {
    console.error("[courier-care]", e instanceof Error ? e.name : "UnknownError");
    if (e instanceof MengantarNotWhitelistedError) return { ok: false, error: e.message };
    return e instanceof MengantarOutcomeUnknownError ? { ok: false, error: unknown, code: "UNKNOWN" } : { ok: false, error: FAILED };
  }
}

async function open(storeId: string, orderNumber: string, opts: CareOptions) {
  const [o] = await withTenant(storeId, (tx) =>
    tx
      .select({ awb: schema.orders.awb, code: schema.orders.mgOrderCode, mgOrderId: schema.orders.mgOrderId, courier: schema.orders.mgCourier, status: schema.orders.status, problemAt: schema.orders.problemAt, mgEnv: schema.orders.mgEnv, mgSellerId: schema.orders.mgSellerId, provider: schema.orders.shippingProvider })
      .from(schema.orders)
      .where(eq(schema.orders.number, orderNumber))
      .limit(1),
  );
  if (!o || o.provider !== "mengantar" || !o.mgOrderId || !o.awb) return { ok: false as const, error: "Pesanan ini belum punya resi Mengantar." };
  const acc = await openStoreMengantar(storeId, o, { allowSuspendedStore: true });
  if (!acc.ok) return { ok: false as const, error: openFailureMessage(acc.reason) };
  return { ok: true as const, o: { ...o, awb: o.awb }, call: { ...opts, cfg: acc.cfg } };
}

export type CourierCare = {
  proofs: MgProof[];
  /** null = could not be read (say so); [] = none. */
  tickets: CourierTicket[] | null;
  /** Types the seller may still open. */
  canOpen: CourierTicketType[];
  error: string | null;
};

export async function getCourierCare(storeId: string, orderNumber: string, opts: CareOptions = {}): Promise<CourierCare> {
  const a = await open(storeId, orderNumber, opts);
  if (!a.ok) return { proofs: [], tickets: null, canOpen: [], error: a.error };
  const [track, list] = await Promise.all([
    a.o.code ? ask(() => mgTrackByOrderId(a.o.code!, a.call)) : null,
    ask(() => mgTickets({ awb: a.o.awb }, a.call)),
  ]);
  const tickets = list.ok ? list.data.tickets.filter((t) => t.awb === a.o.awb) : null;
  const open_ = ticketTypesFor({ status: a.o.status, courier: a.o.courier, problem: !!a.o.problemAt });
  return {
    proofs: track?.ok ? (track.data?.proofs ?? []) : [],
    tickets,
    canOpen: tickets ? open_.filter((t) => !tickets.some((x) => x.type === t)) : [],
    error: list.ok ? (track && !track.ok ? track.error : null) : list.error,
  };
}

/** One conversation, only when it belongs to THIS order's waybill. */
export async function getCourierTicket(storeId: string, orderNumber: string, ticketId: string, opts: CareOptions = {}): Promise<{ ok: true; ticket: CourierTicketDetail } | Failed> {
  const a = await open(storeId, orderNumber, opts);
  if (!a.ok) return a;
  const r = await ask(() => mgTicketDetail(ticketId, a.call));
  if (!r.ok) return r;
  return r.data.awb === a.o.awb ? { ok: true, ticket: r.data } : { ok: false, error: "Tiket ini bukan milik pesanan ini." };
}

export type TicketInput = { type: string; category?: string; packageReceived?: boolean; message: string; attachments: string[] };

function checked(input: TicketInput, min: number): { ok: true; type: CourierTicketType; message: string; attachments: string[] } | Failed {
  const type = COURIER_TICKET_TYPES.find((t) => t === input?.type);
  if (!type) return { ok: false, error: "Pilih jenis tiketnya." };
  const message = String(input.message ?? "").trim();
  if (message.length < min || message.length > TICKET_MESSAGE.max) return { ok: false, error: `Pesan ${min}–${TICKET_MESSAGE.max} karakter.` };
  const attachments = Array.isArray(input.attachments) ? input.attachments.map(String) : [];
  if (attachments.length > TICKET_PHOTOS_MAX) return { ok: false, error: `Maksimal ${TICKET_PHOTOS_MAX} foto.` };
  return { ok: true, type, message, attachments };
}

export async function createCourierTicketFor(storeId: string, orderNumber: string, input: TicketInput, opts: CareOptions = {}): Promise<{ ok: true; late: boolean } | Failed> {
  const v = checked(input, TICKET_MESSAGE.createMin);
  if (!v.ok) return v;
  const category = COURIER_TICKET_CATEGORIES.find((c) => c.key === input.category)?.key;
  if (v.type === "order" && !category) return { ok: false, error: "Pilih kendalanya." };
  if (v.type === "damaged" && typeof input.packageReceived !== "boolean") return { ok: false, error: "Pilih apakah paketnya sampai." };
  const a = await open(storeId, orderNumber, opts);
  if (!a.ok) return a;
  if (!ticketTypesFor({ status: a.o.status, courier: a.o.courier, problem: !!a.o.problemAt }).includes(v.type)) return { ok: false, error: "Status pesanan ini belum memenuhi syarat untuk klaim tersebut." };
  // A return claim is only for a parcel that came back; the docs send a missing one to `damaged`.
  const r = await ask(
    () => mgCreateTicket({ ...v, awb: a.o.awb, category, packageReceived: v.type === "rts" ? true : input.packageReceived }, a.call),
    "Koneksi terputus, tiketnya mungkin sudah terkirim. Aman dikirim ulang: tiket tidak akan dobel.",
  );
  return r.ok ? { ok: true, late: r.data.late } : r;
}

export async function replyCourierTicketFor(storeId: string, orderNumber: string, input: TicketInput, opts: CareOptions = {}): Promise<{ ok: true } | Failed> {
  const v = checked(input, TICKET_MESSAGE.replyMin);
  if (!v.ok) return v;
  const a = await open(storeId, orderNumber, opts);
  if (!a.ok) return a;
  const r = await ask(
    () => mgReplyTicket({ ...v, awb: a.o.awb }, a.call),
    "Koneksi terputus, balasannya mungkin sudah terkirim. Cek percakapan di atas sebelum mengirim ulang.",
  );
  return r.ok ? { ok: true } : r;
}

/** JPG or PNG by CONTENT (Mengantar refuses a name that does not match it). The original file name is not forwarded. */
export function photoName(head: Uint8Array): string | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "foto.jpg";
  return [0x89, 0x50, 0x4e, 0x47].every((b, i) => head[i] === b) ? "foto.png" : null;
}

export async function uploadCourierPhotoFor(storeId: string, orderNumber: string, file: unknown, opts: CareOptions = {}): Promise<{ ok: true; url: string } | Failed> {
  if (!(file instanceof Blob) || !file.size) return { ok: false, error: "Pilih fotonya dulu." };
  if (file.size > TICKET_PHOTO_MAX_BYTES) return { ok: false, error: "Foto maksimal 2 MB." };
  const name = photoName(new Uint8Array(await file.slice(0, 4).arrayBuffer()));
  if (!name) return { ok: false, error: "Foto harus JPG atau PNG." };
  const a = await open(storeId, orderNumber, opts);
  if (!a.ok) return a;
  const r = await ask(() => mgUploadTicketPhoto(file, name, a.call), "Unggahan terputus. Coba lagi.");
  return r.ok ? { ok: true, url: r.data } : r;
}

export type CourierTicketRow = CourierTicket & { orderNumber: string | null };

/** The store's tickets, newest change first. A ticket for a parcel TokoΦ did not book has no order number. */
export async function listCourierTickets(storeId: string, opts: CareOptions = {}): Promise<{ rows: CourierTicketRow[]; total: number; error: string | null; connected: boolean }> {
  const acc = await openStoreMengantar(storeId, undefined, { allowSuspendedStore: true });
  if (!acc.ok) return { rows: [], total: 0, error: acc.reason === "not_connected" ? null : openFailureMessage(acc.reason), connected: false };
  const r = await ask(() => mgTickets({ size: 100 }, { ...opts, cfg: acc.cfg }));
  if (!r.ok) return { rows: [], total: 0, error: r.error, connected: true };
  const awbs = [...new Set(r.data.tickets.map((t) => t.awb))];
  const orders = awbs.length
    ? await withTenant(storeId, (tx) => tx.select({ awb: schema.orders.awb, number: schema.orders.number }).from(schema.orders).where(inArray(schema.orders.awb, awbs)))
    : [];
  const byAwb = new Map(orders.map((o) => [o.awb, o.number]));
  return { rows: r.data.tickets.map((t) => ({ ...t, orderNumber: byAwb.get(t.awb) ?? null })), total: r.data.total, error: null, connected: true };
}

export type TicketableOrder = { number: string; buyer: string; awb: string; status: OrderStatus; problem: boolean };

/** Orders a new ticket can be about: booked with Mengantar, has a waybill, not cancelled. Troubled parcels first. */
export async function findTicketableOrders(storeId: string, q: string): Promise<TicketableOrder[]> {
  const like = likeContains(q.trim().replace(/^#/, "").slice(0, 60));
  const o = schema.orders;
  const rows = await withTenant(storeId, (tx) =>
    tx
      .select({ number: o.number, buyer: schema.customers.name, awb: o.awb, status: o.status, problemAt: o.problemAt })
      .from(o)
      .leftJoin(schema.customers, eq(schema.customers.id, o.customerId))
      .where(and(eq(o.storeId, storeId), eq(o.shippingProvider, "mengantar"), isNotNull(o.mgOrderId), isNotNull(o.awb), ne(o.status, "batal"), or(ilike(o.number, like), ilike(o.awb, like), ilike(schema.customers.name, like))))
      .orderBy(sql`${o.problemAt} is null`, desc(o.placedAt))
      .limit(8),
  );
  return rows.map((r) => ({ number: r.number, buyer: r.buyer ?? "Pembeli", awb: r.awb!, status: r.status, problem: !!r.problemAt }));
}

const COUNT_TTL_MS = 5 * 60_000; // Mengantar's own summary is up to 5 minutes old
const refreshing = new Set<string>();

/**
 * Tickets waiting for the seller's answer, for the bell. NEVER waits for the provider: it returns the last known count
 * and refreshes behind it, so a slow Mengantar cannot slow the panel. A failed refresh keeps quiet until the next one.
 * // lazy: per process — a restart shows 0 until the first refresh lands (one poll). Upgrade: a store-scoped row.
 */
export function repliedCourierTickets(storeId: string, opts: CareOptions = {}): number {
  const key = `mg:ticket-replied:${storeId}`;
  const hit = cacheGet<{ n: number; at: number }>(key);
  if ((!hit || Date.now() - hit.at > COUNT_TTL_MS) && !refreshing.has(storeId)) {
    refreshing.add(storeId);
    void (async () => {
      const acc = await openStoreMengantar(storeId, undefined, { allowSuspendedStore: true });
      const r = acc.ok ? await ask(() => mgRepliedTicketCount({ ...opts, cfg: acc.cfg })) : null;
      cacheSet(key, { n: r?.ok ? r.data : (hit?.n ?? 0), at: Date.now() }, COUNT_TTL_MS * 12);
    })()
      .catch((e) => console.error("[courier-care] count", e instanceof Error ? e.name : "UnknownError"))
      .finally(() => refreshing.delete(storeId));
  }
  return hit?.n ?? 0;
}
