# TokoΦ database jobs — the `migrate` and `seed` one-shot services (docker-compose.coolify.yml) and the
# documented `docker exec … tsx src/verify-ledger.ts`-style operator runs. BUILD CONTEXT = repo root.
#
# OPS-3 (2026-12-08): these jobs used to run in the full Seller image (2.9 GB of monorepo + every dev
# dependency) only because it happened to contain `drizzle-kit` and `tsx`. They need far less:
#   · packages/db (schema, migrations, seed scripts, reference data) + packages/lib (imported by seeds);
#   · drizzle-orm + postgres (runtime), drizzle-kit (migrate), tsx (run the TypeScript seeds), sharp (the
#     product/journal seeds encode WebP);
#   · apps/admin/public/{products,journal} — the source images those seeds read — and the uploads volume
#     mount point apps/admin/public/uploads they write to (same path as before).
# The scripts run from /app/packages/db (`cd packages/db` in the compose `command:`), exactly as before.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/db/package.json packages/db/
COPY packages/lib/package.json packages/lib/
COPY packages/sections/package.json packages/sections/
# The other workspaces' manifests must exist for `npm ci` to accept the root lockfile; their sources do not.
COPY apps/admin/package.json apps/admin/
COPY apps/super-admin/package.json apps/super-admin/
COPY apps/storefront/package.json apps/storefront/
COPY apps/landing/package.json apps/landing/
COPY apps/account/package.json apps/account/
COPY apps/affiliate/package.json apps/affiliate/
COPY apps/docs/package.json apps/docs/
COPY packages/ui/package.json packages/ui/
# @tokophi/db with its dev deps (drizzle-kit, tsx), from the lockfile. `--include-workspace-root=false`
# skips the root's own dev deps (vitest, astro, typescript — 1 GB when they slipped in).
RUN npm ci -w @tokophi/db --include-workspace-root=false --ignore-scripts --no-audit --no-fund
# `sharp` is a Seller dependency the product/journal seeds also use. Installed on its own, in a scratch
# folder at the lockfile's exact version, then moved in — an `npm install` in the workspace would re-plan
# (and re-install) every workspace. sharp ships prebuilt binaries as optional deps; no install script.
RUN V=$(node -p "require('./package-lock.json').packages['node_modules/sharp'].version") \
 && mkdir /tmp/sharp && cd /tmp/sharp && npm init -y >/dev/null \
 && npm install --no-audit --no-fund --omit=dev "sharp@$V" \
 && cp -r node_modules/. /app/node_modules/ && rm -rf /tmp/sharp /root/.npm

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages/db ./packages/db
COPY packages/lib ./packages/lib
COPY packages/sections/package.json ./packages/sections/package.json
COPY apps/admin/public/products ./apps/admin/public/products
COPY apps/admin/public/journal ./apps/admin/public/journal
RUN mkdir -p apps/admin/public/uploads && chown -R node:node apps/admin/public/uploads
# The seeds WRITE WebP files into the shared uploads volume. Run as `node` (uid 1000) — the same user the
# Seller server runs as since OPS-3 — or every seeded file is root-owned and `deleteMedia` cannot unlink it.
USER node
# WORKDIR stays /app, like the old Seller image: the compose `command:`s start with `cd packages/db`, and the
# documented operator runs use `docker exec -w /app/packages/db`.
CMD ["sh", "-c", "cd packages/db && npx drizzle-kit migrate"]
