import type { NextConfig } from "next";
import path from "node:path";
// Relative on purpose: next.config.ts is loaded before `transpilePackages` applies, so a workspace
// specifier cannot be resolved here. Pure module, no imports of its own.
import { ADMIN_CSP_REPORT_ONLY, APP_CSP_ENFORCED, CSP_REPORT_ONLY_HEADER } from "../../packages/lib/src/csp";

// Browser-side hardening (2026-11 review item 5). None of these is set by Cloudflare, so a live
// `curl -I` showed only HSTS. Nothing in this app is ever framed by another origin (the theme
// preview is a same-origin portal into an src-less iframe), so DENY costs nothing and closes
// clickjacking on the credential/payout screens. CSP is deliberately NOT here: it needs a
// Report-Only rollout first.
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: APP_CSP_ENFORCED },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // REPORT-ONLY (blocks nothing): measure what the surface really loads before enforcing. Reports land
  // in app/api/csp-report. Production only — `next dev` uses eval and would drown the signal.
  ...(process.env.NODE_ENV === "production" ? [{ key: CSP_REPORT_ONLY_HEADER, value: ADMIN_CSP_REPORT_ONLY }] : []),
];

const nextConfig: NextConfig = {
  // Self-contained server (OPS-3, 2026-12-08): `next build` traces exactly the files the server needs into
  // `.next/standalone`, so the image ships that instead of the monorepo's whole `node_modules` (~1.1 GB).
  // Tracing starts at the monorepo root so the workspace packages and hoisted deps are found.
  poweredByHeader: false,
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../../"),
  turbopack: {
    root: path.resolve(__dirname, "../../"),
  },
  transpilePackages: ["@tokophi/db", "@tokophi/lib", "@tokophi/sections", "@tokophi/ui"],
  serverExternalPackages: ["postgres", "sharp"],
  experimental: {
    // Every image upload (product photos, Files, logo, category image) is a Server Action. Next's
    // default body limit is 1 MB, while the UI and `MAX_BYTES` (lib/image-store.ts) promise 2 MB — so
    // a 1–2 MB photo passed the client check and died with a 413 ("gagal diunggah"). 3 MB leaves room
    // for the multipart envelope; `MAX_BYTES` stays the real boundary.
    serverActions: { bodySizeLimit: "3mb" },
  },
  // The whole merchant admin (app.tokophi.com) must stay out of search engines: login, /daftar,
  // the Akun/credential screens, printable /faktur/*, every /api/* route and every uploaded file.
  // `headers()` matches BEFORE the filesystem, so this covers API routes, /public assets and
  // non-HTML responses that a <meta> tag can never reach. (middleware.ts adds the same header to
  // its own redirects/rewrites, which short-circuit before this config is applied.)
  // Browsers still ask for /favicon.ico on some navigations; the only icon is app/icon.svg, so that
  // request was a 404 in the console on every such page (production included, measured 2026-12-19).
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.svg" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      // ⚠️ NOT /api/uploads/*. That route sets its OWN `Content-Security-Policy: sandbox; default-src
      // 'none'` on SVGs — the only thing stopping a stored `<svg><script>` from running on this origin
      // when someone opens the file directly — and a config header with the same key REPLACES it.
      // Measured 2026-11-02 (independent review): with the blanket rule the SVG came back with only
      // `frame-ancestors 'none'`. The route also sets its own nosniff.
      {
        source: "/((?!api/uploads/).*)",
        headers: SECURITY_HEADERS,
      },
      // EXCEPTION — merchant-uploaded media. These files live behind the admin app but are embedded
      // on the PUBLIC storefronts (storefront `mediaUrl()` rewrites /api/uploads/* onto the admin
      // origin), so they are shopper-facing product photos, not admin surface. Leaving the blanket
      // noindex on them would evict every merchant's product image from Google Images. `all` = no
      // indexing restrictions; a later rule with the same key overrides the earlier one.
      {
        source: "/api/uploads/:path*",
        headers: [{ key: "X-Robots-Tag", value: "all" }],
      },
    ];
  },
};

export default nextConfig;
