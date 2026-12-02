-- 0134 (UI-REVIEW-1202 follow-up, owner 2026-12-03): SEO fields for static pages (Halaman).
--
-- The Halaman editor has shown a "Pratinjau mesin pencari" card with "Judul halaman (SEO)" and
-- "Deskripsi meta" inputs since it was built, and neither was ever saved: `pages` had no column for
-- them, so the merchant typed, pressed Simpan, and lost both (the Panduan had to say so). Articles
-- (`articles.seo_title/seo_desc`, 0000) and products (0071) already carry the same pair, and the
-- storefront prefers them over the title; pages now match.
--
-- NULL = not set: the storefront falls back to the page title and its generated description, exactly
-- as before this migration. Idempotent (`if not exists`) so a re-run or a batched apply never aborts.
alter table "pages" add column if not exists "seo_title" text;
alter table "pages" add column if not exists "seo_desc" text;

comment on column "pages"."seo_title" is 'Merchant SEO title override for /halaman/<handle>; NULL = use pages.title.';
comment on column "pages"."seo_desc" is 'Merchant meta description for /halaman/<handle>; NULL = storefront default.';
