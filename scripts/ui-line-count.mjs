#!/usr/bin/env node
// UI-BOARD: counts the visible LINES on a screen, so "fewer lines" is a number and not an opinion.
//
// A "line" is an element inside the viewport that renders a border edge, a 1px ring (a box-shadow with
// 1px spread), or is a rule (<hr>, data-slot="separator"). It reports boxes (elements) and edges.
//
//   LOGIN_EMAIL=… LOGIN_PASSWORD=… node scripts/ui-line-count.mjs http://localhost:3000 / /pesanan
//
// Sign-in is optional: without LOGIN_EMAIL the routes are opened as they are. Sizes: 1440x900, 390x844.
// Needs Playwright and a Chrome; set CHROME_PATH if it is not /usr/bin/google-chrome.
import { chromium } from "playwright";

const [base, ...routes] = process.argv.slice(2);
if (!base || !routes.length) {
  console.error("usage: node scripts/ui-line-count.mjs <base-url> <route> [route…]");
  process.exit(2);
}

const count = () => {
  let boxes = 0, edges = 0;
  const visible = (c) => c && !/rgba?\(\s*\d+,\s*\d+,\s*\d+,\s*0\)|transparent/.test(c);
  for (const e of document.querySelectorAll("body *")) {
    const r = e.getBoundingClientRect();
    if (r.width < 8 || r.height < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const cs = getComputedStyle(e);
    if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) continue;
    let k = 0;
    for (const s of ["Top", "Right", "Bottom", "Left"])
      if (parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== "none" && visible(cs[`border${s}Color`])) k++;
    if (/0px 0px 0px 1px/.test(cs.boxShadow)) k += 4;
    if (e.tagName === "HR" || e.getAttribute("data-slot") === "separator") k = Math.max(k, 1);
    if (k) { boxes++; edges += k; }
  }
  return { boxes, edges, overflowX: document.documentElement.scrollWidth - innerWidth };
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome" });
for (const [width, height] of [[1440, 900], [390, 844]]) {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 140)); });
  if (process.env.LOGIN_EMAIL) {
    await page.goto(base + "/login", { waitUntil: "networkidle", timeout: 240000 });
    await page.fill('input[type="email"]', process.env.LOGIN_EMAIL);
    await page.fill('input[type="password"]', process.env.LOGIN_PASSWORD ?? "");
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle", timeout: 240000 }).catch(() => {}), page.click('button[type="submit"]')]);
  }
  for (const route of routes) {
    await page.goto(base + route, { waitUntil: "networkidle", timeout: 240000 });
    await page.waitForTimeout(1500);
    console.log(`${route} @${width}`, JSON.stringify(await page.evaluate(count)));
  }
  console.log(`console errors @${width}: ${errors.length}`, errors.slice(0, 3));
  await page.close();
}
await browser.close();
