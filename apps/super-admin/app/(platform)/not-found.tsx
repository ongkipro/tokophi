import Link from "next/link";
import { SearchX } from "lucide-react";
import { Button } from "@tokophi/ui/button";
import { Card, CardContent } from "@tokophi/ui/card";

// `notFound()` on a stale store / ticket link fell through to Next's English default 404 outside the
// shell. Indonesian, inside the shell, with a way back.
export default function PlatformNotFound() {
  return (
    <div className="mx-auto flex max-w-2xl items-center justify-center py-16">
      <Card className="w-full">
        <CardContent className="space-y-4 py-8 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted">
            <SearchX className="size-6 text-muted-foreground" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold">Data tidak ditemukan</h1>
            <p className="text-sm text-muted-foreground">Toko, tiket, atau halaman ini sudah tidak ada atau tautannya salah.</p>
          </div>
          <Button variant="outline" nativeButton={false} render={<Link href="/" />}>
            Kembali ke Dashboard
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
