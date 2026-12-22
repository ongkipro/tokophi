# TokoΦ landing (Astro STATIC, served by @astrojs/node standalone). BUILD CONTEXT = repo root (monorepo).
# The front door for tokophi.com (apex + www). NO database: the build and the runtime never touch
# Postgres (no DATABASE_URL, no @tokophi/db dep) — this page must be servable even if everything
# else is down. Every route is prerendered at build time; the node process only serves dist/client.
# Build-time env (baked into the HTML, PUBLIC_* only):
#   PUBLIC_LOGIN_URL  (default https://app.tokophi.com/login)
#   PUBLIC_SIGNUP_URL (default https://app.tokophi.com/daftar)
#   PUBLIC_DEMO_URL   (default https://batiknusantara.tokophi.id) — the "Buka demo" store
#   PUBLIC_LEGAL_NAME / PUBLIC_LEGAL_ADDRESS / PUBLIC_CONTACT_EMAIL / PUBLIC_CONTACT_WHATSAPP
#     — the operating entity and how to reach it. NO DEFAULTS ON PURPOSE: nothing in this repo
#     establishes them, and /privasi + /kontak print an explicit "belum dicantumkan" notice while
#     they are empty rather than rendering an invented placeholder as if it were a real fact.
#     See apps/landing/src/lib/identity.ts.
# Runtime env: HOST (0.0.0.0), PORT (4328).
FROM node:24-alpine AS build
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY . .
RUN npm ci
# Defaults MUST live here: a bare `ARG X` with no build-arg passed sets X to the empty string,
# which is not `undefined` — the page's fallback would not fire and the CTAs would render href="".
ARG PUBLIC_LOGIN_URL=https://app.tokophi.com/login
ARG PUBLIC_SIGNUP_URL=https://app.tokophi.com/daftar
ARG PUBLIC_DEMO_URL=https://batiknusantara.tokophi.id
ENV PUBLIC_LOGIN_URL=${PUBLIC_LOGIN_URL}
ENV PUBLIC_SIGNUP_URL=${PUBLIC_SIGNUP_URL}
ENV PUBLIC_DEMO_URL=${PUBLIC_DEMO_URL}
# Identity: empty by design (see the header). An empty value here is exactly what the page treats
# as "not supplied" — that is the whole contract, so do NOT invent defaults for these four.
ARG PUBLIC_LEGAL_NAME=
ARG PUBLIC_LEGAL_ADDRESS=
ARG PUBLIC_CONTACT_EMAIL=
ARG PUBLIC_CONTACT_WHATSAPP=
ENV PUBLIC_LEGAL_NAME=${PUBLIC_LEGAL_NAME}
ENV PUBLIC_LEGAL_ADDRESS=${PUBLIC_LEGAL_ADDRESS}
ENV PUBLIC_CONTACT_EMAIL=${PUBLIC_CONTACT_EMAIL}
ENV PUBLIC_CONTACT_WHATSAPP=${PUBLIC_CONTACT_WHATSAPP}
RUN npm run build -w @tokophi/landing

# ── deps / runtime (OPS-3, 2026-12-08): production dependencies of THIS workspace only + the built
#    output, non-root. The image used to be the build stage (2.3 GB) for a fully prerendered site.
FROM node:24-alpine AS deps
WORKDIR /app
COPY . .
# `--legacy-peer-deps`: @tokophi/ui declares `next` as a PEER (the Seller's composed widgets import
# next/link); npm 7+ installs peers, so every Astro app carried ~300 MB of Next it never imports
# (measured: dist/server has 0 imports of `next`). Prod deps are still resolved from the lockfile.
RUN npm ci --omit=dev --legacy-peer-deps --workspace @tokophi/landing --include-workspace-root=false --ignore-scripts --no-audit --no-fund

FROM node:24-alpine
WORKDIR /app
# @astrojs/node standalone reads HOST/PORT from the env and binds IPv4 only —
# the container healthcheck MUST use http://127.0.0.1:4328/ (busybox `wget localhost`
# resolves ::1 first and would report a false 'unhealthy'). See specs/docs/DEPLOY.md.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4328
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/apps/landing/package.json ./apps/landing/package.json
COPY --from=build /app/apps/landing/dist ./apps/landing/dist
COPY --from=build /app/apps/landing/serve.mjs ./apps/landing/serve.mjs
USER node
EXPOSE 4328
# serve.mjs = the adapter's own handler + the security headers it cannot send for static files.
CMD ["node", "apps/landing/serve.mjs"]
