/**
 * AutoLaris Payment Gateway first-party plugin (SOM-4, ADR 0021 amendment + ADR 0023).
 *
 * Lets each seller connect their own independent AutoLaris H2H API key to accept QRIS & Virtual
 * Account directly into their own AutoLaris account (no TokoΦ payment fee, no TokoΦ ledger).
 * Shipping and COD remain strictly separate through Mengantar.
 */
import "server-only";
import { db } from "@tokophi/db";
import type { Plugin } from "../registry";
import {
  createAutolarisStorePayment,
  handleAutolarisCallback,
  listAutolarisPaymentMethods,
  sweepAutolarisStoreAdvice,
} from "./sync";
import { AUTOLARIS_PLUGIN_ID } from "./wire";

export const autolarisPlugin: Plugin = {
  id: AUTOLARIS_PLUGIN_ID,
  name: "AutoLaris Payment Gateway",
  description:
    "Terima pembayaran QRIS & Virtual Account langsung ke akun AutoLaris milik toko Anda sendiri tanpa biaya admin TokoΦ. Pengiriman & COD tetap lewat Mengantar.",
  navLabel: "AutoLaris",
  settingsHref: "/plugin/autolaris",
  async uninstall() {
    // No plugin-owned tables; `uninstallPlugin` deletes the store's `store_plugins` row (key & settings).
  },
  paymentMethods({ storeId }) {
    return listAutolarisPaymentMethods(db, storeId);
  },
  startPayment({ storeId }, order, channelCode) {
    return createAutolarisStorePayment(db, storeId, order, channelCode);
  },
  retryPayment({ storeId }, order, channelCode) {
    return createAutolarisStorePayment(db, storeId, order, channelCode);
  },
  handleCallback(req, storeHandle) {
    return handleAutolarisCallback(db, req, storeHandle);
  },
  reconcilePendingPayments({ storeId }, now) {
    return sweepAutolarisStoreAdvice(db, storeId, { now });
  },
};
