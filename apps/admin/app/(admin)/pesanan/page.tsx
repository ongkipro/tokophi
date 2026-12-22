import { readGate } from "@/lib/read-gate";
import {
  getOrderBoard,
  getOrderList,
  type OrderSearchField,
  type OrderTab,
  ORDER_TABS,
  ORDER_SEARCH_FIELDS,
} from "@/lib/data/orders";
import { ORDER_VIEWS, PAYMENT_METHODS, type OrderView } from "@/components/admin/pesanan/order-list-types";
import { getReturnsByCourier } from "@/lib/data/returns";
import { PesananClient } from "./pesanan-client";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 10;

// Filter/search/pagination state lives in the URL and is resolved HERE, on the server. 685 orders
// never cross the wire; each view is one bounded query. It also means a filtered list is a link a
// merchant can bookmark or send to a staffer (and the sidebar's Pesanan submenu is exactly that).
type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function PesananPage({ searchParams }: { searchParams: Promise<Search> }) {
  const denied = await readGate("orders:read");
  if (denied) return denied;
  const sp = await searchParams;

  const tabParam = one(sp.tab) as OrderTab;
  const tab: OrderTab = ORDER_TABS.some((t) => t.value === tabParam) ? tabParam : "semua";

  const fieldParam = one(sp.field) as OrderSearchField;
  const field: OrderSearchField = ORDER_SEARCH_FIELDS.some((f) => f.value === fieldParam) ? fieldParam : "no";

  const q = one(sp.q);
  const courier = one(sp.kurir);
  // ⚠️ VALIDATED like `tab` and `field` two lines up. It was not, and it reaches
  // `p.method = ${...}::payment_method` in the data layer — so `/pesanan?bayar=xxx` was a **500**
  // (`invalid input value for enum payment_method`), reproduced against a running server. A URL
  // parameter is client input; the two beside it already knew that.
  const methodParam = one(sp.bayar);
  const method = methodParam && PAYMENT_METHODS.includes(methodParam) ? methodParam : "";
  const page = Math.max(1, Number(one(sp.page)) || 1);

  // `?view=` is validated like every parameter above; anything else is the table, so every existing
  // link (sidebar, dashboard, bookmarks) keeps opening what it always opened.
  const viewParam = one(sp.view) as OrderView;
  const view: OrderView = ORDER_VIEWS.includes(viewParam) ? viewParam : "tabel";

  // The list read still runs on the board views: it owns the tab counts and the filter options.
  const [list, returns, board] = await Promise.all([
    getOrderList({ tab, field, q, courier, method, page, pageSize: PAGE_SIZE }),
    getReturnsByCourier(),
    view === "tabel" ? null : getOrderBoard({ tab, field, q, courier, method }),
  ]);

  return (
    <PesananClient
      list={list}
      view={view}
      board={board}
      tab={tab}
      filters={{ field, q, courier, method }}
      returns={returns.byCourier}
      unattributedReturns={returns.unattributed}
    />
  );
}
