import { platformRouteGate } from "@/lib/platform-auth";
import { RouteDenied } from "@/components/route-denied";
import { notFound } from "next/navigation";
import { isUuid } from "@tokophi/lib/uuid";

import {
  getStoreById, getStoreBilling, getStoreBillingIfUncomped, getStoreInvoices, getStoreUsers, getStoreActivity, getStoreComp,
  getStoreBalance, getStoreMovements, getStorePayouts, getStoreMoneySignals,
} from "@/lib/data";
import { getStoreHealth } from "@/lib/health";
import { StoreDetail } from "./store-detail";
import { getStoreShipping } from "@/lib/shipping-data";

export const dynamic = "force-dynamic";

export default async function StoreDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  // `?tx=N` pages the ledger IN SQL — a busy store has thousands of movements and none of them
  // belong in the browser at once.
  searchParams: Promise<{ tx?: string }>;
}) {
  // SEC-9: the rank floor for this route group, BEFORE a single privileged read.
  // `platformGate(min)` inside each action stays the mutation boundary; this is additive.
  const gate = await platformRouteGate("/toko");
  if (!gate.ok) return <RouteDenied need={gate.need} role={gate.role} reason={gate.reason} landing={gate.landing} />;

  const { id } = await params;
  // A non-UUID segment reaches `eq(x.id, id)` and Postgres THROWS 22P02 — a 500 where a 404 belongs.
  // `/produk/…` takes the catalog NUMBER, so merchants do try `/<this route>/1042`. See @tokophi/lib/uuid.
  if (!isUuid(id)) notFound();
  const { tx } = await searchParams;
  const [store, health, billing, invoices, users, activity, comp, balance, movements, payouts, signals, shipping, billingIfUncomped] = await Promise.all([
    getStoreById(id),
    getStoreHealth(id),
    getStoreBilling(id),
    getStoreInvoices(id),
    getStoreUsers(id),
    getStoreActivity(id),
    getStoreComp(id),
    getStoreBalance(id),
    getStoreMovements(id, Number(tx) || 1),
    getStorePayouts(id),
    getStoreMoneySignals(id),
    getStoreShipping(id),
    getStoreBillingIfUncomped(id),
  ]);
  if (!store) notFound();
  return (
    <StoreDetail
      store={store} health={health} billing={billing} invoices={invoices} users={users} activity={activity} comp={comp}
      balance={balance} movements={movements} payouts={payouts} signals={signals} shipping={shipping}
      billingIfUncomped={billingIfUncomped}
    />
  );
}
