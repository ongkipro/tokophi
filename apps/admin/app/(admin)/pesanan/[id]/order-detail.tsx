"use client";

import { refusalOr } from "@/lib/gate-error";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import { ConfirmDelete } from "@tokophi/ui/admin/confirm-delete";
import { SHIPPING_SERVICE } from "@tokophi/lib/provider-label";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Printer,
  PackageCheck,
  Truck,
  CheckCircle2,
  Check,
  XCircle,
  ClipboardList,
  CreditCard,
  MapPin,
  Store,
  Copy,
  ScanBarcode,
  Undo2,
  AlertTriangle,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  CreditCardIcon,
  HistoryIcon,
  PackageIcon,
  TruckIcon,
  UsersIcon,
} from "lucide-react";

import { toast } from "sonner";
import { setOrderStatus } from "@/lib/actions/orders";
import { orderStatusRefusalMessage } from "@/lib/order-status-refusal";
import type { OrderReturn } from "./return-info";
import {
  getShippingRates,
  createShipment,
  trackShipment,
  cancelShipment,
  type Rate,
  type TrackResult,
} from "@/lib/actions/shipping";
import {
  buildLabelHtml,
  composeSenderLine,
  formatWeight,
} from "@/components/admin/pesanan/shipping-label";
import { createOrderPayment } from "@/lib/actions/payments";
import { markTransferPaid } from "@/lib/actions/transfer-payment";
import { paidAfterCancel } from "@/lib/paid-after-cancel";
import {
  checkAutolarisOrderPayment,
  confirmAutolarisPaymentManual,
} from "@/lib/actions/plugins";
import { payMengantarShipping } from "@/lib/actions/mengantar";
import type { OrderDetail as OrderDetailData } from "@/lib/data/order-detail";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@tokophi/ui/dialog";
import { useStoreName } from "@/components/admin/store-context";
import { useCan } from "@/components/admin/permissions";
import { OrderStatusBadge } from "@/components/admin/order-status";
import { ProductThumb } from "@/components/admin/product-thumb";
import { promoLabel } from "@tokophi/lib/affiliate";
import { IDR, timeAgo, waLink } from "@tokophi/lib/format";
import type { Order, OrderStatus } from "@/lib/types/domain";

import { Card, CardHeader, CardTitle, CardContent } from "@tokophi/ui/card";
import {
  COMMISSION_POST_PAID_WARNING,
  COMMISSION_STATE,
  isCommissionPostPaidReversed,
} from "@/lib/commission-state";
import { Alert, AlertDescription, AlertTitle } from "@tokophi/ui/alert";
import { Badge } from "@tokophi/ui/badge";
import { Button } from "@tokophi/ui/button";
import { Separator } from "@tokophi/ui/separator"
import { KelolaOrderPanel } from "@/components/admin/kelola-order-panel";
import { Textarea } from "@tokophi/ui/textarea";
import { Avatar, AvatarFallback } from "@tokophi/ui/avatar";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@tokophi/ui/table";

