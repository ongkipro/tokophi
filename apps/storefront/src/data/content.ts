// Storefront CMS content — articles (Blog/Jurnal) + pages (Halaman).
//
// Separate from catalog.ts on purpose: the catalog is ONE cached bundle loaded for every request
// (products, collections, templates), and blog posts have no business being pulled in on a product
// page. These are their own short-TTL cached reads, same contract as storeCodPolicy().
//
// INVARIANT (same as catalog.ts): nothing runs at module scope — `astro build` must stay DB-free.
//
// PUBLISHING IS A SECURITY BOUNDARY, not a filter: every query below hard-filters `status='terbit'`.
// A draft is unreleased merchant work — it must 404, not merely be absent from a listing, or a
// guessable handle would leak it.
import { db, schema } from "@tokophi/db";
import { publishedFirst } from "@tokophi/db/article-order";
import { and, eq } from "drizzle-orm";
import { cached } from "./cache";
import { mediaUrl } from "./catalog";

// A merchant's featured image is an UPLOAD (`/api/uploads/<name>`), served by the ADMIN app — the
// storefront is a different origin, so the raw path 404s here. Absolutised ONCE, in the read layer,
// rather than at each of the four render sites (the Jurnal card, /blog, the article page, and its
// og:image): a rule applied per call site is a rule that is one new call site from being forgotten.
// Seeded `/products/*.webp` paths are untouched — `mediaUrl` only rewrites `/api/uploads/`.
// og:image needs an absolute URL anyway, so this is the only place that can be right for all four.
const absMedia = <T extends { imageUrl: string | null }>(r: T): T => ({ ...r, imageUrl: r.imageUrl ? mediaUrl(r.imageUrl) : null });

export type ArticleCard = {
  handle: string;
  title: string;
  excerpt: string;
  imageUrl: string | null;
  author: string | null;
  blog: string | null;
  publishedAt: Date | null;
};
export type Article = ArticleCard & { body: string; seoTitle: string | null; seoDesc: string | null };
// `updatedAt` is here for the sitemap's `<lastmod>`, and it is trustworthy: `actions/pages.ts` sets it
// from ONE shared `fields()` used by both create and update, so every save moves it. (A `<lastmod>`
// that never changes is worse than none — crawlers stop believing the field, for the whole file.)
export type PageCard = { handle: string; title: string; updatedAt: Date };
export type Page = PageCard & { body: string; seoTitle: string | null; seoDesc: string | null };

// ---------- body rendering ----------
// `body` is PLAIN TEXT typed by the merchant into a textarea (the admin's rich-text editor is still
// on the backlog). It is NEVER injected as HTML — `set:html` on merchant-authored text would be a
// stored-XSS hole, and the text isn't HTML anyway. Blocks are separated by a blank line. Inside a
// block, consecutive lines starting with "- " are a list and the other lines are a paragraph — so a
// lead-in written straight above its list ("Yang perlu dihentikan:" then "- …" lines, the way
// merchants actually type it) renders as a paragraph followed by a list. It used to require EVERY
// line of the block to be an item, so that common shape collapsed into one paragraph with the
// dashes inline (seen live on /blog/cara-mencuci-batik, 2026-11-05). That is the whole format.
export type Block = { kind: "p"; text: string } | { kind: "ul"; items: string[] };

export function parseBody(body: string | null | undefined): Block[] {
  const out: Block[] = [];
  for (const chunk of (body ?? "").split(/\r?\n\s*\r?\n/)) {
    let para: string[] = [];
    let items: string[] = [];
    const flushPara = () => {
      if (para.length) out.push({ kind: "p", text: para.join(" ") });
      para = [];
    };
    const flushList = () => {
      if (items.length) out.push({ kind: "ul", items });
      items = [];
    };
    for (const raw of chunk.split(/\r?\n/)) {
      const l = raw.trim();
      if (!l) continue;
      if (l.startsWith("- ")) {
        flushPara();
        const item = l.slice(2).trim();
        if (item) items.push(item);
      } else {
        flushList();
        para.push(l);
      }
    }
    flushPara();
    flushList();
  }
  return out;
}

/** Rough read time, shown on the article header. ~200 wpm, floored at 1 minute. */
export const readMinutes = (body: string | null | undefined) =>
  Math.max(1, Math.round((body ?? "").trim().split(/\s+/).filter(Boolean).length / 200));

