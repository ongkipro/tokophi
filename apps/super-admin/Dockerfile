# TokoΦ Super Admin (apps/super-admin, Next.js). BUILD CONTEXT = repo root (npm workspaces monorepo):
#   docker build -f apps/super-admin/Dockerfile -t tokophi-super .
# Multi-stage (OPS-3, 2026-12-08): build with `output: "standalone"`, ship only the traced server +
# `.next/static`, non-root. (The app has no `public/`.) It reads the backup volumes READ-ONLY at runtime
# (lib/backup-health.ts) — mounted by compose, nothing in the image.
FROM node:24-alpine AS build
RUN apk add --no-cache libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm ci
# `@tokophi/db` defaults production imports to the restricted app-role path. Build uses the owner
# path explicitly with a dummy URL so route collection can import the module without a real database.
RUN DATABASE_RUNTIME_ROLE=owner DATABASE_URL=postgres://build:build@localhost:5432/build npm run build -w @tokophi/super-admin

FROM node:24-alpine
WORKDIR /app
# HOSTNAME=:: (dual-stack), NOT the standalone default 0.0.0.0: the compose healthcheck calls
# `wget http://localhost:3001/…` and busybox resolves localhost to ::1 first. `next start` bound :: too,
# so this keeps the old behaviour (measured 2026-12-08: 0.0.0.0 ⇒ the localhost probe FAILS).
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3001 HOSTNAME=::
COPY --from=build --chown=node:node /app/apps/super-admin/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/super-admin/.next/static ./apps/super-admin/.next/static
USER node
EXPOSE 3001
CMD ["node", "apps/super-admin/server.js"]
