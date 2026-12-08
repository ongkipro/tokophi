# TokoΦ storefront (Astro SSR, @astrojs/node standalone). BUILD CONTEXT = repo root (monorepo).
# MULTI-TENANT: one image serves every store — the tenant is resolved from the request's `Host`
# header at REQUEST time (src/middleware.ts → src/data/store.ts), so the image builds WITHOUT a
# database (no DATABASE_URL) and the container starts in seconds.
# Runtime env: DATABASE_URL (required), STORE_SLUG / DEFAULT_STORE_SLUG (fallback store when the
# host names none), STOREFRONT_BASE_DOMAIN (optional, for <slug>.toko.tokophi.com routing).
FROM node:24-alpine AS build
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY . .
RUN npm ci
# SSR build needs no DB (page code + catalog queries run at runtime, not build) — bundling only.
RUN npm run build -w @tokophi/storefront

# ── deps: production dependencies of THIS workspace only (OPS-3, 2026-12-08). The runtime image used to be
#    the build stage — whole monorepo + every dev dependency + npm cache, 2.3 GB. `dist/server` imports
#    only the astro runtime, drizzle-orm, postgres, jose, cookie, sharp (astro:assets) — all prod deps.
FROM node:24-alpine AS deps
WORKDIR /app
COPY . .
# `--legacy-peer-deps`: @tokophi/ui declares `next` as a PEER (the Seller's composed widgets import
# next/link); npm 7+ installs peers, so every Astro app carried ~300 MB of Next it never imports
# (measured: dist/server has 0 imports of `next`). Prod deps are still resolved from the lockfile.
RUN npm ci --omit=dev --legacy-peer-deps --workspace @tokophi/storefront --include-workspace-root=false --ignore-scripts --no-audit --no-fund

# ── runtime: built output + pruned node_modules, non-root, no source and no build tooling.
FROM node:24-alpine
WORKDIR /app
# @astrojs/node standalone reads HOST/PORT from the env.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4327
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/apps/storefront/package.json ./apps/storefront/package.json
COPY --from=build /app/apps/storefront/dist ./apps/storefront/dist
USER node
EXPOSE 4327
CMD ["node", "apps/storefront/dist/server/entry.mjs"]
