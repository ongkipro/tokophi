"use client";
import { createContext, useContext } from "react";

// The current store's name + URL slug + public storefront host, provided once by the admin layout
// (from the session store) so any client component can show the name, build /store/{slug}/… links,
// or preview real storefront URLs (`<slug>.tokophi.id/…`). Reflects impersonation.
const StoreNameContext = createContext<string>("Toko");
const StoreSlugContext = createContext<string>("");
const StoreHostContext = createContext<string>("");
// TokoΦ Account (ADR 0016) ON/OFF, decided on the SERVER by the admin layout (`buyerAccountEnabled()`);
// default false = dormant, so a component rendered outside the provider never shows the buyer surfaces.
const BuyerAccountsContext = createContext<boolean>(false);
// The address an AI assistant connects to (ADR 0024), or null while the feature is off or the role may not connect.
const AssistantUrlContext = createContext<string | null>(null);
// Sidebar rows of this store's ACTIVE plugins (PLUG-NAV-2), read on the server by the admin layout.
type PluginNavRow = { label: string; href: string };
const NO_PLUGIN_NAV: readonly PluginNavRow[] = [];
const PluginNavContext = createContext<readonly PluginNavRow[]>(NO_PLUGIN_NAV);

export function StoreProvider({
  name,
  slug = "",
  host = "",
  buyerAccounts = false,
  pluginNav = NO_PLUGIN_NAV,
  assistantUrl = null,
  children,
}: {
  name: string;
  slug?: string;
  host?: string;
  buyerAccounts?: boolean;
  pluginNav?: readonly PluginNavRow[];
  assistantUrl?: string | null;
  children: React.ReactNode;
}) {
  return (
    <StoreNameContext.Provider value={name}>
      <StoreSlugContext.Provider value={slug}>
        <StoreHostContext.Provider value={host}>
          <BuyerAccountsContext.Provider value={buyerAccounts}>
            <PluginNavContext.Provider value={pluginNav}>
              <AssistantUrlContext.Provider value={assistantUrl}>{children}</AssistantUrlContext.Provider>
            </PluginNavContext.Provider>
          </BuyerAccountsContext.Provider>
        </StoreHostContext.Provider>
      </StoreSlugContext.Provider>
    </StoreNameContext.Provider>
  );
}

export function useBuyerAccountsEnabled(): boolean {
  return useContext(BuyerAccountsContext);
}

export function useAssistantUrl(): string | null {
  return useContext(AssistantUrlContext);
}

export function usePluginNav(): readonly PluginNavRow[] {
  return useContext(PluginNavContext);
}

export function useStoreName(): string {
  return useContext(StoreNameContext);
}

export function useStoreSlug(): string {
  return useContext(StoreSlugContext);
}

export function useStoreHost(): string {
  const host = useContext(StoreHostContext);
  const slug = useContext(StoreSlugContext);
  return host || (slug ? `${slug}.tokophi.id` : "toko.tokophi.id");
}

// Prefix an internal admin href with the store segment (Shopify-style). "/produk" → "/store/{slug}/produk".
export function useStoreHref(): (href: string) => string {
  const slug = useStoreSlug();
  return (href: string) => (slug ? `/store/${slug}${href === "/" ? "" : href}` : href);
}
