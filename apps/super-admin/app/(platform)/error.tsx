"use client";

import * as React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent } from "@tokophi/ui/card";

/**
 * Super Admin had NO error boundary: a page read or an action that threw showed Next's bare default
 * ("Application error: a server-side exception has occurred") inside the control plane. Same rule
 * as the Seller's `app/(admin)/error.tsx`: a failure says it failed, shows the digest support needs,
 * and offers the retry — never an empty screen that reads as "no data".
 */
export default function PlatformError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex max-w-2xl items-center justify-center py-16">
      <Card className="w-full">
        <CardContent className="space-y-4 py-8 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/12">
            <AlertTriangle className="size-6 text-destructive" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold">Halaman ini gagal dimuat</h1>
            <p className="text-sm text-muted-foreground">
              Datanya tidak berhasil diambil, jadi yang tampil belum tentu lengkap. Coba muat ulang.
            </p>
            {error.digest && <p className="font-mono text-xs text-muted-foreground">Kode: {error.digest}</p>}
          </div>
          <Button variant="outline" className="gap-1.5" onClick={reset}>
            <RotateCcw className="size-4" /> Coba lagi
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
