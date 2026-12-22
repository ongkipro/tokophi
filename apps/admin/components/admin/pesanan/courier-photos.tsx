"use client";
import * as React from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { TICKET_PHOTO_MAX_BYTES, TICKET_PHOTOS_MAX } from "@tokophi/lib/courier-ticket";
import { uploadCourierPhoto } from "@/lib/actions/courier-ticket";
import { gateErrorMessage } from "@/lib/gate-error";

/**
 * A phone photo is 3–8 MB and often HEIC or WebP; Mengantar takes JPG/PNG up to 2 MB. Redrawing it as a JPEG solves
 * both, and drops the location data: the uploaded file is public to anyone with its link.
 */
async function toJpeg(file: File): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return null;
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
}

/** Photo picker for a courier ticket: each photo goes to the store's Mengantar account and becomes a link. */
export function CourierPhotos({ orderNumber, urls, onChange, busy, setBusy }: { orderNumber: string; urls: string[]; onChange: React.Dispatch<React.SetStateAction<string[]>>; busy: boolean; setBusy: (b: boolean) => void }) {
  const input = React.useRef<HTMLInputElement>(null);

  const add = async (files: File[]) => {
    setBusy(true);
    try {
      for (const f of files.slice(0, TICKET_PHOTOS_MAX - urls.length)) {
        const photo = await toJpeg(f);
        if (!photo || photo.size > TICKET_PHOTO_MAX_BYTES) { toast.error(`${f.name} tidak bisa dibaca sebagai foto.`); continue; }
        const form = new FormData();
        form.append("file", photo, "foto.jpg");
        const r = await uploadCourierPhoto(orderNumber, form);
        if (r.ok) onChange((u) => [...u, r.url]);
        else { toast.error(r.error); break; }
      }
    } catch (e) {
      toast.error(gateErrorMessage(e) ?? "Foto gagal diunggah. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {urls.map((u, i) => (
        <div key={u} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element -- a provider link, not one of our assets */}
          <img src={u} alt={`Foto ${i + 1}`} referrerPolicy="no-referrer" className="size-14 rounded-lg border object-cover" />
          <button type="button" aria-label={`Hapus foto ${i + 1}`} onClick={() => onChange((all) => all.filter((x) => x !== u))} className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border bg-background shadow-sm after:absolute after:-inset-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <X aria-hidden className="size-3.5" />
          </button>
        </div>
      ))}
      {urls.length < TICKET_PHOTOS_MAX && (
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="flex h-14 items-center gap-2 rounded-lg border border-dashed px-3.5 text-sm text-muted-foreground transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60">
          {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <ImagePlus aria-hidden className="size-4" />}
          {busy ? "Mengunggah…" : "Tambah foto"}
        </button>
      )}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void add(f); }} />
    </div>
  );
}
