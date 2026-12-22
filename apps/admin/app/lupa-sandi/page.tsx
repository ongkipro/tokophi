import type { Metadata } from "next";
import Link from "next/link";
import { mailConfigured } from "@tokophi/lib/mail";
import { FrontDoorShell } from "@/components/admin/front-door/front-door-shell";
import { PANDUAN_URL } from "@/components/admin/panduan-card";
import { resetOrigin, RESET_TTL_MIN } from "@/lib/password-reset";
import { RequestForm } from "./request-form";

export const metadata: Metadata = { title: "Lupa kata sandi" };
export const dynamic = "force-dynamic";

const LINK = "inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary lg:inline lg:min-h-0";

export default function ForgotPasswordPage() {
  const enabled = mailConfigured() && resetOrigin() !== null;
  return (
    <FrontDoorShell
      eyebrow="Dashboard Seller"
      formSide="right"
      title="Lupa kata sandi"
      lead={enabled ? "Masukkan email akunmu. Kami kirim link untuk membuat kata sandi baru." : "Reset lewat email belum aktif. Minta bantuan tim TokoΦ."}
      footer={<Link href="/login" className={LINK}>Kembali ke halaman masuk</Link>}
    >
      {enabled ? (
        <RequestForm ttlMin={RESET_TTL_MIN} />
      ) : (
        <p className="text-sm text-muted-foreground">
          Buka <a href={`${PANDUAN_URL}/faq/#saya-lupa-kata-sandi-akun-seller`} className={LINK}>panduan pemulihan akun</a> untuk menghubungi kami.
        </p>
      )}
    </FrontDoorShell>
  );
}
