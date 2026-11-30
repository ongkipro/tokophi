"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { ConfirmDelete } from "@/components/admin/confirm-delete";
import { deleteProduct } from "@/lib/actions/products";

/**
 * The editor's "Arsipkan produk": a confirm step, then `deleteProduct` — an ARCHIVE, never a DELETE
 * (order line-items reference the row). It ran on one click from two places and the button said
 * "Hapus produk", while the list's own menu has asked first since Epic 1. Same dialog and copy as
 * `produk-client.tsx`. Lives in its own file because `product-editor.tsx` is size-capped
 * (`scripts/verify-source-size.mjs`: extract, do not append).
 */
export function ArchiveProductButton({ productId, disabled }: { productId: string; disabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const archive = () =>
    start(async () => {
      try {
        await deleteProduct(productId);
        toast.success("Produk diarsipkan");
        router.push("/produk");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal mengarsipkan produk"));
        setConfirmOpen(false);
      }
    });
  return (
    <>
      <Button
        variant="ghost"
        className="text-destructive hover:bg-destructive/10"
        onClick={() => setConfirmOpen(true)}
        disabled={disabled || pending}
      >
        <Archive /> Arsipkan produk
      </Button>
      <ConfirmDelete
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Arsipkan produk?"
        description="Produk ini tidak dihapus — riwayat pesanannya tetap utuh — tetapi disembunyikan dari daftar produk dan dari toko. Belum ada tombol untuk mengembalikannya dari arsip."
        confirmLabel="Ya, arsipkan"
        onConfirm={archive}
        pending={pending}
      />
    </>
  );
}
