# TokoΦ Seller (apps/admin, Next.js). BUILD CONTEXT = repo root (npm workspaces monorepo):
#   docker build -f apps/admin/Dockerfile -t tokophi-admin .
#
# Multi-stage (OPS-3, 2026-12-08). The runtime image used to BE the build stage: the whole monorepo, every
# workspace's dev dependencies, the npm cache and `.next/cache` — 2.9 GB per deploy. Now:
#   build   → `npm ci` + `next build` with `output: "standalone"` (next.config.ts), which traces exactly the
#             files the server imports (incl. sharp's native binary and postgres) into `.next/standalone`;
#   runtime → that folder + `.next/static` + `public/`, non-root, `node server.js`. No npm, no source.
# The migrate/seed one-shot jobs use their OWN image (packages/db/Dockerfile), not this one.
FROM node:24-alpine AS build
RUN apk add --no-cache libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# copy the whole monorepo (node_modules/.next/.env excluded via .dockerignore)
COPY . .
RUN npm ci
# `@tokophi/db` defaults production imports to the restricted app-role path. Build uses the owner path
# explicitly with a dummy URL so route collection can import the module without a real database.
RUN DATABASE_RUNTIME_ROLE=owner DATABASE_URL=postgres://build:build@localhost:5432/build npm run build -w @tokophi/admin

FROM node:24-alpine
WORKDIR /app
# HOSTNAME=:: (dual-stack), NOT the standalone default 0.0.0.0: the compose healthcheck calls
# `wget http://localhost:3000/…` and busybox resolves localhost to ::1 first. `next start` bound :: too,
# so this keeps the old behaviour (measured 2026-12-08: 0.0.0.0 ⇒ the localhost probe FAILS).
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=::
# Standalone keeps the monorepo layout: the server lives at apps/admin/server.js and chdir()s there, so
# `process.cwd()/public/uploads` (lib/image-store.ts, the uploads volume) is /app/apps/admin/public/uploads
# exactly as before. `node` = uid 1000, which already owns every file on the uploads volume.
COPY --from=build --chown=node:node /app/apps/admin/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/admin/.next/static ./apps/admin/.next/static
COPY --from=build --chown=node:node /app/apps/admin/public ./apps/admin/public
RUN mkdir -p /app/apps/admin/public/uploads && chown node:node /app/apps/admin/public/uploads
USER node
EXPOSE 3000
CMD ["node", "apps/admin/server.js"]
