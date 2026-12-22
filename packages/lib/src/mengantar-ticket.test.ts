import { describe, expect, it, vi } from "vitest";
import { MengantarOutcomeUnknownError, parseMgTracking, type MgCallOptions } from "./mengantar";
import { mgCreateTicket, mgRepliedTicketCount, mgReplyTicket, mgTicketDetail, mgTickets, mgUploadTicketPhoto } from "./mengantar-ticket";
import { ticketRefusal, ticketTypesFor } from "./courier-ticket";

// Mengantar's Ticket API against a MOCKED transport only (public docs 2.4.0).
const row = { ticketId: "T1", type: "order", trackingId: "JNE1", category: "StuckProgress", status: "Replied", createdAt: "2026-12-20T01:00:00.000Z", updatedAt: "2026-12-21T01:00:00.000Z" };
function api(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init: init ?? {} });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof globalThis.fetch;
  return { calls, opts: { cfg: { env: "sandbox", base: "https://mg.test", key: "k" }, fetch } satisfies MgCallOptions };
}

describe("reading tickets", () => {
  it("asks for one waybill, newest change first, and drops rows that are not tickets", async () => {
    const a = api(200, { success: true, total: 7, data: [row, { ...row, ticketId: null }, { ...row, type: "pickup" }, null] });
    expect(await mgTickets({ awb: "JNE1" }, a.opts)).toMatchObject({ ok: true, data: { total: 7, tickets: [{ id: "T1", awb: "JNE1", status: "Replied", claim: null, locked: false }] } });
    const q = new URL(a.calls[0].url).searchParams;
    expect(Object.fromEntries(q)).toMatchObject({ trackingId: "JNE1", sort: "updatedAt", asc: "-1" });
  });

  it("a body without the list is a failure, never 'no tickets'", async () => {
    expect((await mgTickets({}, api(200, { success: true }).opts)).ok).toBe(false);
  });

  it("only https attachments reach a link, and an unknown sender is the system", async () => {
    const data = { ...row, messages: [{ from: "ROBOT", message: "hai", attachments: ["https://cdn.test/a.jpg", "javascript:alert(1)", "http://x.test/a"], createdAt: "x" }] };
    expect(await mgTicketDetail("T1", api(200, { success: true, data }).opts)).toMatchObject({ ok: true, data: { messages: [{ from: "SYSTEM", attachments: ["https://cdn.test/a.jpg"] }] } });
  });

  it("counts Replied over every type", async () => {
    const data = { order: { byStatus: { Replied: 2, Open: 9 } }, rts: { byStatus: { Replied: 1 } }, damaged: {} };
    expect(await mgRepliedTicketCount(api(200, { success: true, data }).opts)).toEqual({ ok: true, data: 3 });
  });
});

describe("writing tickets", () => {
  it("an order ticket sends its category; a claim sends whether the parcel arrived", async () => {
    const a = api(200, { success: true, warning: "late" });
    expect(await mgCreateTicket({ awb: "A", type: "order", category: "RequestHold", message: "m", attachments: [] }, a.opts)).toEqual({ ok: true, data: { late: true } });
    await mgCreateTicket({ awb: "A", type: "damaged", packageReceived: false, message: "m", attachments: ["https://x.test/a"] }, a.opts);
    const [one, two] = a.calls.map((c) => JSON.parse(String(c.init.body)));
    expect(one).toEqual({ courier: "all", trackingId: "A", type: "order", category: "RequestHold", message: "m", attachments: [] });
    expect(two).toEqual({ courier: "all", trackingId: "A", type: "damaged", packageReceived: "not_received", message: "m", attachments: ["https://x.test/a"] });
  });

  it.each([400, 404, 409, 413, 415, 422, 429])("HTTP %i is a refusal the seller can read", async (status) => {
    const r = await mgReplyTicket({ awb: "A", type: "order", message: "hello", attachments: [] }, api(status, { success: false, code: "TICKET_LOCKED", message: "locked" }).opts);
    expect(r).toMatchObject({ ok: false, code: "TICKET_LOCKED" });
    if (!r.ok) expect(ticketRefusal(r)).toContain("terkunci");
  });

  it("a reply we cannot read the outcome of is unknown, not failed: a blind retry would post it twice", async () => {
    await expect(mgReplyTicket({ awb: "A", type: "order", message: "hello", attachments: [] }, api(502, "bad gateway").opts)).rejects.toBeInstanceOf(MengantarOutcomeUnknownError);
  });

  it("a photo travels as multipart; fetch sets the boundary", async () => {
    const a = api(200, { success: true, data: { url: "https://cdn.test/p.jpg" } });
    expect(await mgUploadTicketPhoto(new Blob(["x"]), "foto.jpg", a.opts)).toEqual({ ok: true, data: "https://cdn.test/p.jpg" });
    expect(a.calls[0].init.body).toBeInstanceOf(FormData);
    expect(new Headers(a.calls[0].init.headers).has("content-type")).toBe(false);
  });
});

describe("proof of delivery", () => {
  it("reads proofHistory and JNE's history link, https only, without duplicates", () => {
    const t = parseMgTracking({
      proofHistory: [{ status: "DELIVERED", date: "2026-12-20T03:00:00Z", photo: "https://p.test/1.jpg" }, { photo: "javascript:1" }, { video: "https://p.test/v.mp4" }],
      history: [{ date: "20-12-2026 10:00", desc: "DELIVERED", proofUrl: "https://p.test/1.jpg" }, { desc: "x" }],
    });
    expect(t.proofs.map((p) => p.photo ?? p.video)).toEqual(["https://p.test/1.jpg", "https://p.test/v.mp4"]);
    expect(parseMgTracking({ cnote_no: "A" }).proofs).toEqual([]);
  });
});

describe("ticketTypesFor", () => {
  it.each([
    [{ status: "dikirim", courier: "jne", problem: false }, ["order"]],
    [{ status: "dikirim", courier: "jne", problem: true }, ["order", "damaged"]],
    [{ status: "selesai", courier: "jne", problem: false }, ["order", "damaged"]],
    [{ status: "retur", courier: "jne", problem: false }, ["order", "damaged", "rts"]],
    [{ status: "retur", courier: "SPX", problem: false }, ["order", "damaged"]],
    [{ status: "batal", courier: "jne", problem: true }, []],
  ])("%o → %j", (o, want) => expect(ticketTypesFor(o)).toEqual(want));
});