/** Server-side only (SSR): a fixed published_at, so this is deterministic — never `Date.now()`. */
export const formatDate = (d: Date | null) =>
  d
    ? d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : "";

// ---------- queries ----------
export async function getArticles(storeId: string): Promise<ArticleCard[]> {
  return cached(`content:articles:${storeId}`, async () => {
    const rows = await db
      .select({
        handle: schema.articles.handle,
        title: schema.articles.title,
        excerpt: schema.articles.excerpt,
        imageUrl: schema.articles.imageUrl,
        author: schema.articles.author,
        blog: schema.blogs.title,
        publishedAt: schema.articles.publishedAt,
      })
      .from(schema.articles)
      .leftJoin(schema.blogs, eq(schema.blogs.id, schema.articles.blogId))
      .where(and(eq(schema.articles.storeId, storeId), eq(schema.articles.status, "terbit")))
      // ONE definition of "blog order", shared with the seller's list (`@tokophi/db/article-order`).
      //
      // This was a bare `desc(publishedAt)` — the same expression the admin had, and the admin's was
      // a real bug: `DESC` is NULLS FIRST in Postgres, so every draft sat above every published post.
      // The rule was fixed in `apps/admin/lib/data/`, which **the storefront cannot import**, so this
      // copy stayed bare. That is the N17 shape exactly: a rule in the wrong package is a rule only
      // one surface can obey. It now lives in `packages/db`, which both already depend on.
      //
      // ⚠️ On THIS query `nulls last` changes nothing today and is still not decoration: the filter
      // is `status='terbit'`, and `publishedAtFor()` (admin) guarantees a published row has a date —
      // an invariant held in a DIFFERENT app, by one function, with nothing here to enforce it. What
      // this line DOES change today is determinism: `title asc` settles two posts published in the
      // same second, which a bare `desc` leaves to the query plan, so the blog could reorder itself
      // between two loads of unchanged data.
      .orderBy(publishedFirst());
    return rows.map((r) => absMedia({ ...r, excerpt: r.excerpt ?? "" }));
  });
}

export async function getArticle(storeId: string, handle: string): Promise<Article | null> {
  return cached(`content:article:${storeId}:${handle}`, async () => {
    const [row] = await db
      .select({
        handle: schema.articles.handle,
        title: schema.articles.title,
        excerpt: schema.articles.excerpt,
        imageUrl: schema.articles.imageUrl,
        author: schema.articles.author,
        blog: schema.blogs.title,
        publishedAt: schema.articles.publishedAt,
        body: schema.articles.body,
        seoTitle: schema.articles.seoTitle,
        seoDesc: schema.articles.seoDesc,
      })
      .from(schema.articles)
      .leftJoin(schema.blogs, eq(schema.blogs.id, schema.articles.blogId))
      .where(
        and(
          eq(schema.articles.storeId, storeId),
          eq(schema.articles.handle, handle),
          eq(schema.articles.status, "terbit"),
        ),
      )
      .limit(1);
    return row ? absMedia({ ...row, excerpt: row.excerpt ?? "", body: row.body ?? "" }) : null;
  });
}

export async function getPages(storeId: string): Promise<PageCard[]> {
  return cached(`content:pages:${storeId}`, async () => {
    return db
      .select({ handle: schema.pages.handle, title: schema.pages.title, updatedAt: schema.pages.updatedAt })
      .from(schema.pages)
      .where(and(eq(schema.pages.storeId, storeId), eq(schema.pages.status, "terbit")))
      .orderBy(schema.pages.title);
  });
}

export async function getPage(storeId: string, handle: string): Promise<Page | null> {
  return cached(`content:page:${storeId}:${handle}`, async () => {
    const [row] = await db
      .select({
        handle: schema.pages.handle,
        title: schema.pages.title,
        body: schema.pages.body,
        seoTitle: schema.pages.seoTitle,
        seoDesc: schema.pages.seoDesc,
        updatedAt: schema.pages.updatedAt,
      })
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.storeId, storeId),
          eq(schema.pages.handle, handle),
          eq(schema.pages.status, "terbit"),
        ),
      )
      .limit(1);
    return row ? { ...row, body: row.body ?? "" } : null;
  });
}
