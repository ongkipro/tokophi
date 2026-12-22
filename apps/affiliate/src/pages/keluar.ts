// Sign out: revoke THIS session row (or all sessions when `all=1`), then drop the cookie. POST only.
import type { APIRoute } from "astro";
import { db } from "@tokophi/db";
import { revokeAllSessions, revokeSession } from "../data/auth";
import { AFFILIATE_COOKIE } from "../lib/session";

export const POST: APIRoute = async ({ request, locals, cookies, redirect }) => {
  if (locals.account && locals.sessionId) {
    let all = false;
    try {
      const ct = request.headers.get("content-type") ?? "";
      if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
        const f = await request.formData();
        all = f.get("all") === "1";
      }
    } catch {
      // empty body: single session sign-out
    }
    if (all) await revokeAllSessions(db, locals.account.id);
    else await revokeSession(db, locals.account.id, locals.sessionId);
  }
  cookies.delete(AFFILIATE_COOKIE, { path: "/" });
  return redirect("/masuk", 303);
};
