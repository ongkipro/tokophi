"use client";
import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { Check, ChevronDown, Download, Layers, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@tokophi/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@tokophi/ui/dropdown-menu";
import { exportCsv } from "@/lib/csv";
import { DateRangePicker, type PickedRange } from "@tokophi/ui/admin/date-range-picker";
import { matchPreset } from "@tokophi/lib/date-range";
import { fetchExportRows } from "@/lib/actions/ledger";
import type { LedgerFilters } from "@/lib/data/ledger";
import { LEDGER_STATUS_LABEL, type LedgerStatus, type SaldoTab } from "./ledger-ui";
import { useSaldoUrl } from "./use-saldo-url";
import { MOVEMENT_STATUS } from "../keuangan/board-status";

// The status menu's glyphs are the SAME ones the rows' status cells carry, so an item and the rows it
// filters to are recognisably one thing.
const STATUS_ICON: Record<LedgerStatus, React.ElementType> = {
  semua: Layers,
  proses: MOVEMENT_STATUS.proses.icon,
  belum: MOVEMENT_STATUS.belum.icon,
  ditarik: MOVEMENT_STATUS.ditarik.icon,
};

const STATUSES: LedgerStatus[] = ["semua", "proses", "belum", "ditarik"];

const CSV_NAME: Record<SaldoTab, string> = {
  mutasi: "mutasi-saldo",
  proses: "dana-dalam-proses",
  penarikan: "penarikan-saldo",
};

/**
 * Periode + status, applied SERVER-SIDE (they go into the URL → into the SQL `where`). A filter that
 * only trimmed the 20 rows currently on screen would be worse than no filter at all: it would look
 * like it worked and quietly hide the other 600 matches.
 */
export function SaldoFilters({
  tab,
  today,
  filters,
  total,
}: {
  tab: SaldoTab;
  /** Merchant's (WIB) today, from the server. */
  today: string;
  filters: LedgerFilters;
  /** rows matching the current filters, across every page */
  total: number;
}) {
  const { filter } = useSaldoUrl();
  const [busy, start] = useActionTransition();

  const status = filters.status ?? "semua";
  // A link may carry one end only (older bookmarks): the open end reads as "to today" / "from it".
  const picked: PickedRange =
    !filters.from && !filters.to
      ? { preset: "all", span: null }
      : (() => {
          const span = { from: filters.from ?? filters.to!, to: filters.to ?? today };
          return { preset: matchPreset(span, today), span };
        })();
  const active = !!filters.from || !!filters.to || status !== "semua";

  const download = () =>
    start(async () => {
      try {
        const rows = await fetchExportRows(tab, {
          from: filters.from,
          to: filters.to,
          status: filters.status,
        });
        if (!rows.length) {
          toast.error("Tidak ada baris untuk diekspor.");
          return;
        }
        const period = filters.from || filters.to ? `-${filters.from ?? "awal"}_${filters.to ?? "kini"}` : "";
        exportCsv(`${CSV_NAME[tab]}${period}`, rows);
        toast.success(`${rows.length} baris diekspor.`);
      } catch (error) {
        toast.error(refusalOr(error, "Gagal mengekspor CSV."));
      }
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Periode — the shared Ads-Manager-style picker. It writes BOTH ends to the URL (or neither,
          for "Semua waktu"); the server filters in SQL. */}
      <DateRangePicker
        size="sm"
        align="start"
        today={today}
        allowAllTime
        value={picked}
        onApply={(v) => filter(v.span ? { dari: v.span.from, sampai: v.span.to } : { dari: undefined, sampai: undefined })}
      />

      {/* Status is a property of a LEDGER MOVEMENT, so it is only offered where it means something.
          "Dana dalam proses" is already the `pending` slice by definition, and a payout carries its
          own lifecycle (menunggu/diproses/selesai) — offering this control there would be a dead
          knob the merchant learns to distrust. */}
      {tab === "mutasi" && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" className="gap-2">
                <span className="text-muted-foreground">Status:</span>
                <span className="font-medium">{LEDGER_STATUS_LABEL[status]}</span>
                <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
              </Button>
            }
          />
          <DropdownMenuContent align="start" className="w-52">
            {STATUSES.map((s) => {
              const Icon = STATUS_ICON[s];
              return (
                <DropdownMenuItem key={s} onClick={() => filter({ status: s === "semua" ? undefined : s })}>
                  <Icon aria-hidden />
                  <span className="flex-1">{LEDGER_STATUS_LABEL[s]}</span>
                  {s === status && <><Check aria-hidden className="size-4 text-primary" /><span className="sr-only">(dipilih)</span></>}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {active && (
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground"
          onClick={() => filter({ dari: undefined, sampai: undefined, status: undefined })}
        >
          <X aria-hidden className="size-3.5" /> Reset
        </Button>
      )}

      <div className="ml-auto flex items-center gap-3">
        <span className="text-xs text-muted-foreground tabular-nums">{total} baris</span>
        {/* Exports the whole FILTERED set, not the visible page. */}
        <Button variant="outline" size="sm" className="gap-1.5" onClick={download} disabled={busy || total === 0}>
          {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Download aria-hidden className="size-4" />} Ekspor CSV
        </Button>
      </div>
    </div>
  );
}
