import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { docsLoader, i18nLoader } from "@astrojs/starlight/loaders";
import { docsSchema, i18nSchema } from "@astrojs/starlight/schema";

const routeList = z.array(z.string().startsWith("/")).optional();

export const collections = {
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        // Seller (apps/admin) routes this page describes; checked against specs/docs/page-map.json.
        routes: routeList,
        // Buyer Account (apps/account) routes checked against page-map.json.
        accountRoutes: routeList,
        // Affiliate portal (apps/affiliate) routes checked against page-map.json.
        affiliateRoutes: routeList,
        // Storefront (apps/storefront) routes checked against page-map.json.
        storefrontRoutes: routeList,
        // Full <title> text before the brand suffix (55–70 chars total incl. suffix; see routeData.ts).
        seoTitle: z.string().optional(),
        // The date the page's facts were last checked against the code.
        verified: z.coerce.date().optional(),
      }),
    }),
  }),
};
