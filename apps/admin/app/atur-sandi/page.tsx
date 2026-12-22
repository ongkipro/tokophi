import type { Metadata } from "next";
import Link from "next/link";
import { FrontDoorShell } from "@/components/admin/front-door/front-door-shell";
import { LINK_DEAD, PASSWORD_MIN } from "@/lib/password-reset";
import { SetForm } from "./set-form";

export const metadata: Metadata = { title: "Buat kata sandi baru" };

// The token rides in `#t=`: only the browser sees it, so it reaches no access log and no Referer.
// Opening the page never spends the link, so a mail scanner that follows it costs nothing.
export default function SetPasswordPage() {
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
      <noscript><p className="text-sm">Aktifkan JavaScript di browser untuk mengganti kata sandi.</p></noscript>
      <SetForm min={PASSWORD_MIN} deadText={LINK_DEAD} />
    </FrontDoorShell>
  );
}
