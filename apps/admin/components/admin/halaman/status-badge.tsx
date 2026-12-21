import { StatusCell } from "@tokophi/ui/admin/status-cell";

// Same vocabulary as Blog's (components/admin/blog/status-badge.tsx): a page and an article are
// published the same way, so they read the same — a tone cell with a glyph and a word.
export function PageStatusBadge({ published }: { published: boolean }) {
  return published ? <StatusCell tone="good">Terbit</StatusCell> : <StatusCell tone="neutral" weight="soft">Draft</StatusCell>;
}
