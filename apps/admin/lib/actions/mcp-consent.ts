"use server";

import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/rbac-policy";
import { isUuid } from "@/lib/uuid";
import { resolveMembership } from "@/lib/store-selection";
import { mcpIssuer, mcpStoreOpen } from "@/lib/mcp/config";
import { AUTHORIZE_PARAMS, IMPERSONATION_REFUSAL, authorizeRedirect, validateAuthorize, type ParamValue } from "@/lib/mcp/authorize";
import { approveAuthorization, findClient } from "@/lib/mcp/consent-store";
import { MCP_AUTHORIZE_PATH } from "@/lib/mcp/resume";

/**
 * The Seller's answer on `/oauth/authorize` (plan §4.5). Server Actions carry Next's Origin check, which is the
 * CSRF protection the consent POST needs; the page is never framed (`X-Frame-Options: DENY` from next.config).
 *
 * EVERYTHING is re-checked here, because every field of this form is client-supplied:
 *   · the session (and its 2FA, via getSession) and that it is NOT an impersonation (plan §4.6 — an operator's
 *     30-minute visit must never mint a 30-day key held by a third party);
 *   · the whole authorization request, through the same `validateAuthorize` the page ran;
 *   · the store: a membership re-read for THIS user, whose role must hold `mcp:connect`, in a store on the `MCP_STORES` list;
 *   · the scopes: requested ∩ ticked ∩ held by the role — a scope only ever narrows the role.
 */
export async function decideMcpAuthorization(formData: FormData): Promise<void> {
  const issuer = mcpIssuer();
  if (!issuer) notFound();
  const session = await getSession();
  if (!session) redirect("/api/auth/signout");
  if (session.imp) throw new Error(IMPERSONATION_REFUSAL);

  // Count EVERY entry before narrowing: a multipart form can carry a File under any name, and dropping it first
  // would turn "sent twice" into "sent once" (or into "absent", which for `scope` means every read scope). A
  // non-string value is malformed, so it is reported like a repeat — `validateAuthorize` then refuses it.
  const raw = (name: string): ParamValue => {
    const all = formData.getAll(name);
    if (all.length === 0) return null;
    if (all.length === 1 && typeof all[0] === "string") return all[0];
    return all.map((v) => (typeof v === "string" ? v : ""));
  };
  const get = (name: string) => {
    const v = raw(name);
    return typeof v === "string" ? v : null;
  };
  const verdict = validateAuthorize(raw, await findClient(get("client_id")), issuer);
  if (verdict.kind === "fatal") throw new Error(verdict.message);
  if (verdict.kind === "redirect") redirect(verdict.url);
  const req = verdict.req;

  if (get("decision") !== "approve") {
    redirect(authorizeRedirect(req.redirectUri, { error: "access_denied", state: req.state, iss: issuer }));
  }

  const storeId = get("store_id");
  const membership = storeId && isUuid(storeId) ? await resolveMembership(session.userId, storeId) : null;
  if (!membership || !can(membership.role, "mcp:connect") || !mcpStoreOpen(membership.storeId)) {
    throw new Error("Anda tidak bisa menghubungkan asisten AI untuk toko ini.");
  }

  const ticked = formData.getAll("grant").filter((v): v is string => typeof v === "string");
  const scopes = req.scopes.filter((s) => ticked.includes(s) && can(membership.role, s));
  if (scopes.length === 0) {
    const again = new URLSearchParams();
    for (const k of AUTHORIZE_PARAMS) {
      const v = get(k);
      if (v !== null) again.set(k, v);
    }
    again.set("galat", "izin");
    redirect(`${MCP_AUTHORIZE_PATH}?${again.toString()}`);
  }

  const code = await approveAuthorization({
    storeId: membership.storeId,
    userId: session.userId,
    actor: session.email,
    clientId: req.clientId,
    scopes,
    resource: req.resource,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
    sessionMfa: session.mfa === true,
  });
  if (!code) throw new Error("Aplikasi ini sudah tidak terdaftar. Mulai ulang dari asisten AI Anda.");
  redirect(authorizeRedirect(req.redirectUri, { code, state: req.state, iss: issuer }));
}
