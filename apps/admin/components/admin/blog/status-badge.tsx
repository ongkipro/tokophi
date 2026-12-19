import { StatusCell } from "@tokophi/ui/admin/status-cell";

// One vocabulary with the rest of the boards: a state is a tone cell with a glyph and a word.
export function BlogStatusBadge({ published }: { published: boolean }) {
  return published ? <StatusCell tone="good">Terbit</StatusCell> : <StatusCell tone="neutral" weight="soft">Draft</StatusCell>;
}
