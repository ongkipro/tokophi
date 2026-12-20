import { redirect } from "next/navigation";

// Saldo was removed on 2026-12-20 (owner: "bukan kita yang mengelola saldo namun seller"). Since
// SOM-6a every rupiah lands in the Seller's own bank account, payment-plugin VA or Mengantar saldo,
// so TokoΦ shows no balance. Old bookmarks and links land on Keuangan instead of a 404.
export default function SaldoRemoved() {
  redirect("/keuangan");
}
