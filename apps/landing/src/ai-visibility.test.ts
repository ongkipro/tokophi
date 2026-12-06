// tokophi.com is meant to be read by search engines AND AI systems (owner decision 2026-12-05,
// "aku butuh di index ai"). These pin the three things that decision rests on, so a well-meaning
// "privacy" edit cannot quietly undo it:
//   1. our robots.txt blocks nothing and names the sitemap;
//   2. the IndexNow key file is well-formed on both public hosts (scripts/indexnow.mjs reads it);
//   3. every FAQ answer is plain, self-contained text built from enforced constants (the FAQPage
//      JSON-LD is generated from the same array the page renders, so it cannot say something the
//      page does not).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FAQ, PAYMENT_FAQ, faqJsonLd } from "./lib/faq";

const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("tokophi.com is open to search and AI crawlers", () => {
  it("landing robots.txt allows everything and points at the sitemap", () => {
    const rules = read("apps/landing/public/robots.txt")
      .split("\n")
      .map((l) => l.replace(/#.*/, "").trim())
      .filter(Boolean);
    expect(rules.filter((l) => /^disallow:\s*\S/i.test(l))).toEqual([]);
    expect(rules).toContain("Sitemap: https://tokophi.com/sitemap.xml");
  });

  it.each(["apps/landing/public", "apps/docs/public"])("%s serves an IndexNow key file whose content is its name", (dir) => {
    const keys = readdirSync(join(ROOT, dir)).filter((n) => /^[a-f0-9]{32}\.txt$/.test(n));
    expect(keys).toHaveLength(1);
    expect(`${read(`${dir}/${keys[0]}`).trim()}.txt`).toBe(keys[0]);
  });
});

describe("FAQ answers are quotable on their own", () => {
  it.each([["harga", FAQ], ["pembayaran-pengiriman", PAYMENT_FAQ]] as const)("%s: the JSON-LD mirrors the list one to one", (_page, items) => {
    expect(items.length).toBeGreaterThanOrEqual(5);
    const ld = faqJsonLd(items);
    expect(ld.mainEntity.map((q) => q.name)).toEqual(items.map((f) => f.q));
    expect(ld.mainEntity.map((q) => q.acceptedAnswer.text)).toEqual(items.map((f) => f.a));
  });

  it("no question appears twice across pages (one URL answers it)", () => {
    const qs = [...FAQ, ...PAYMENT_FAQ].map((f) => f.q);
    expect(new Set(qs).size).toBe(qs.length);
  });

  it("no answer leans on context it does not carry, or on a template that failed to fill", () => {
    for (const { q, a } of [...FAQ, ...PAYMENT_FAQ]) {
      expect(q.endsWith("?"), q).toBe(true);
      expect(a, q).not.toMatch(/\bundefined\b|\bNaN\b|\$\{|seperti di atas|lihat di atas/);
      expect(a.length, q).toBeGreaterThan(60);
    }
  });
});
