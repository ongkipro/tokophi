"use server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { revokeOtherSessions, revokeSession } from "@/lib/session-store";
import { isUuid } from "@/lib/uuid";

// The gate is the SESSION, not a capability, on purpose: each acts on the caller's own devices only.
type Result = { ok: boolean; error?: string };
const REFUSED = "Perangkat hanya bisa diatur oleh pemilik akun sendiri, bukan dari mode Super Admin.";

export async function endDevice(id: string): Promise<Result> {
  const me = await getSession();
  if (!me) return { ok: false, error: "Sesi berakhir." };
  if (me.imp) return { ok: false, error: REFUSED };
  if (!isUuid(id) || id === me.sid) return { ok: false, error: "Perangkat tidak ditemukan." };
  const ended = await revokeSession(me.userId, id);
  revalidatePath("/akun/keamanan");
  return ended ? { ok: true } : { ok: false, error: "Perangkat ini sudah keluar." };
}

export async function endOtherDevices(): Promise<Result> {
  const me = await getSession();
  if (!me) return { ok: false, error: "Sesi berakhir." };
  if (me.imp) return { ok: false, error: REFUSED };
  // A cookie from before 0150 has no row to keep, so ending "the others" would end this one too.
  if (!me.sid) return { ok: false, error: "Keluar lalu masuk lagi dulu, setelah itu perangkat lain bisa dikeluarkan." };
  await revokeOtherSessions(me.userId, me.sid);
  revalidatePath("/akun/keamanan");
  return { ok: true };
}
