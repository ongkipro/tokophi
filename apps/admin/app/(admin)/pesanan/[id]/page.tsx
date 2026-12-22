import { readGate } from "@/lib/read-gate";
import { notFound } from "next/navigation";
import { getOrder } from "@/lib/data/orders";
import { getOrderDetail } from "@/lib/data/order-detail";
import { listPluginPaymentMethods } from "@/lib/plugins/registry";
import { withCurrentTenant } from "@/lib/tenant";
import { OrderDetail } from "./order-detail";
import { getOrderReturn } from "./return-info";

export const dynamic = "force-dynamic";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await readGate("orders:read");
  if (denied) return denied;
  const { id } = await params;
  const order = await getOrder(id);
  if (!order) notFound();
  // Real line items / money / shipment / buyer / payment — nothing is derived from the order id.
  const detail = await getOrderDetail(id);
  if (!detail) notFound();
  const [orderReturn, pluginOffers] = await Promise.all([
    getOrderReturn(id),
    withCurrentTenant((_, storeId) => listPluginPaymentMethods(storeId)),
  ]);
  const paymentChannels = pluginOffers.map((o) => ({ code: o.code, label: o.label }));
  return (
    <OrderDetail
      order={order}
      detail={detail}
      orderReturn={orderReturn}
      paymentChannels={paymentChannels}
    />
  );
}
