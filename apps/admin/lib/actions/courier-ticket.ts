"use server";
import { createCourierTicketFor, findTicketableOrders, getCourierCare, getCourierTicket, replyCourierTicketFor, uploadCourierPhotoFor, type TicketInput } from "@/lib/courier-care";
import { getSession } from "@/lib/auth";
import { checkCapability, requireCapability } from "@/lib/rbac";

// Proof of delivery + courier tickets on the order page (`lib/courier-care.ts`). Reading needs `orders:read` and works
// for a read-only store; opening or answering a ticket needs `orders:write`, like booking the parcel did.

/** A READ: the role is checked, but it is not logged as an operator's write the way `requireCapability` would. */
async function readerStore(): Promise<string> {
  const session = await getSession();
  checkCapability(session, "orders:read");
  return session!.storeId;
}

export async function loadCourierCare(orderNumber: string) {
  return getCourierCare(await readerStore(), String(orderNumber));
}

export async function searchTicketableOrders(q: string) {
  return findTicketableOrders(await readerStore(), String(q));
}

export async function loadCourierTicket(orderNumber: string, ticketId: string) {
  return getCourierTicket(await readerStore(), String(orderNumber), String(ticketId));
}

export async function createCourierTicket(orderNumber: string, input: TicketInput) {
  const { storeId } = await requireCapability("orders:write");
  return createCourierTicketFor(storeId, String(orderNumber), input);
}

export async function replyCourierTicket(orderNumber: string, input: TicketInput) {
  const { storeId } = await requireCapability("orders:write");
  return replyCourierTicketFor(storeId, String(orderNumber), input);
}

export async function uploadCourierPhoto(orderNumber: string, form: FormData) {
  const { storeId } = await requireCapability("orders:write");
  return uploadCourierPhotoFor(storeId, String(orderNumber), form.get("file"));
}