// The COD fee the aggregator deducts from the merchant's COD payout (N31) — the number every rate
// response already carried while nothing displayed it. Generic wording only: the provider's brand
// stays hidden from merchants (ADR 0004). Nothing to say ⇒ null, never "Rp0".
function codFeeLabel(fee: Rate["codFee"]): string | null {
  if (fee.amount !== null) return `Biaya COD +${IDR(fee.amount)}`;
  if (fee.pct !== null) {
    const p = `${fee.pct.toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`;
    return fee.minimum !== null
      ? `Biaya COD ${p} (min ${IDR(fee.minimum)})`
      : `Biaya COD ${p}`;
  }
  return null;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

// ------- timeline -------

const EMAIL_KIND: Record<string, string> = { diterima: "pesanan diterima", dibayar: "pembayaran diterima", dikirim: "paket dikirim", batal: "pesanan dibatalkan" };
const EMAIL_STATUS: Record<string, string> = { antre: "Antre", terkirim: "Terkirim", gagal: "Gagal", dilewati: "Tidak dikirim" };
const TIMELINE = [
  {
    key: "dibuat",
    label: "Pesanan dibuat",
    desc: "Pesanan masuk dan menunggu diproses",
    icon: ClipboardList,
  },
  {
    key: "proses",
    label: "Diproses",
    desc: "Pesanan sedang disiapkan",
    icon: PackageCheck,
  },
  {
    key: "kirim",
    label: "Dikirim",
    desc: "Paket dalam perjalanan",
    icon: Truck,
  },
  {
    key: "selesai",
    label: "Selesai",
    desc: "Pesanan diterima pelanggan",
    icon: CheckCircle2,
  },
] as const;

// Index of the current step (0-based) per status.
function currentStep(status: OrderStatus): number {
  switch (status) {
    case "baru":
      return 0;
    case "diproses":
      return 1;
    case "dikirim":
      return 2;
    case "selesai":
      return 3;
    case "batal":
      return -1;
    // The parcel shipped and came back — it is NOT a step on the happy path, and it is not `batal`
    // either (that one never left). -1 drops it out of the pipeline, same as a cancellation.
    case "retur":
      return -1;
  }
}

// Right-side primary action per status.
function primaryAction(
  status: OrderStatus,
  canProcess: boolean,
  booked: boolean,
): {
  label: string;
  icon: typeof PackageCheck;
  toast: string;
  next: OrderStatus;
  manual?: boolean;
} | null {
  switch (status) {
    case "baru":
      return canProcess
        ? {
            label: "Proses pesanan",
            icon: PackageCheck,
            toast: "Pesanan mulai diproses",
            next: "diproses",
          }
        : null;
    case "diproses":
      return {
        label: booked ? "Tandai dikirim" : "Tandai dikirim (manual)",
        icon: Truck,
        toast: "Pesanan ditandai dikirim",
        next: "dikirim",
        manual: !booked,
      };
    case "dikirim":
      return {
        label: "Tandai selesai",
        icon: CheckCircle2,
        toast: "Pesanan ditandai selesai",
        next: "selesai",
      };
    default:
      return null;
  }
}

// ------- component -------

const DEFAULT_RETURN_REASON = "Pembeli menolak paket";

export function OrderDetail({
  order,
  detail,
  orderReturn,
  paymentChannels = [],
}: {
  order: Order;
  detail: OrderDetailData;
  orderReturn: OrderReturn | null;
  paymentChannels?: { code: string; label: string }[];
}) {
  // Everything below is REAL: `detail` comes from order_line_items / orders / customers /
  // customer_addresses / payments.
  const { lines, money, shipment, buyer, emails, address, payment, paymentAttempts, refund, affiliate, sender, financial } =
    detail;
  // The order's own destination (orders.city/province) — the only city this parcel is tied to.
  const destination =
    [shipment.city, shipment.province].filter(Boolean).join(", ") ||
    "Kota tujuan tidak tercatat";
  // A saved address only counts as this parcel's address when its city matches the order's.
  const usableAddress =
    address?.street && address.cityMatchesOrder ? address : null;
  const step = currentStep(order.status);
  const cancelled = order.status === "batal";
  const returned = order.status === "retur";
  const isTerminal = cancelled || returned || order.status === "selesai";
  // The buyer paid (a gateway callback/Advice that landed after the cancel, or a transfer marked paid)
  // on an order that is now terminal. Since SOM-6a nothing else on this page says the money must go
  // back — `lib/paid-after-cancel.ts` decides; the payment card renders it.
  const refundWarning = paidAfterCancel({
    orderStatus: order.status,
    payment: payment ? { status: payment.status, method: payment.method, provider: payment.provider } : null,
    hasRefundRecord: refund != null,
  });

  // Two DIFFERENT facts, deliberately not collapsed into one:
  //   booked   — the courier aggregator accepted the pickup request (orders.ka_order_id).
  //   hasResi  — a COURIER issued a waybill (orders.awb). This is what a label needs.
  // A booking without a waybill is the normal state right after "Buat Pengiriman"; the AWB arrives
  // when the courier accepts the parcel and is synced by "Lacak".
  const booked = !!shipment.kaOrderId || !!shipment.awb;
  const hasResi = !!shipment.awb;
  const totalQty = lines.reduce((a, l) => a + l.qty, 0);
  const isCod = payment?.method === "cod";
  const isTransfer = payment?.method === "transfer";
  const canBookShipment = isCod || detail.paid || payment?.status === "berhasil";
  // A gateway bill (VA/QRIS/DANA) exists only when the payments row carries a channel code.
  const hasBill = !!payment?.channelCode;
  // PAY-RETRY + O-17: a bill still `menunggu` but past its window is dead — re-billable, same rule
  // the server applies in `createOrderPayment` (lib/pay-retry.ts). Manual transfers, COD orders,
  // and terminal orders (`batal`/`retur`/`selesai`) can never open a gateway bill.
  const canBill =
    !isTransfer &&
    !isCod &&
    !isTerminal &&
    (!payment ||
      payment.status === "gagal" ||
      payment.expired ||
      (!hasBill && payment.status !== "berhasil"));
  const canMarkTransferPaid =
    isTransfer &&
    payment?.status === "menunggu" &&
    order.status !== "batal" &&
    order.status !== "retur";

  const action = primaryAction(order.status, canBookShipment, booked);
  const router = useRouter();
  const canWrite = useCan("orders:write");
  const [pending, startTransition] = useActionTransition();
  const advance = () => {
    if (!action) return;
    startTransition(async () => {
      try {
        const res = await setOrderStatus(order.id, action.next);
        if (res.applied) toast.success(action.toast);
        else toast.error(orderStatusRefusalMessage(res.reason));
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal memperbarui status pesanan"));
      } finally {
        setConfirmOpen(false);
      }
    });
  };
  // `selesai` is terminal and releases the money to Saldo (and books a COD order as collected).
  // It ran on one click; it now asks first, like the list's "Selesaikan".
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  // O-17: cancel an active order directly from order detail (works on phone & desktop) behind
  // ConfirmDelete with the exact same honest consequences as `pesanan-client.tsx`.
  const [cancelOrderOpen, setCancelOrderOpen] = React.useState(false);
  const cancelOrderDescription = [
    "Pesanan dibatalkan dan stok dikembalikan.",
    detail.paid && !isCod
      ? "Pembeli sudah membayar — dananya dicatat untuk dikembalikan ke pembeli."
      : "Tagihan yang belum dibayar ditutup.",
    ...(booked
      ? ["Pengiriman yang sudah dibooking TIDAK ikut dibatalkan — batalkan dulu di kartu Pengiriman."]
      : []),
    "Status ini tidak bisa dikembalikan.",
  ].join(" ");
  const cancelOrder = () => {
    startTransition(async () => {
      try {
        const res = await setOrderStatus(order.id, "batal");
        if (res.applied) toast.success("Pesanan dibatalkan.");
        else toast.error(orderStatusRefusalMessage(res.reason));
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal membatalkan pesanan"));
      } finally {
        setCancelOrderOpen(false);
      }
    });
  };

  // SOM-1b: Seller confirms receipt of a manual bank transfer via explicit dialog.
  const [confirmPaidOpen, setConfirmPaidOpen] = React.useState(false);
  const [markingPaid, startMarkPaid] = useActionTransition();
  const [checkingAl, startCheckAl] = useActionTransition();
  const [confirmAlManualOpen, setConfirmAlManualOpen] = React.useState(false);
  const [markingAlManual, startMarkAlManual] = useActionTransition();
  const canReconcileAutolaris =
    payment?.provider === "autolaris" &&
    payment.status !== "berhasil" &&
    !isTerminal;

  const confirmMarkTransferPaid = () => {
    startMarkPaid(async () => {
      try {
        const res = await markTransferPaid(order.id);
        if (res.ok) {
          toast.success("Pembayaran transfer ditandai lunas.");
          setConfirmPaidOpen(false);
          router.refresh();
        } else {
          toast.error(res.error);
          setConfirmPaidOpen(false);
          router.refresh();
        }
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menandai pembayaran lunas"));
      }
    });
  };

  const handleCheckAutolaris = () => {
    startCheckAl(async () => {
      try {
        const res = await checkAutolarisOrderPayment(order.id);
        if (res.paid) {
          toast.success(res.message);
          router.refresh();
        } else {
          toast.info(res.message, { duration: 8000 });
        }
      } catch (error) {
        toast.error(refusalOr(error, "Gagal memeriksa status pembayaran ke AutoLaris"));
      }
    });
  };

  const handleConfirmAutolarisManual = () => {
    startMarkAlManual(async () => {
      try {
        const res = await confirmAutolarisPaymentManual(order.id);
        if (res.ok) {
          toast.success(res.message);
          setConfirmAlManualOpen(false);
          router.refresh();
        } else {
          toast.error(res.message);
        }
      } catch (error) {
        toast.error(refusalOr(error, "Gagal mengonfirmasi pembayaran"));
      }
    });
  };

  // ---- Retur (paket kembali) ----
  // Only a parcel that actually left the gudang can come back, so this is offered on `dikirim`
  // only. It is NOT cosmetic: setOrderStatus(…, "retur") puts the stock back on the shelf and
  // fails any still-pending payment (a refused COD parcel = cash never collected) — hence the
  // explicit confirm dialog rather than a one-click status flip.
  const canReturn = order.status === "dikirim";
  const [returnOpen, setReturnOpen] = React.useState(false);
  const [returnReason, setReturnReason] = React.useState(DEFAULT_RETURN_REASON);
  const markReturned = () => {
    startTransition(async () => {
      try {
        const res = await setOrderStatus(
          order.id,
          "retur",
          returnReason.trim() || DEFAULT_RETURN_REASON,
        );
        // 🔴 THE MOST EXPENSIVE TOAST ON THIS SCREEN. It names a physical fact — the goods are back
        // on the shelf — so it may only be said when the state machine says it applied. On a refusal
        // the dialog STAYS OPEN: closing it would read as "done", and the merchant needs to see the
        // message next to the button they pressed.
        if (!res.applied) {
          toast.error(orderStatusRefusalMessage(res.reason));
          router.refresh();
          return;
        }
        setReturnOpen(false);
        toast.success("Pesanan ditandai retur — stok dikembalikan.");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menandai retur"));
      }
    });
  };

  // live shipping rates from KiriminAja (platform-managed aggregator)
  const [rateOpen, setRateOpen] = React.useState(false);
  const [ratePending, startRate] = useActionTransition();
  const [rates, setRates] = React.useState<Rate[]>([]);
  const [rateMeta, setRateMeta] = React.useState<{
    origin?: string;
    destination?: string;
  }>({});
  // COD is offered here only when the store's own switch (Pengaturan → Jasa Kirim) + the platform
  // allow it; the rates response carries the effective flag per service (lib/cod.ts).
  const [codAvailable, setCodAvailable] = React.useState(false);
  const checkOngkir = () => {
    startRate(async () => {
      // The order number is ALL the server needs — and all it will accept. It prices against the
      // order's own KiriminAja district (`orders.ship_district_id`: the one the shopper picked and
      // paid ongkir for) and the real summed weight of its line items. This screen used to also
      // post `weightGrams: (totalQty || 2) * 500` and `destinationCity: order.city`, and both were
      // guesses the booking then contradicted — one parcel, two different numbers.
      const r = await getShippingRates({
        orderNumber: order.id.replace("#", ""),
      });
      if (r.ok) {
        setRates(r.rates);
        setRateMeta({ origin: r.origin, destination: r.destination });
        setCodAvailable(!!r.codEnabled);
        if (!r.codEnabled) setCodShipment(false);
        setRateOpen(true);
      } else {
        toast.error(r.error ?? "Gagal cek ongkir");
      }
    });
  };

  // Book a real KiriminAja shipment from a chosen rate.
  //
  // On success this persists the booking reference + courier and moves the order to `dikirim`. It
  // does NOT necessarily produce a resi: KiriminAja returns `awb: null` until a courier accepts the
  // pickup. The toast says which of the two happened, because the difference decides whether the
  // merchant can print a label — telling them "resi dibuat" when no resi exists is the lie this
  // whole flow was rebuilt to remove.
  const [makingRate, setMakingRate] = React.useState<string | null>(null);
  const [confirmRate, setConfirmRate] = React.useState<Rate | null>(null);
  const confirmDelta = confirmRate
    ? Math.round(confirmRate.cost) - financial.shippingCharged
    : 0;
  const confirmDebit = Math.max(0, confirmDelta);
  const confirmMargin = Math.max(0, -confirmDelta);
  const [insureShipment, setInsureShipment] = React.useState(false);
  // Seeded from the ORDER, not defaulted to false. Unseeded, a genuine COD parcel was booked telling
  // the courier to collect 0 — and "Tandai selesai" then credited the merchant the full sale as
  // withdrawable for cash nobody collected. It is now a mirror of the fact, not an independent switch:
  // `createShipment` derives the real value and REFUSES a booking that disagrees with it.
  const [codShipment, setCodShipment] = React.useState(isCod);
  const [senderError, setSenderError] = React.useState<string | null>(null);
  const makeShipment = (rate: Rate) => {
    setMakingRate(rate.code + rate.type);
    setSenderError(null);
    startRate(async () => {
      const r = await createShipment({
        orderNumber: order.id.replace("#", ""),
        service: rate.code,
        serviceType: rate.type,
        serviceName: rate.service,
        cost: rate.cost,
        insurance: insureShipment,
        cod: codShipment,
      });
      setMakingRate(null);
      if (r.ok) {
        setRateOpen(false);
        setConfirmRate(null);
        if (r.destinationGuessed) {
          // The order predates the address snapshot, so the district was fuzzy-matched from its city
          // name. That match once turned "Surabaya" into "Bandar Surabaya, LAMPUNG". The booking has
          // already gone out — the merchant cannot approve it, only check it — so this stays on
          // screen far longer than a success toast and names the district we actually picked.
          toast.warning("Tujuan pengiriman ditebak dari nama kota", {
            description: `Pesanan ini tidak menyimpan kecamatan tujuan, jadi kurir dibooking ke “${r.destinationGuessed}”. Periksa apakah itu benar — kalau salah, batalkan pengiriman ini sebelum kurir menjemput.`,
            duration: 20000,
          });
        }
        if (r.awb) {
          toast.success(`Pengiriman dibuat — resi ${r.awb}`);
        } else {
          toast.success("Pengiriman dibooking ke kurir.", {
            description:
              // The poller fills this on its own (see massal-client) — "Lacak" is the shortcut.
              "Kurir belum menerbitkan nomor resi. Resi muncul sendiri begitu kurir menerima pesanan; “Lacak” hanya mempercepat. Label bisa dicetak setelah resi terbit.",
            duration: 8000,
          });
        }
        // The courier's own pickup slot, when the provider schedules one — the seller has to have the
        // parcel ready by then.
        if (r.pickupAt) toast.info(`Kurir dijadwalkan menjemput ${r.pickupAt}.`, { duration: 12000 });
        router.refresh();
      } else if (r.senderIncomplete) {
        // The single most common blocker, and the one the merchant can actually fix. Keep it on
        // screen (not just a transient toast) and point at the exact page.
        setSenderError(r.error ?? "Alamat pengirim belum lengkap.");
        toast.error("Alamat pengirim belum lengkap", {
          description: r.error,
          action: {
            label: "Buka Pengaturan",
            onClick: () => router.push("/pengaturan"),
          },
          duration: 10000,
        });
      } else {
        toast.error(r.error ?? "Gagal membuat pengiriman", { duration: 8000 });
      }
    });
  };

  // cancel / void the shipment
  const [cancelling, setCancelling] = React.useState(false);
  // The same in-app confirm as "Tandai selesai" — the browser's own `confirm()` was an unstyled,
  // English-buttoned box on the one Seller action that voids a waybill (UI-UNIFY 4b).
  const [cancelAsk, setCancelAsk] = React.useState(false);
  const cancelNow = () => {
    setCancelAsk(false);
    setCancelling(true);
    startRate(async () => {
      const r = await cancelShipment(order.id.replace("#", ""));
      setCancelling(false);
      if (r.ok) {
        toast.info(
          r.pending
            ? "Permintaan pembatalan dikirim. Resi dan debit ongkir tetap tercatat sampai kurir mengonfirmasi."
            : "Pengiriman dibatalkan.",
        );
        router.refresh();
      } else toast.error(r.error ?? "Gagal membatalkan pengiriman");
    });
  };

  // Poll KiriminAja tracking → show the real response and sync the courier AWB the moment it
  // exists. The result is rendered in a dialog rather than flashed as a toast: the tracking
  // history IS the answer to "where is my parcel", and throwing it away to show a one-line toast
  // was the reason this button felt like a placeholder.
  const [tracking, setTracking] = React.useState(false);
  const [trackOpen, setTrackOpen] = React.useState(false);
  const [track, setTrack] = React.useState<TrackResult | null>(null);
  const trackNow = () => {
    setTracking(true);
    startRate(async () => {
      const r = await trackShipment(order.id.replace("#", ""));
      setTracking(false);
      setTrack(r);
      setTrackOpen(true);
      if (r.ok && r.awb) router.refresh(); // a resi may have just landed → re-read the order
    });
  };

  // DEMO/SANDBOX ONLY — "Cetak resi" itself stamps a placeholder AWB then prints when there is no real
  // resi yet (see printLabel). The action refuses in production; the button path only runs when allowed.

  // Create a real payment bill (VA/QRIS/DANA) for this order via the platform PSP.
  const [billOpen, setBillOpen] = React.useState(false);
  const [billIntentChannel, setBillIntentChannel] = React.useState<string | null>(
    null,
  );
  const [billTerminalFailure, setBillTerminalFailure] =
    React.useState(false);
  const billIntent = React.useRef<{
    requestKey: string;
    channelCode: string;
  } | null>(null);
  const openBill = () => {
    // Closing and deliberately reopening after a persisted terminal failure starts a new intent.
    // Ordinary retries (including a concurrent/in-progress response) retain the exact same key.
    if (billTerminalFailure) {
      billIntent.current = null;
      setBillIntentChannel(null);
      setBillTerminalFailure(false);
    }
    setBillOpen(true);
  };
  const createBill = (channelCode: string) => {
    if (!billIntent.current) {
      billIntent.current = {
        // ⚠️ THIS KEY IS SENT TO THE PROVIDER AS `reff_id`, WHICH THE VENDOR CAPS AT 30 CHARACTERS
        // (h2h-api.md §7). A UUID is 36 — over the cap on every seller-created bill, and whether the
        // provider rejects or silently truncates, a truncated reff can never be reconciled. 20 chars:
        // 16 hex of randomness (64 bits) behind a short tag, and still ≥ 16 so `createOrderPayment`'s
        // own length floor accepts it. Retries of ONE intent reuse it; that contract is unchanged.
        requestKey: `SB-${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("")}`,
        channelCode,
      };
      setBillIntentChannel(channelCode);
    }
    const intent = billIntent.current;
    startRate(async () => {
      const r = await createOrderPayment(
        order.id.replace("#", ""),
        intent.channelCode,
        intent.requestKey,
      );
      if (r.ok) {
        toast.success("Tagihan pembayaran dibuat.");
        setBillOpen(false);
        router.refresh();
        return;
      }
      toast.error(r.error);
      if (r.terminal) {
        setBillTerminalFailure(true);
        setBillOpen(false);
        router.refresh();
      }
    });
  };
  // Task 8.31 — `refunds.status`. "Menunggu" = we owe it and nobody has started the transfer yet.
  const REFUND_STATUS = {
    menunggu: { label: "Refund menunggu", tone: "warning" },
    diproses: { label: "Refund diproses", tone: "info" },
    selesai: { label: "Refund selesai", tone: "success" },
    gagal: { label: "Refund ditolak", tone: "destructive" },
  } as const;
  const PAY_STATUS = {
    berhasil: { label: "Dibayar", tone: "success" },
    menunggu: { label: "Menunggu pembayaran", tone: "warning" },
    gagal: { label: "Gagal / kedaluwarsa", tone: "destructive" },
    // PAY-RETRY: still `menunggu` in the row, past its window — derived, never stored.
    kedaluwarsa: { label: "Kedaluwarsa", tone: "secondary" },
  } as const;

  // Print a shipping label (resi) → browser print dialog (Save as PDF / thermal 100×150mm).
  //
  // Hard requirement: a REAL `orders.awb`. Not the KiriminAja booking reference, not the order
  // number, not a placeholder. A label is the thing a courier scans; a number no courier issued
  // makes the parcel undeliverable while looking perfectly fine on the desk. So when the AWB is
  // missing we refuse and explain, and the barcode itself is a genuine Code 128-B encoding of that
  // exact AWB (see components/admin/pesanan/shipping-label.ts).
  const storeName = useStoreName();

  // Build the thermal label for a given awb/courier and write it into `win` (an already-open window,
  // so it survives the popup blocker across an await) or a fresh one.
  const writeLabel = (awb: string, courier: string, win: Window | null) => {
    // Street only when the saved address actually belongs to this order's city; otherwise the
    // label carries the destination the order recorded and nothing more. The kodepos rides in its
    // OWN LabelInput slot (destinationPostcode), not glued into this string.
    const dest = usableAddress
      ? [usableAddress.street, usableAddress.city, usableAddress.province]
          .filter(Boolean)
          .join(", ")
      : destination;
    let html: string;
    try {
      html = buildLabelHtml({
        awb,
        courier,
        serviceName: shipment.serviceName ?? shipment.serviceType,
        orderNumber: order.id,
        storeName,
        senderLine: sender ? composeSenderLine(sender) : null,
        senderPhone: sender?.phone ?? null,
        senderPostcode: sender?.postcode ?? null,
        recipient: usableAddress?.recipient ?? buyer?.name ?? order.customer,
        destination: dest,
        destinationPostcode: usableAddress?.postcode ?? null,
        recipientPhone: usableAddress?.phone ?? buyer?.phone ?? null,
        kaOrderId: shipment.kaOrderId,
        sortingCode: shipment.sortingCode,
        cod: isCod,
        totalLabel: IDR(money.total),
        paymentLabel: payment?.methodLabel ?? "Belum ada pembayaran",
        items: lines.map((l) => ({
          qty: l.qty,
          title: l.title,
          variant: l.variant,
          priceLabel: IDR(l.price),
        })),
        totalQty,
        weightLabel: formatWeight(shipment.weightGrams),
      });
    } catch (error) {
      if (win) win.close();
      toast.error(refusalOr(error, "Label tidak bisa dibuat — nomor resi tidak valid."));
      return;
    }
    const w = win ?? window.open("", "_blank", "width=460,height=700");
    if (!w) {
      toast.error("Popup diblokir — izinkan popup untuk mencetak resi.");
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  const printLabel = () => {
    // Real resi → print directly.
    if (shipment.awb && shipment.courier) {
      writeLabel(shipment.awb, shipment.courier, null);
      return;
    }
    toast.error("Belum ada nomor resi — label tidak bisa dicetak.", {
      description: booked
        ? "Pengiriman sudah dibooking, tapi kurir belum menerbitkan resi. Resi muncul sendiri begitu kurir menerima pesanan — “Lacak” hanya mempercepat."
        : "Buat pengiriman dulu lewat “Cek Ongkir” → pilih layanan → Buat.",
      duration: 8000,
    });
  };

  return (
    <div>
      {/* Top bar */}
      <div className="mb-5 flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            nativeButton={false}
            render={<Link href="/pesanan" />}
            aria-label="Kembali ke Pesanan"
          >
            <ArrowLeft />
          </Button>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              <Link href="/pesanan" className="hover:underline">
                Pesanan
              </Link>
            </p>
            <div className="flex items-center gap-2.5">
              <h1 className="truncate font-mono text-xl font-bold tracking-tight">
                {order.id}
              </h1>
              <OrderStatusBadge status={order.status} />
              {/* ALONGSIDE the status, never instead of it: the order really is still `dikirim` —
                  the parcel is out, it just is not moving. The detail (kurir's reason + since when)
                  lives in the Pengiriman card; this is the "something is wrong here" marker you see
                  before you read anything else. */}
              {shipment.problemAt && (
                <span
                  className="inline-flex items-center gap-1 rounded-md bg-destructive/15 px-2 py-0.5 text-xs font-medium text-destructive"
                  title={
                    shipment.problemNote ??
                    "Kurir melaporkan kendala pengiriman."
                  }
                >
                  <AlertTriangle className="size-3.5" /> Kendala pengiriman
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && !isTerminal && (
            <Button
              variant={order.status === "diproses" && !booked && canBookShipment ? "default" : "outline"}
              onClick={checkOngkir}
              disabled={ratePending || !canBookShipment}
              title={
                canBookShipment
                  ? undefined
                  : "Pesanan prepaid hanya dapat dikirim setelah pembayaran berhasil."
              }
            >
              <Truck className="size-4" />{" "}
              {ratePending
                ? "Cek ongkir…"
                : canBookShipment
                  ? "Cek Ongkir"
                  : "Menunggu pembayaran"}
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={printLabel}
            disabled={!hasResi}
            title={
              hasResi
                ? `Cetak label resi ${shipment.awb}`
                : booked
                  ? "Pengiriman sudah dibooking, tapi kurir belum menerbitkan nomor resi — klik Lacak"
                  : "Belum ada resi — buat pengiriman dulu"
            }
          >
            <Printer /> Cetak resi
          </Button>
          {canReturn && canWrite && (
            <Button
              variant="outline"
              className="text-warning hover:text-warning"
              disabled={pending}
              onClick={() => {
                setReturnReason(DEFAULT_RETURN_REASON);
                setReturnOpen(true);
              }}
            >
              <Undo2 /> Tandai retur
            </Button>
          )}
          {canWrite && !isTerminal && (
            <Button
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={pending}
              onClick={() => setCancelOrderOpen(true)}
            >
              <XCircle /> Batalkan
            </Button>
          )}
          {action && canWrite && (
            <Button
              variant={action.manual ? "outline" : "default"}
              title={
                action.manual
                  ? "Ubah status tanpa booking kurir — gunakan Cek Ongkir untuk booking pengiriman"
                  : undefined
              }
              onClick={action.next === "selesai" ? () => setConfirmOpen(true) : advance}
              disabled={pending}
            >
              <action.icon /> {action.label}
            </Button>
          )}
          <ConfirmDelete
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="Tandai pesanan selesai?"
            description="Lakukan hanya kalau paket sudah diterima pembeli. Status ini tidak bisa dikembalikan (selain lewat retur)."
            confirmLabel="Ya, selesaikan"
            onConfirm={advance}
            pending={pending}
          />
          <ConfirmDelete
            open={cancelOrderOpen}
            onOpenChange={setCancelOrderOpen}
            title={`Batalkan ${order.id}?`}
            description={cancelOrderDescription}
            confirmLabel="Ya, batalkan pesanan"
            onConfirm={cancelOrder}
            pending={pending}
          />
        </div>
      </div>

      {/* Body */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* MAIN */}
        <div className="flex flex-col gap-5 lg:col-span-2">
          {/* Item pesanan */}
          <Card>
            <CardHeader>
              <CardTitle><PackageIcon aria-hidden />Item pesanan</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[48%]">Produk</TableHead>
                    <TableHead className="text-center">Qty</TableHead>
                    <TableHead className="text-right max-sm:hidden">Harga</TableHead>
                    <TableHead className="text-right">Subtotal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((l, i) => (
                    <TableRow key={i} className="hover:bg-transparent">
                      <TableCell className="max-w-md">
                        <div className="flex items-center gap-3">
                          <ProductThumb
                            src={l.image ?? undefined}
                            emoji={l.emoji ?? "📦"}
                            alt={l.title}
                            className="size-10"
                            emojiClassName="text-lg"
                          />
                          <div className="min-w-0 flex-1 leading-tight">
                            <div
                              className="line-clamp-2 whitespace-normal break-words font-medium"
                              title={l.title}
                            >
                              {l.title}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {l.variant ?? "Tanpa varian"}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-center tabular-nums text-muted-foreground">
                        {l.qty}
                      </TableCell>
                      <TableCell className="text-right max-sm:hidden tabular-nums text-muted-foreground">
                        {IDR(l.price)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {IDR(l.total)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {lines.length === 0 && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={4}
                        className="py-8 text-center text-muted-foreground"
                      >
                        Pesanan ini tidak punya baris item.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>

              <Separator className="my-4" />

              {/* summary — every figure below is a stored column, nothing is back-solved */}
              <div className="ml-auto max-w-xs space-y-1.5 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{IDR(money.subtotal)}</span>
                </div>
                {money.discount > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Diskon</span>
                    <span className="tabular-nums">
                      - {IDR(money.discount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-muted-foreground">
                  <span>Ongkos kirim</span>
                  <span className="tabular-nums">
                    {money.shipping === 0
                      ? "Belum ada ongkir"
                      : IDR(money.shipping)}
                  </span>
                </div>
                {money.tax > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>{money.taxInclusive ? "Termasuk PPN" : "PPN"}</span>
                    <span className="tabular-nums">{IDR(money.tax)}</span>
                  </div>
                )}
                <Separator className="my-1.5" />
                <div className="flex justify-between pt-0.5 text-base font-semibold">
                  <span>Total</span>
                  <span className="tabular-nums">{IDR(money.total)}</span>
                </div>
              </div>

              {/* A discrepancy is information — surface it, do not paper over it. */}
              {money.mismatch && (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                  <div className="space-y-0.5 text-muted-foreground">
                    <div className="font-medium text-warning">
                      Angka pesanan ini tidak cocok
                    </div>
                    <div>
                      Jumlah baris item:{" "}
                      <span className="tabular-nums text-foreground">
                        {IDR(money.lineSum)}
                      </span>{" "}
                      · subtotal tersimpan:{" "}
                      <span className="tabular-nums text-foreground">
                        {IDR(money.subtotal)}
                      </span>
                    </div>
                    <div>
                      {money.taxInclusive
                        ? "Subtotal − diskon + ongkir (PPN termasuk)"
                        : "Subtotal − diskon + ongkir + pajak"}{" "}
                      ={" "}
                      <span className="tabular-nums text-foreground">
                        {IDR(money.computedTotal)}
                      </span>{" "}
                      · total tersimpan:{" "}
                      <span className="tabular-nums text-foreground">
                        {IDR(money.total)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Linimasa */}
          <Card>
            <CardHeader>
              <CardTitle><HistoryIcon aria-hidden />Linimasa</CardTitle>
            </CardHeader>
            <CardContent>
              {returned ? (
                <div className="flex items-start gap-3 rounded-lg border border-warning/25 bg-warning/5 p-3">
                  <Undo2 className="mt-0.5 size-5 shrink-0 text-warning" />
                  <div className="space-y-1 text-sm">
                    <div className="font-medium text-warning">
                      Paket kembali (retur)
                    </div>
                    <div className="text-muted-foreground">
                      Alasan:{" "}
                      <span className="text-foreground">
                        {orderReturn?.reason ?? DEFAULT_RETURN_REASON}
                      </span>
                    </div>
                    <div className="text-muted-foreground">
                      Kembali pada:{" "}
                      <span className="text-foreground">
                        {orderReturn?.returnedAtLabel ?? "Waktu tidak tercatat"}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Stok sudah dikembalikan dan tagihan yang belum dibayar
                      ditandai gagal.
                    </div>
                  </div>
                </div>
              ) : cancelled ? (
                <div className="flex items-center gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3">
                  <XCircle className="size-5 text-destructive" />
                  <div className="text-sm">
                    <div className="font-medium text-destructive">
                      Pesanan dibatalkan
                    </div>
                    <div className="text-muted-foreground">
                      Transaksi tidak dilanjutkan.
                    </div>
                  </div>
                </div>
              ) : (
                <ol className="relative">
                  {TIMELINE.map((t, i) => {
                    const done = i < step;
                    const isCurrent = i === step;
                    const Icon = t.icon;
                    const last = i === TIMELINE.length - 1;
                    return (
                      <li key={t.key} className="flex gap-3">
                        <div className="flex flex-col items-center">
                          <div
                            className={
                              "flex size-8 shrink-0 items-center justify-center rounded-full border " +
                              (done
                                ? "border-primary bg-primary text-primary-foreground"
                                : isCurrent
                                  ? "border-primary bg-primary/10 text-primary"
                                  : "border-border bg-background text-muted-foreground")
                            }
                          >
                            {done ? (
                              <Check className="size-4" />
                            ) : (
                              <Icon className="size-4" />
                            )}
                          </div>
                          {!last && (
                            <div
                              className={
                                "my-1 w-px flex-1 " +
                                (done ? "bg-primary" : "bg-border")
                              }
                            />
                          )}
                        </div>
                        <div className={last ? "pt-1" : "pb-6 pt-1"}>
                          <div
                            className={
                              "text-sm font-medium " +
                              (done || isCurrent
                                ? "text-foreground"
                                : "text-muted-foreground")
                            }
                          >
                            {t.label}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {t.desc}
                          </div>
                          {isCurrent && (
                            <div className="mt-0.5 text-xs font-medium text-primary">
                              Sedang berlangsung
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        {/* SIDEBAR */}
        <div className="flex flex-col gap-5">
          {/* Pelanggan */}
          <Card>
            <CardHeader>
              <CardTitle><UsersIcon aria-hidden />Pelanggan</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3">
                <Avatar>
                  <AvatarFallback>
                    {initials(buyer?.name ?? order.customer)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 leading-tight">
                  <div className="truncate font-medium">
                    {buyer?.name ?? order.customer}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {[buyer?.city, buyer?.province]
                      .filter(Boolean)
                      .join(", ") || "Kota tidak tercatat"}
                  </div>
                </div>
              </div>
              <div className="space-y-1.5 text-sm">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Phone className="size-4 shrink-0" />
                  <span className="truncate">
                    {buyer?.phone ?? "Nomor HP belum ada"}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Mail className="size-4 shrink-0" />
                  <span className="truncate">
                    {buyer?.email ?? "Email belum ada"}
                  </span>
                </div>
              </div>
              {emails.length > 0 && (
                <ul className="space-y-1 text-xs text-muted-foreground" aria-label="Email ke pembeli">
                  {emails.map((e) => (
                    <li key={e.kind} className="flex justify-between gap-2">
                      <span>Email {EMAIL_KIND[e.kind] ?? e.kind}</span>
                      <span className={e.status === "gagal" ? "font-medium text-destructive" : undefined}>{EMAIL_STATUS[e.status] ?? e.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Pengiriman */}
          <Card>
            <CardHeader>
              <CardTitle><TruckIcon aria-hidden />Pengiriman</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {/* THE STUCK PARCEL, at the top of the card the seller opens to answer "where is it?".
                  Set by the tracking poller (orders.problem_at, migration 0062) and cleared by the
                  same poller the moment the courier reports movement again — so if this is on the
                  screen, it is true RIGHT NOW. It is not dismissable by hand on purpose: a seller
                  clicking it away would not unstick the parcel, it would only unstick the warning. */}
              {shipment.problemAt && (
                <div className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-destructive">
                    <AlertTriangle className="size-4 shrink-0" /> Kendala
                    pengiriman
                  </div>
                  <p className="text-xs leading-snug text-foreground">
                    {shipment.problemNote ??
                      "Kurir melaporkan kendala pengiriman."}
                  </p>
                  {shipment.problemAtLabel && (
                    <p className="text-xs text-muted-foreground">
                      Dilaporkan kurir sejak {shipment.problemAtLabel}. Tanda
                      ini hilang sendiri begitu paket bergerak lagi.
                    </p>
                  )}
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Truck className="size-4" /> Kurir
                </span>
                {shipment.courier ? (
                  <span className="font-medium">{shipment.courier}</span>
                ) : (
                  <span className="text-muted-foreground">
                    Kurir belum dipilih
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <ScanBarcode className="size-4" /> No. resi
                </span>
                {shipment.awb ? (
                  <span className="flex items-center gap-1">
                    <span className="font-mono text-xs font-medium">{shipment.awb}</span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="max-md:size-11"
                      aria-label="Salin nomor resi"
                      onClick={() =>
                        navigator.clipboard.writeText(shipment.awb!).then(
                          () => toast.success("Nomor resi disalin."),
                          () => toast.error("Gagal menyalin. Salin nomornya manual."),
                        )
                      }
                    >
                      <Copy className="size-4" />
                    </Button>
                  </span>
                ) : booked ? (
                  <span className="text-warning">
                    Menunggu resi dari kurir
                  </span>
                ) : (
                  <span className="text-muted-foreground">Belum ada resi</span>
                )}
              </div>
              {/* The booking reference is real and worth showing — but it is NOT the resi, and the
                  label never treats it as one. */}
              {shipment.kaOrderId && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Ref. booking</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {shipment.kaOrderId}
                  </span>
                </div>
              )}
              {shipment.pickupNumber && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">No. penjemputan</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {shipment.pickupNumber}
                  </span>
                </div>
              )}
              {/* WHO PAYS THE COURIER. On COD the buyer does and there is nothing to chase; on a
                  prepaid order WE owe the shipping cost, and an unpaid booking never gets a waybill
                  — the parcel simply does not ship. That case used to be completely invisible:
                  "Menunggu resi dari kurir" above would sit there forever with nothing saying why.
                  `unknown` renders nothing at all — every order booked before 0087 has no reading,
                  and a shrug is not worth a row. */}
              {booked && shipment.payment.flow !== "unknown" && (
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap text-muted-foreground">Ongkir ke kurir</span>
                  <span
                    className={
                      shipment.payment.blocking
                        ? "text-right font-medium text-destructive"
                        : "text-right text-muted-foreground"
                    }
                  >
                    {shipment.paymentLabel}
                    {shipment.payment.flow === "va" &&
                      !shipment.payment.settled &&
                      shipment.payment.payUrl && (
                        <>
                          {" · "}
                          <a
                            href={shipment.payment.payUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-2"
                          >
                            Bayar
                          </a>
                        </>
                      )}
                    {shipment.mengantarPayable && canWrite && (
                      <>
                        {" · "}
                        <button
                          type="button"
                          disabled={pending}
                          className="underline underline-offset-2 disabled:opacity-50"
                          onClick={() =>
                            startTransition(async () => {
                              const r = await payMengantarShipping(order.id.replace("#", ""));
                              if (r.ok && r.pending) toast.warning(r.message, { duration: 10000 });
                              else if (r.ok) toast.success(r.message);
                              else toast.error(r.message, { duration: 10000 });
                              router.refresh();
                            })
                          }
                        >
                          Bayar ongkir (saldo Mengantar)
                        </button>
                      </>
                    )}
                  </span>
                </div>
              )}
              {booked && (
                <div
                  className={
                    "space-y-2 rounded-lg px-3 py-2 " +
                    (hasResi ? "bg-success/10" : "bg-warning/10")
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={
                        "flex items-center gap-2 text-xs font-medium " +
                        (hasResi
                          ? "text-success"
                          : "text-warning")
                      }
                    >
                      <Truck className="size-4" />
                      {hasResi
                        ? "Pengiriman terdaftar"
                        : "Dibooking — belum ada resi"}
                    </span>
                    {canWrite && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={tracking}
                          onClick={trackNow}
                        >
                          {tracking ? "Melacak…" : "Lacak"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={cancelling}
                          onClick={() => setCancelAsk(true)}
                          className="text-destructive hover:text-destructive"
                        >
                          {cancelling ? "…" : "Batalkan"}
                        </Button>
                        <ConfirmDelete
                          open={cancelAsk}
                          onOpenChange={setCancelAsk}
                          title="Batalkan pengiriman?"
                          description="Resi pesanan ini dibatalkan (void) di kurir. Kalau kurir belum mengonfirmasi, resi dan debit ongkir tetap tercatat sampai konfirmasinya datang."
                          confirmLabel="Ya, batalkan pengiriman"
                          onConfirm={cancelNow}
                          pending={cancelling}
                        />
                      </div>
                    )}
                  </div>
                  {!hasResi && (
                    <p className="text-xs leading-snug text-muted-foreground">
                      Kurir menerbitkan nomor resi setelah paket
                      dijemput/diproses. Klik{" "}
                      <span className="font-medium text-foreground">Lacak</span>{" "}
                      untuk mengambilnya — label baru bisa dicetak setelah resi
                      terbit.
                    </p>
                  )}
                </div>
              )}
              <Separator />
              {/* Destination = orders.city/province. A street is shown ONLY when the customer's
                  saved address is in that same city; otherwise we say the street is unknown. */}
              <div className="flex gap-2 text-muted-foreground">
                <MapPin className="mt-0.5 size-4 shrink-0" />
                <span className="leading-snug">
                  {usableAddress ? (
                    [
                      usableAddress.street,
                      usableAddress.city,
                      usableAddress.province,
                      usableAddress.postcode,
                    ]
                      .filter(Boolean)
                      .join(", ")
                  ) : (
                    <>
                      {destination}
                      <span className="block text-xs">
                        Alamat lengkap belum tercatat untuk pesanan ini
                      </span>
                    </>
                  )}
                </span>
              </div>
              {address?.street && !address.cityMatchesOrder && (
                <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-2.5 text-xs">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                  <div className="space-y-0.5 text-muted-foreground">
                    <div className="font-medium text-warning">
                      Alamat tersimpan pelanggan beda kota
                    </div>
                    <div>
                      {[address.street, address.city, address.province]
                        .filter(Boolean)
                        .join(", ")}{" "}
                      — pesanan ini tercatat dikirim ke{" "}
                      <span className="text-foreground">{destination}</span>.
                      Konfirmasi alamat ke pelanggan sebelum kirim.
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Pembayaran */}
          <Card>
            <CardHeader>
              <CardTitle><CreditCardIcon aria-hidden />Pembayaran</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <CreditCard className="size-4" /> Metode
                </span>
                {payment ? (
                  <span className="font-medium">{payment.methodLabel}</span>
                ) : (
                  <span className="text-muted-foreground">
                    Belum ada pembayaran
                  </span>
                )}
              </div>
              {payment?.virtualAccount && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Virtual Account</span>
                  <span className="font-mono text-xs font-medium">
                    {payment.virtualAccount}
                  </span>
                </div>
              )}
              {payment?.transferDestination && (
                <div className="flex items-start justify-between gap-2">
                  <span className="text-muted-foreground">Rekening tujuan</span>
                  <div className="text-right">
                    <div className="font-medium">
                      {payment.transferDestination.bank} ·{" "}
                      <span className="font-mono text-xs tabular-nums">
                        {payment.transferDestination.account}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      a.n. {payment.transferDestination.holder}
                    </div>
                  </div>
                </div>
              )}
              {payment && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Status</span>
                  <Badge variant={PAY_STATUS[payment.expired ? "kedaluwarsa" : payment.status].tone}>
                    {PAY_STATUS[payment.expired ? "kedaluwarsa" : payment.status].label}
                  </Badge>
                </div>
              )}
              {refundWarning && (
                <Alert variant="warning" data-paid-after-cancel>
                  <AlertTriangle aria-hidden />
                  <AlertTitle>{refundWarning.title}</AlertTitle>
                  <AlertDescription>{refundWarning.body}</AlertDescription>
                </Alert>
              )}
              {payment?.status === "menunggu" && !payment.expired && payment.expiresAtLabel && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Berlaku sampai</span>
                  <span className="font-medium">{payment.expiresAtLabel}</span>
                </div>
              )}
              {/* PAY-RETRY — every bill this order was given, oldest first. Read-only: the buyer's
                  "Bayar ulang" and this page's "Buat tagihan" are the only writers. */}
              {paymentAttempts.length > 1 && (
                <details className="rounded-lg border px-3 py-2">
                  <summary className="cursor-pointer text-muted-foreground">
                    Riwayat tagihan ({paymentAttempts.length})
                  </summary>
                  <ol className="mt-2 space-y-1.5">
                    {paymentAttempts.map((a, i) => {
                      const key = a.expired ? "kedaluwarsa" : a.status;
                      return (
                        <li key={`${a.reffId ?? "bill"}-${i}`} className="flex items-center justify-between gap-2 text-xs">
                          <span className="min-w-0 text-muted-foreground">
                            {i + 1}. {a.createdAtLabel}
                            {a.channelCode ? ` · ${a.channelCode}` : ""}
                          </span>
                          <Badge variant={PAY_STATUS[key].tone}>
                            {PAY_STATUS[key].label}
                          </Badge>
                        </li>
                      );
                    })}
                  </ol>
                </details>
              )}
              {payment?.paidAtLabel && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Dibayar pada</span>
                  <span className="font-medium">{payment.paidAtLabel}</span>
                </div>
              )}
              {payment && payment.adminFee > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Total (+admin)</span>
                  <span className="font-medium tabular-nums">
                    {IDR(payment.total)}
                  </span>
                </div>
              )}
              {/* Task 8.31 — the buyer's money on a cancelled/returned PREPAID order. The row is
                  written by the cancellation itself; the platform settles it. Read-only here: the
                  seller cannot move it, but must be able to answer "mana uang saya?" from a buyer. */}
              {refund && (
                <div className="flex items-start justify-between gap-2">
                  <span className="text-muted-foreground">Pengembalian dana</span>
                  <span className="text-right">
                    <Badge variant={REFUND_STATUS[refund.status].tone}>
                      {REFUND_STATUS[refund.status].label} · {IDR(refund.amount)}
                    </Badge>
                    {refund.status === "selesai" && refund.paidAtLabel && (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {refund.paidAtLabel}
                        {refund.note ? ` · ref ${refund.note}` : ""}
                      </span>
                    )}
                    {refund.status === "gagal" && refund.note && (
                      <span className="mt-1 block max-w-[28ch] text-xs text-destructive">
                        {refund.note}
                      </span>
                    )}
                  </span>
                </div>
              )}
              {canMarkTransferPaid && canWrite && (
                <Button
                  size="sm"
                  className="w-full gap-1.5"
                  disabled={markingPaid}
                  onClick={() => setConfirmPaidOpen(true)}
                  data-mark-transfer-paid
                >
                  <CheckCircle2 className="size-4" /> Tandai lunas
                </Button>
              )}
              {canMarkTransferPaid && buyer?.phone && (() => {
                const dest = payment?.transferDestination;
                const destLine = dest
                  ? ` ke rekening ${dest.bank} ${dest.account} a.n. ${dest.holder}`
                  : "";
                const msg =
                  `Halo kak ${buyer.name}, pesanan ${order.id} di ${storeName} sebesar ${IDR(payment?.total ?? money.total)}` +
                  ` menunggu transfer${destLine}. Setelah transfer, balas pesan ini dengan bukti transfer ya.`;
                return (
                  <Button
                    nativeButton={false}
                    variant="outline"
                    size="sm"
                    className="w-full gap-1.5"
                    render={
                      <a
                        href={waLink(buyer.phone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    }
                  >
                    <MessageCircle className="size-4" /> Kirim instruksi via WhatsApp
                  </Button>
                );
              })()}
              {canReconcileAutolaris && canWrite && (
                <div className="space-y-2">
                  {payment?.trxId && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full gap-1.5"
                      disabled={checkingAl || markingAlManual}
                      onClick={handleCheckAutolaris}
                    >
                      <RefreshCw className={`size-4${checkingAl ? " animate-spin" : ""}`} />
                      {checkingAl ? "Memeriksa AutoLaris…" : "Cek status AutoLaris"}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full gap-1.5 text-xs"
                    disabled={checkingAl || markingAlManual}
                    onClick={() => setConfirmAlManualOpen(true)}
                  >
                    <CheckCircle2 className="size-3.5" /> Konfirmasi lunas manual
                  </Button>
                </div>
              )}
              {canBill && canWrite && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  disabled={ratePending}
                  onClick={openBill}
                >
                  <CreditCard className="size-4" /> Buat Tagihan
                </Button>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Store className="size-4" /> Sumber
                </span>
                <span className="font-medium">{order.channel}</span>
              </div>
              <Separator />
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Dibuat</span>
                <span className="font-medium">{timeAgo(order.minutesAgo)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5 text-base font-semibold">
                <span>Total</span>
                <span className="tabular-nums">{IDR(money.total)}</span>
              </div>
            </CardContent>
          </Card>

          {/* KEL-001: renders nothing unless this store's Kelola plugin is active and connected. */}
          <KelolaOrderPanel orderNumber={order.id.replace("#", "")} />

          {affiliate && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2">
                  Affiliate
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COMMISSION_STATE[affiliate.state].className}`}>
                    {COMMISSION_STATE[affiliate.state].label}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Affiliate</span>
                  <span className="text-right font-medium">{affiliate.name} · <span className="font-mono">{affiliate.code}</span></span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Dari</span>
                  <span className="text-right font-medium wrap-anywhere">{promoLabel(affiliate)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Dasar komisi{affiliate.rateNote ? ` (${affiliate.rateNote})` : ""}</span>
                  <span className="tabular-nums">{IDR(affiliate.baseIdr)}</span>
                </div>
                <Separator />
                <div className="flex items-center justify-between gap-2 text-base font-semibold">
                  <span>Komisi</span>
                  <span className="tabular-nums">{IDR(affiliate.commissionIdr)}</span>
                </div>
                {affiliate.state === "ditahan" && affiliate.eligibleAtLabel && (
                  <p className="text-xs text-muted-foreground">Bisa dibayar mulai {affiliate.eligibleAtLabel}.</p>
                )}
                {affiliate.state === "dibayar" && affiliate.paidAtLabel && (
                  <p className="text-xs text-muted-foreground">Ditandai dibayar {affiliate.paidAtLabel}.</p>
                )}
                {affiliate.state === "dibayar" && affiliate.paidNote && (
                  <p className="text-xs text-muted-foreground">Catatan: {affiliate.paidNote}</p>
                )}
                {isCommissionPostPaidReversed(affiliate.state, order.status) && (
                  <p className="rounded-md bg-warning/10 px-2.5 py-2 text-xs font-medium text-warning">
                    {COMMISSION_POST_PAID_WARNING}. Angka komisi tidak diubah otomatis; koordinasikan dengan affiliate bila perlu penyesuaian manual.
                  </p>
                )}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Komisi dihitung dari nilai barang setelah diskon (tanpa ongkir, biaya, dan pajak) dan dibayar seller
                  langsung ke affiliate. Tidak memotong saldo atau rekonsiliasi pesanan ini.
                </p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                Rekonsiliasi
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    financial.reconciliationStatus === "cocok"
                      ? "bg-success/10 text-success"
                      : "bg-warning/10 text-warning"
                  }`}
                >
                  {financial.reconciliationStatus === "cocok"
                    ? "Cocok"
                    : financial.reconciliationStatus === "legacy"
                      ? "Data lama"
                      : "Ada selisih"}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Hasil barang</span>
                <span className="tabular-nums">
                  {IDR(financial.goodsProceeds)}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  Ongkir dibayar pembeli
                </span>
                <span className="tabular-nums">
                  {IDR(financial.shippingCharged)}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  Biaya kurir aktual
                </span>
                <span className="tabular-nums">
                  {financial.shippingActual == null
                    ? "Belum dibooking"
                    : IDR(financial.shippingActual)}
                </span>
              </div>
              {/* Historic (pre-SOM-9) bookings only: Mengantar bookings debit nothing and carry no margin. */}
              {financial.sellerShippingDebit > 0 && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Selisih ongkir Seller (riwayat)</span>
                  <span className="tabular-nums">−{IDR(financial.sellerShippingDebit)}</span>
                </div>
              )}
              {financial.platformShippingMargin > 0 && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Margin ongkir TokoΦ (riwayat)</span>
                  <span className="tabular-nums">{IDR(financial.platformShippingMargin)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Biaya gateway</span>
                <span className="tabular-nums">
                  {IDR(financial.gatewayFeeActual)}
                </span>
              </div>
              {financial.codFeeBeforeVat + financial.codFeeVat > 0 && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Biaya COD (termasuk PPN)</span>
                  <span className="tabular-nums">{IDR(financial.codFeeBeforeVat + financial.codFeeVat)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">PPN penjualan</span>
                <span className="tabular-nums">
                  {IDR(financial.salesTaxLiability)}
                </span>
              </div>
              <Separator />
              <div className="flex justify-between gap-3 font-semibold">
                <span>Hak Seller (omzet)</span>
                <span className="tabular-nums">
                  {IDR(financial.sellerEntitlement)}
                </span>
              </div>
              {/* 0135: what Mengantar takes back out of the seller's wallet — estimates until settlement. */}
              {financial.netEst !== financial.sellerEntitlement && (
                <>
                  {financial.shippingDeductionEst > 0 && (
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Ongkir kurir (perkiraan)</span>
                      <span className="tabular-nums">−{IDR(financial.shippingDeductionEst)}</span>
                    </div>
                  )}
                  {financial.codDeductionEst > 0 && (
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Biaya COD Mengantar (perkiraan)</span>
                      <span className="tabular-nums">−{IDR(financial.codDeductionEst)}</span>
                    </div>
                  )}
                  {financial.gatewayFeeActual > 0 && (
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Biaya admin pembayaran</span>
                      <span className="tabular-nums">−{IDR(financial.gatewayFeeActual)}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-3 font-semibold">
                    <span>Hasil bersih (perkiraan)</span>
                    <span className="tabular-nums">{IDR(financial.netEst)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  Total dibayar pembeli
                </span>
                <span className="tabular-nums">
                  {IDR(financial.buyerPayable)}
                </span>
              </div>
              {/* SOM-6a: ledger rows exist only on pre-freeze orders; a new order has none, by design. */}
              {financial.ledgerSum !== 0 && (
                <>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Saldo platform (riwayat)</span>
                    <span className="tabular-nums">{IDR(financial.ledgerSum)}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Saldo yang diharapkan (riwayat)</span>
                    <span className="tabular-nums">{IDR(financial.ledgerExpected)}</span>
                  </div>
                </>
              )}
              {financial.source === "legacy" && (
                <p className="rounded-md bg-warning/10 p-2 text-xs text-warning">
                  Pesanan lama tidak memiliki pembagian diskon barang/ongkir.
                  Nilai historis tidak diubah otomatis.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Cek Ongkir (KiriminAja live rates) */}
      <Dialog open={rateOpen} onOpenChange={setRateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Ongkir — {rateMeta.destination?.split(",")[0] ?? order.city}
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            {rateMeta.origin?.split(",")[0]} →{" "}
            {rateMeta.destination?.split(",")[0]} · ongkir real-time
          </p>
          {canWrite && !booked && (
            <div className="mt-1 flex items-center gap-4 text-sm">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={insureShipment}
                  onChange={(e) => setInsureShipment(e.target.checked)}
                  className="size-4 accent-primary"
                />{" "}
                Asuransi
              </label>
              {codAvailable && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={codShipment}
                    disabled
                    readOnly
                    className="size-4 accent-primary"
                  />{" "}
                  {isCod
                    ? `COD — kurir menagih ${IDR(money.total)}`
                    : "Sudah dibayar di muka — kurir tidak menagih"}
                </label>
              )}
            </div>
          )}
          {/* The booking blocker the merchant can actually fix. Stays on screen until resolved —
              a toast that vanishes is not an error message for a setup problem. */}
          {senderError && (
            <div className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
              <div className="space-y-1.5 text-muted-foreground">
                <div className="font-medium text-destructive">
                  Pengiriman tidak bisa dibuat — alamat pengirim belum lengkap
                </div>
                <div>{senderError}</div>
                <div>
                  Kurir menjemput paket dari alamat ini, jadi {SHIPPING_SERVICE} menolak
                  booking tanpa{" "}
                  <span className="font-medium text-foreground">kecamatan</span>
                  .
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  nativeButton={false}
                  render={<Link href="/pengaturan?section=pengiriman" />}
                >
                  <MapPin className="size-4" /> Buka alamat gudang
                </Button>
              </div>
            </div>
          )}
          <div className="mt-2 max-h-[60vh] overflow-y-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Layanan</th>
                  <th className="px-3 py-2 font-medium">Estimasi</th>
                  <th className="px-3 py-2 text-right font-medium">Ongkir</th>
                  {canWrite && !booked && <th className="px-2 py-2" />}
                </tr>
              </thead>
              <tbody>
                {rates.map((r, i) => {
                  // Only on rates whose EFFECTIVE cod flag is true — a fee for an option that is not
                  // offered would read as a charge on a service that cannot incur it.
                  const codFee = r.cod ? codFeeLabel(r.codFee) : null;
                  return (
                    <tr key={r.service + i} className="border-b last:border-0">
                      <td className="px-3 py-2 font-medium">
                        {r.service}
                        {r.cod && (
                          <span className="ml-1.5 rounded bg-success/12 px-1 py-0.5 text-xs font-medium text-success">
                            COD
                          </span>
                        )}
                        {codFee && (
                          <div className="text-xs font-normal text-muted-foreground">
                            {codFee}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {r.etd} hari
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">
                        {IDR(r.cost)}
                      </td>
                      {canWrite && !booked && (
                        <td className="px-2 py-2 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={ratePending || (codShipment && !r.cod)}
                            title={
                              codShipment && !r.cod
                                ? "Layanan ini tidak mendukung COD"
                                : ""
                            }
                            onClick={() => {
                              setRateOpen(false);
                              setConfirmRate(r);
                            }}
                          >
                            Pilih
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
                {rates.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-3 py-6 text-center text-muted-foreground"
                    >
                      Tidak ada layanan untuk rute ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {rates.length} layanan · tarif real-time · dikelola TokoΦ.
          </p>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!confirmRate}
        onOpenChange={(open) => !open && setConfirmRate(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi biaya pengiriman</DialogTitle>
          </DialogHeader>
          {confirmRate && (
            <div className="space-y-4 text-sm">
              <div className="space-y-2 rounded-lg border p-4">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Dibayar pembeli</span>
                  <span className="font-medium tabular-nums">
                    {IDR(financial.shippingCharged)}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">
                    {confirmRate.service}
                  </span>
                  <span className="font-medium tabular-nums">
                    {IDR(confirmRate.cost)}
                  </span>
                </div>
                <Separator />
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Selisih</span>
                  <span className="font-medium tabular-nums">
                    {confirmDelta > 0 ? "+" : ""}
                    {IDR(confirmDelta)}
                  </span>
                </div>
                <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
                  {/* SOM-9: booking is paid from the store's OWN Mengantar balance — no ledger debit, no
                      TokoΦ margin (the old KiriminAja model said both). */}
                  {confirmDebit > 0
                    ? `Ongkir kurir ${IDR(confirmDebit)} lebih mahal dari ongkir yang dibayar pembeli. Selisihnya dibayar dari saldo akun Mengantar Anda.`
                    : confirmMargin > 0
                      ? `Ongkir kurir ${IDR(confirmMargin)} lebih murah dari ongkir yang dibayar pembeli.`
                      : "Ongkir kurir sama dengan ongkir yang dibayar pembeli."}
                </div>
                <div className="flex justify-between gap-3 font-semibold">
                  <span>Ongkir dibayar dari saldo Mengantar</span>
                  <span className="tabular-nums">
                    {IDR(Math.round(confirmRate?.cost ?? 0))}
                  </span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Tarif diverifikasi ulang di server saat booking. Jika berubah,
                booking ditolak sebelum kurir dipanggil.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setConfirmRate(null);
                    setRateOpen(true);
                  }}
                >
                  Kembali
                </Button>
                <Button
                  disabled={ratePending || !canBookShipment}
                  onClick={() => makeShipment(confirmRate)}
                >
                  {makingRate ? "Membooking…" : "Konfirmasi & booking"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Lacak — the REAL KiriminAja tracking response. When there is no movement yet we say
          exactly that, instead of inventing a "Paket sedang dalam perjalanan" line. */}
      <Dialog open={trackOpen} onOpenChange={setTrackOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Lacak pengiriman — {order.id}</DialogTitle>
          </DialogHeader>
          {track && (
            <div className="space-y-3 text-sm">
              <div className="space-y-1.5 rounded-lg border p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Kurir</span>
                  <span className="font-medium">{shipment.courier ?? "—"}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">No. resi</span>
                  {track.awb ? (
                    <span className="font-mono font-medium">{track.awb}</span>
                  ) : (
                    <span className="text-warning">
                      Belum diterbitkan kurir
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Ref. booking</span>
                  <span className="font-mono text-muted-foreground">
                    {track.kaOrderId ?? "—"}
                  </span>
                </div>
                {track.status && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Status</span>
                    <span className="font-medium">{track.status}</span>
                  </div>
                )}
              </div>

              <div
                className={
                  "rounded-lg border p-3 text-xs leading-snug " +
                  (track.ok
                    ? "border-success/30 bg-success/5"
                    : "border-warning/30 bg-warning/5")
                }
              >
                {track.message}
              </div>

              {track.history.length > 0 ? (
                <ol className="space-y-2">
                  {[...track.history].reverse().map((h, i) => (
                    <li key={i} className="flex gap-2.5">
                      <div className="mt-1 size-2 shrink-0 rounded-full bg-primary" />
                      <div className="leading-snug">
                        <div className="text-sm">{h.desc || "—"}</div>
                        {h.date && (
                          <div className="text-xs text-muted-foreground">
                            {h.date}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Belum ada riwayat perjalanan dari kurir untuk pengiriman ini.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Tandai retur (parcel came back) */}
      <Dialog open={returnOpen} onOpenChange={setReturnOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tandai retur — {order.id}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-lg border border-warning/25 bg-warning/5 p-3 text-sm text-muted-foreground">
              Paket dianggap kembali ke gudang. Stok {totalQty} item akan{" "}
              <span className="font-medium text-foreground">
                ditambahkan kembali
              </span>{" "}
              dan tagihan yang masih menunggu akan{" "}
              <span className="font-medium text-foreground">
                ditandai gagal
              </span>
              . Tindakan ini tidak bisa dibatalkan dari sini.
            </div>
            <div className="space-y-1.5">
              <label htmlFor="return-reason" className="text-sm font-medium">
                Alasan retur
              </label>
              <Textarea
                id="return-reason"
                rows={3}
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder={DEFAULT_RETURN_REASON}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => setReturnOpen(false)}
              >
                Batal
              </Button>
              <Button disabled={pending} onClick={markReturned}>
                <Undo2 /> {pending ? "Menyimpan…" : "Tandai retur"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* SOM-1b: Tandai lunas (konfirmasi pembayaran transfer bank manual) */}
      <Dialog
        open={confirmPaidOpen}
        onOpenChange={(open) => !markingPaid && setConfirmPaidOpen(open)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tandai pembayaran lunas — {order.id}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Nominal transfer</span>
                <span className="font-semibold tabular-nums">
                  {IDR(payment?.amount ?? money.total)}
                </span>
              </div>
              {payment?.transferDestination && (
                <div className="flex items-start justify-between gap-2">
                  <span className="text-muted-foreground">Rekening tujuan</span>
                  <div className="text-right">
                    <div className="font-medium">
                      {payment.transferDestination.bank} ·{" "}
                      <span className="font-mono text-xs tabular-nums">
                        {payment.transferDestination.account}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      a.n. {payment.transferDestination.holder}
                    </div>
                  </div>
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Pastikan dana benar-benar sudah masuk ke mutasi rekening Anda.
              Tindakan ini menandai pembayaran berhasil dan memindahkan pesanan
              ke status Diproses.
            </p>
          </div>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" disabled={markingPaid} />}
            >
              Batal
            </DialogClose>
            <Button
              disabled={markingPaid}
              onClick={confirmMarkTransferPaid}
              data-confirm-mark-transfer-paid
            >
              {markingPaid ? "Menyimpan…" : "Ya, tandai lunas"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* SOM-4: Konfirmasi manual pembayaran AutoLaris (fallback jika Advice lewat expiry / unproven) */}
      <Dialog
        open={confirmAlManualOpen}
        onOpenChange={(open) => !markingAlManual && setConfirmAlManualOpen(open)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi pembayaran AutoLaris — {order.id}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="space-y-1.5 rounded-lg border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Nominal tagihan</span>
                <span className="font-semibold tabular-nums">
                  {IDR(payment?.total ?? money.total)}
                </span>
              </div>
              {payment?.trxId && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">ID transaksi AutoLaris</span>
                  <span className="font-mono text-xs tabular-nums">{payment.trxId}</span>
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Gunakan konfirmasi manual ini hanya setelah Anda memastikan dana benar-benar sudah masuk di dashboard
              AutoLaris milik toko Anda. Pesanan akan dipindahkan ke status Diproses.
            </p>
          </div>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" disabled={markingAlManual} />}
            >
              Batal
            </DialogClose>
            <Button
              disabled={markingAlManual}
              onClick={handleConfirmAutolarisManual}
            >
              {markingAlManual ? "Menyimpan…" : "Ya, konfirmasi lunas"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Buat Tagihan (create a payment bill) */}
      <Dialog open={billOpen} onOpenChange={setBillOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Buat Tagihan — {order.id}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Pilih metode pembayaran. Nomor VA / QRIS terbit otomatis untuk{" "}
            {IDR(money.total)}.
          </p>
          {paymentChannels.length > 0 ? (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {paymentChannels.map((c) => (
                <Button
                  key={c.code}
                  variant="outline"
                  disabled={
                    ratePending ||
                    (billIntentChannel !== null &&
                      billIntentChannel !== c.code)
                  }
                  onClick={() => createBill(c.code)}
                >
                  {c.label}
                </Button>
              ))}
            </div>
          ) : (
            <p className="mt-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              Belum ada channel pembayaran otomatis yang aktif di toko ini. Aktifkan{" "}
              <Link href="/plugin/autolaris" className="font-medium text-foreground underline underline-offset-4">
                AutoLaris Payment Gateway
              </Link>{" "}
              terlebih dahulu untuk menerbitkan tagihan QRIS / Virtual Account.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
