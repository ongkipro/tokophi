import { countArchivedProducts, getProducts, serverNowTs } from "@/lib/data/products";
import { ProdukClient } from "./produk-client";

export const dynamic = "force-dynamic";

export default async function ProdukPage() {
  const [products, archived] = await Promise.all([getProducts(), countArchivedProducts()]);
  // The clock comes from the data layer, never from the seed's frozen TODAY — see `serverNowTs`.
  return <ProdukClient products={products} archivedCount={archived} nowTs={serverNowTs()} />;
}
