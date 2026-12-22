import Link from "next/link";
import { mailConfigured } from "@tokophi/lib/mail";
import { googleEnabled } from "@/lib/google";
import { resetOrigin } from "@/lib/password-reset";
import { FrontDoorShell } from "@/components/admin/front-door/front-door-shell";
import { PANDUAN_URL } from "@/components/admin/panduan-card";
import { LoginForm } from "./login-form";
import { SecondFactorForm } from "./second-factor-form";

// Google OAuth error codes bounced back by /api/auth/google/callback.
const NOTICES: Record<string, string> = {
  google_belum_daftar: "Akun Google Anda belum terdaftar. Silakan daftar toko baru terlebih dahulu.",
  google_gagal: "Gagal masuk dengan Google. Coba lagi.",
  google_state: "Sesi login Google kedaluwarsa. Coba lagi.",
  google_batal: "Login dengan Google dibatalkan.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; langkah?: string }> }) {
  const { error, langkah } = await searchParams;
  // After Google, on an account with 2FA on (`api/auth/google/callback` → `lib/second-factor-pending.ts`).
  // The step needs the pending cookie, which `completeSecondFactor` checks; the URL alone opens nothing.
  if (langkah === "2fa") {
    return (
      <FrontDoorShell
        eyebrow="Dashboard Seller"
        formSide="right"
        title="Satu langkah lagi"
        lead="Masukkan kode dari aplikasi autentikator untuk menyelesaikan masuk dengan Google."
        footer={
          <>
            Bukan Anda?{" "}
            <Link href="/login" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary lg:inline lg:min-h-0">
              Kembali ke halaman masuk
            </Link>
          </>
        }
      >
        <SecondFactorForm />
      </FrontDoorShell>
    );
  }
  return (
    <FrontDoorShell
      eyebrow="Dashboard Seller"
      // Ditulis dari sisi orangnya, bukan sisi sistem. Yang lama berbunyi "Masuk ke Dashboard Seller
      // toko Anda" — menamai FITURNYA. Yang dituju orang bukan sebuah dashboard; yang dituju tokonya.
      formSide="right"
      title="Masuk ke tokomu"
      lead="Kelola pesanan, produk, dan pengiriman dari satu tempat."
      footer={
        <>
          Belum punya toko?{" "}
          <Link href="/daftar" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 hover:text-primary lg:inline lg:min-h-0">
            Daftar gratis
          </Link>
        </>
      }
    >
      <LoginForm helpHref={`${PANDUAN_URL}/faq/#saya-lupa-kata-sandi-akun-seller`} resetEnabled={mailConfigured() && resetOrigin() !== null} googleEnabled={googleEnabled()} notice={error ? (NOTICES[error] ?? "Gagal masuk.") : undefined} />
    </FrontDoorShell>
  );
}
