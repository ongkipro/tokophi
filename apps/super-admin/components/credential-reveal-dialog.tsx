"use client";

import { useState } from "react";
import { Check, Copy, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@tokophi/ui/alert";
import { Button } from "@tokophi/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@tokophi/ui/dialog";

// O-19 (UI-REVIEW-1116) — one non-backdrop-dismissable, copyable reveal dialog for every
// one-time password minted by Super Admin (store create, store owner/user reset/add, platform
// operator invite/reset, affiliate reset). Clicking outside or pressing Escape deliberately does
// NOT close it: a temp password is hashed immediately and can never be viewed again.
export function CredentialRevealDialog({
  open,
  onClose,
  title = "Password sementara",
  email,
  password,
  description,
  closeLabel = "Sudah disalin & tutup",
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  email: string;
  password: string;
  description?: string;
  closeLabel?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copyPassword = () => {
    if (!navigator.clipboard) {
      toast.error("Tidak bisa menyalin — pilih teksnya lalu salin manual.");
      return;
    }
    navigator.clipboard.writeText(password).then(
      () => {
        setCopied(true);
        toast.success("Password sementara disalin.");
      },
      () => toast.error("Tidak bisa menyalin — pilih teksnya lalu salin manual."),
    );
  };

  const handleClose = () => {
    setCopied(false);
    onClose();
  };

  return (
    <Dialog open={open} disablePointerDismissal onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md" showCloseButton={false} data-credential-reveal="">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="flex flex-col gap-3 py-1">
          <Alert variant="warning">
            <TriangleAlert className="size-4" />
            <AlertDescription className="text-xs">
              Password sementara hanya tampil sekali dan tidak bisa dilihat lagi. Salin sekarang sebelum menutup kotak ini.
            </AlertDescription>
          </Alert>
          <div className="rounded-lg border bg-muted/40 p-3 text-sm">
            <div className="truncate text-xs text-muted-foreground">{email}</div>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="flex-1 select-all rounded-md bg-background px-2.5 py-1.5 font-mono text-sm font-semibold">
                {password}
              </code>
              <Button size="sm" variant="outline" className="shrink-0 gap-1.5" onClick={copyPassword}>
                {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                {copied ? "Tersalin" : "Salin"}
              </Button>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleClose}>{closeLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
