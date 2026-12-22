// Production entry for the landing. The adapter serves prerendered files without calling Astro middleware, so the
// security headers are set here, before its own handler (static files, redirects, 404) answers.
// `ASTRO_NODE_AUTOSTART=disabled` is the adapter's documented way to import that handler without its server.
import http from "node:http";

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
};

process.env.ASTRO_NODE_AUTOSTART = "disabled";
const { handler } = await import("./dist/server/entry.mjs");
const port = Number(process.env.PORT || 4328);
const host = process.env.HOST || "0.0.0.0";
http
  .createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    handler(req, res);
  })
  .listen(port, host, () => console.log(`[landing] listening on http://${host}:${port}`));
