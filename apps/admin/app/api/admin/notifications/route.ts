import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getNotificationFeed } from "@/lib/data/notifications";

// The Seller notification feed, polled by the bell (components/admin/notification-center.tsx).
//
// NOT a public endpoint: it answers only to a signed-in store member, and every row it returns is read
// inside the caller's own tenant (RLS + `withCurrentTenant`). A request with no session is a 401, not
// an empty feed: an empty feed would look like "nothing to do" to a client whose session has expired.
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sesi berakhir." }, { status: 401 });
  const feed = await getNotificationFeed();
  return NextResponse.json(feed, { headers: { "Cache-Control": "no-store" } });
}
