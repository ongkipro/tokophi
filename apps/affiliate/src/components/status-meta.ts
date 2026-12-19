// THE affiliate app's mapping from its own states to the shared status vocabulary (UI-BOARD).
// One tone per state; the word is the one `lib/view.ts` already owns, so a status cell, a board
// group and a dashboard legend row can never disagree. The glyph is the tone's own (the shared
// DistributionBar legend draws the tone glyph, so a different icon here would split the vocabulary).
import type { StatusTone } from "@tokophi/ui/admin/status-tones";
import type { CommissionState, MyStore } from "../data/affiliate";
import { STATE_LABEL, STATUS_LABEL } from "../lib/view";

type Meta = { label: string; tone: StatusTone };

/** Key order is the commission lifecycle; boards and legends iterate it as written. */
export const COMMISSION_STATE_META: Record<CommissionState, Meta> = {
  belum_selesai: { label: STATE_LABEL.belum_selesai.text, tone: "neutral" },
  ditahan: { label: STATE_LABEL.ditahan.text, tone: "warn" },
  siap: { label: STATE_LABEL.siap.text, tone: "good" },
  dibayar: { label: STATE_LABEL.dibayar.text, tone: "info" },
  batal: { label: STATE_LABEL.batal.text, tone: "done" },
};
export const COMMISSION_STATE_ORDER = Object.keys(COMMISSION_STATE_META) as CommissionState[];

/** A programme's status with the seller (an affiliate's membership of one store). */
export const PROGRAMME_STATUS_META: Record<MyStore["status"], Meta> = {
  aktif: { label: STATUS_LABEL.aktif.text, tone: "good" },
  menunggu: { label: STATUS_LABEL.menunggu.text, tone: "warn" },
  nonaktif: { label: STATUS_LABEL.nonaktif.text, tone: "done" },
  ditolak: { label: STATUS_LABEL.ditolak.text, tone: "bad" },
};
export const PROGRAMME_STATUS_ORDER = Object.keys(PROGRAMME_STATUS_META) as MyStore["status"][];
