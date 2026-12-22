import "server-only";
import { fail, httpsUrl, isObj, mg, num, refuse, str, type MgCallOptions, type MgResult } from "./mengantar";
import { COURIER_TICKET_TYPES, type ClaimResult, type CourierTicket, type CourierTicketDetail, type CourierTicketMessage, type CourierTicketStatus, type CourierTicketType } from "./courier-ticket";

// Mengantar Ticket API (public docs 2.4.0, read 2026-12-22): `/ticket` under the seller's own key, permission
// `Create order`. Tickets live at Mengantar; TokoΦ stores none, so nothing here can go stale. There is no ticket webhook.
//
// Create is safe to repeat (one ticket per waybill and type; a repeat answers TICKET_ALREADY_EXISTS).
// ⚠️ Reply is NOT: a repeated reply is stored twice. Callers re-read the thread after an unknown outcome.

/** Every documented refusal of a ticket write. Each means nothing was stored, so none is "outcome unknown". */
const REFUSALS = [400, 404, 409, 413, 415, 422, 429];
const STATUSES: readonly string[] = ["Open", "Replied", "Pending", "Closed"] satisfies CourierTicketStatus[];
const CLAIMS: readonly string[] = ["Pending", "Checking", "Waiting", "Appeal", "Approved", "Disapproved"] satisfies ClaimResult[];
const SENDERS: readonly string[] = ["SELLER", "MENGANTAR", "EXPEDITION", "SYSTEM"] satisfies CourierTicketMessage["from"][];

/** One row, or null when it lacks what makes it a ticket (number, known type, waybill). */
function parseTicket(v: unknown): CourierTicket | null {
  if (!isObj(v)) return null;
  const id = str(v.ticketId);
  const type = str(v.type) as CourierTicketType | null;
  const awb = str(v.trackingId);
  if (!id || !type || !COURIER_TICKET_TYPES.includes(type) || !awb) return null;
  const status = str(v.status) ?? "";
  const claim = str(v.claimResult) ?? "";
  return {
    id,
    type,
    awb,
    category: str(v.category),
    status: (STATUSES.includes(status) ? status : "Pending") as CourierTicketStatus,
    claim: CLAIMS.includes(claim) ? (claim as ClaimResult) : null,
    claimAmount: num(v.claimAmount),
    locked: v.isForceClosed === true,
    createdAt: str(v.createdAt),
    updatedAt: str(v.updatedAt),
  };
}

function parseDetail(v: unknown): CourierTicketDetail | null {
  const t = parseTicket(v);
  if (!t || !isObj(v)) return null;
  const messages = (Array.isArray(v.messages) ? v.messages : []).filter(isObj).map((m) => {
    const from = str(m.from) ?? "";
    return {
      from: (SENDERS.includes(from) ? from : "SYSTEM") as CourierTicketMessage["from"],
      text: str(m.message) ?? "",
      attachments: (Array.isArray(m.attachments) ? m.attachments : []).map(httpsUrl).filter((u): u is string => !!u),
      at: str(m.createdAt),
    };
  });
  return { ...t, messages, pastDeadline: v.isPastDeadline === true };
}

const unreadable = <T>(httpStatus: number): MgResult<T> => ({ ok: false, error: "Jawaban tiket Mengantar tidak terbaca.", httpStatus });

/** `GET /ticket` — newest change first, last 6 months. `awb` narrows it to one parcel. */
export async function mgTickets(q: { awb?: string; size?: number }, opts?: MgCallOptions): Promise<MgResult<{ tickets: CourierTicket[]; total: number }>> {
  const params = new URLSearchParams({ sort: "updatedAt", asc: "-1", size: String(q.size ?? 50), ...(q.awb ? { trackingId: q.awb } : {}) });
  const r = await mg("GET", `/ticket?${params}`, opts);
  if (!r.ok) return fail(r);
  if (!Array.isArray(r.body.data)) return unreadable(r.httpStatus);
  const tickets = r.body.data.map(parseTicket).filter((t): t is CourierTicket => !!t);
  return { ok: true, data: { tickets, total: num(r.body.total) ?? tickets.length } };
}

/** `GET /ticket/detail?ticketId=` — one ticket with its conversation, oldest message first. */
export async function mgTicketDetail(ticketId: string, opts?: MgCallOptions): Promise<MgResult<CourierTicketDetail>> {
  if (!ticketId.trim()) return refuse("Nomor tiket kosong.");
  const r = await mg("GET", `/ticket/detail?${new URLSearchParams({ ticketId })}`, opts);
  if (!r.ok) return fail(r);
  const t = parseDetail(r.body.data);
  return t ? { ok: true, data: t } : unreadable(r.httpStatus);
}

export type MgNewTicket = { awb: string; type: CourierTicketType; category?: string; packageReceived?: boolean; message: string; attachments: string[] };

/** `POST /ticket`. `late` = accepted after the courier's claim deadline, so it may still be refused. */
export async function mgCreateTicket(t: MgNewTicket, opts?: MgCallOptions): Promise<MgResult<{ late: boolean }>> {
  const json = {
    courier: "all",
    trackingId: t.awb,
    type: t.type,
    message: t.message,
    attachments: t.attachments,
    ...(t.type === "order" ? { category: t.category } : { packageReceived: t.packageReceived ? "received" : "not_received" }),
  };
  const r = await mg("POST", "/ticket", opts, { json }, { refusals: REFUSALS });
  return r.ok ? { ok: true, data: { late: !!str(r.body.warning) } } : fail(r);
}

/** `POST /ticket/reply`. Never repeat it blindly (see the header). */
export async function mgReplyTicket(t: { awb: string; type: CourierTicketType; message: string; attachments: string[] }, opts?: MgCallOptions): Promise<MgResult<null>> {
  const r = await mg("POST", "/ticket/reply", opts, { json: { courier: "all", trackingId: t.awb, type: t.type, message: t.message, attachments: t.attachments } }, { refusals: REFUSALS });
  return r.ok ? { ok: true, data: null } : fail(r);
}

/** `POST /ticket/attachment` — one photo; the answer's public URL goes into a ticket or a reply. */
export async function mgUploadTicketPhoto(photo: Blob, fileName: string, opts?: MgCallOptions): Promise<MgResult<string>> {
  const file = new FormData();
  file.append("file", photo, fileName);
  const r = await mg("POST", "/ticket/attachment", { ...opts!, timeoutMs: opts?.timeoutMs ?? 30_000 }, { file }, { refusals: REFUSALS });
  if (!r.ok) return fail(r);
  const url = isObj(r.body.data) ? httpsUrl(r.body.data.url) : null;
  return url ? { ok: true, data: url } : unreadable(r.httpStatus);
}

/** `GET /ticket/summary` → how many tickets wait for the SELLER's answer (`Replied`), over all types. */
export async function mgRepliedTicketCount(opts?: MgCallOptions): Promise<MgResult<number>> {
  const r = await mg("GET", "/ticket/summary", opts);
  if (!r.ok) return fail(r);
  if (!isObj(r.body.data)) return unreadable(r.httpStatus);
  const data = r.body.data;
  return { ok: true, data: COURIER_TICKET_TYPES.reduce((n, t) => n + (isObj(data[t]) && isObj(data[t].byStatus) ? (num(data[t].byStatus.Replied) ?? 0) : 0), 0) };
}
