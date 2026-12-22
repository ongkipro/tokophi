import { EmptyState } from "@tokophi/ui/admin/empty-state";

// `notFound()` in a Seller screen (stale link, dormant feature) fell through to Next's English default.
export default function AdminNotFound() {
  return (
    <EmptyState
      card
      kind="filter"
      title="Halaman tidak ditemukan"
      desc="Datanya mungkin sudah dihapus, atau tautannya salah."
      action={{ label: "Kembali ke Dashboard", href: "/" }}
    />
  );
}
