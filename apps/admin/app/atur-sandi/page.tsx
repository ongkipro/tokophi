import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@tokophi/db";
import { FrontDoorShell } from "@/components/admin/front-door/front-door-shell";
import { LINK_DEAD, PASSWORD_MIN, resetTokenLive } from "@/lib/password-reset";
import { SetForm } from "./set-form";

export const metadata: Metadata = { title: "Buat kata sandi baru" };
export const dynamic = "force-dynamic";

// The token rides in `?t=`; `middleware.ts` answers this path with a same-origin Referrer-Policy and no-store.
// Opening the page never spends the link, so a mail scanner that follows it costs nothing.
export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const { t } = await searchParams;
  const token = typeof t === "string" ? t : "";
  const live = await resetTokenLive(db, token);
  return (
    <FrontDoorShell
      eyebrow="Dashboard Seller"
      formSide="right"
      title="Buat kata sandi baru"
      lead="Setelah disimpan, semua perangkat dikeluarkan dan kamu masuk lagi dengan kata sandi baru."
      footer={
        <Link href="/login" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary lg:inline lg:min-h-0">
          Kembali ke halaman masuk
        </Link>
      }
    >
      <SetForm token={token} min={PASSWORD_MIN} dead={live ? null : LINK_DEAD} />
    </FrontDoorShell>
  );
}
