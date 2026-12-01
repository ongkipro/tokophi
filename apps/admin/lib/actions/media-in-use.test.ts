import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import postgres, { type Sql } from "postgres";
import { deleteMedia } from "./media";

// O-08 (REV-1130): `deleteMedia` must refuse deleting any image still referenced by a product,
// collection, blog article, store logo/favicon, or Store Builder page template, leaving both the DB
// row and the file on disk untouched.

const h = vi.hoisted(() => ({
  storeId: "",
  deletedUrls: [] as string[],
  tenant: null as unknown as <T>(
    storeId: string,
    fn: (db: PostgresJsDatabase) => Promise<T>,
  ) => Promise<T>,
}));

vi.mock("@tokophi/db", async () => ({
  db: null,
  schema: await import("@tokophi/db/schema"),
}));
vi.mock("@/lib/rbac", () => ({
  requireCapability: async (cap: string) => {
    if (cap !== "media:write") throw new Error(`unexpected capability: ${cap}`);
    return { storeId: h.storeId };
  },
}));
vi.mock("@/lib/tenant", () => ({
  withCurrentTenant: vi.fn(),
  withTenant: <T>(storeId: string, fn: (db: PostgresJsDatabase) => Promise<T>) =>
    h.tenant(storeId, fn),
}));
vi.mock("@/lib/image-store", () => ({
  saveImage: vi.fn(),
  checkFile: vi.fn(),
  deleteImageFile: async (url: string) => {
    h.deletedUrls.push(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const URL = process.env.TEST_DATABASE_URL;
const suite = URL ? describe : describe.skip;
let client: Sql;
let db: PostgresJsDatabase;

beforeAll(() => {
  if (!URL) return;
  client = postgres(URL, { max: 4 });
  db = drizzle(client, { casing: "snake_case" });
  h.tenant = async <T>(storeId: string, fn: (tenantDb: PostgresJsDatabase) => Promise<T>) =>
    db.transaction(async (tx) => {
      if (storeId !== h.storeId) throw new Error("action escaped its authenticated store");
      await tx.execute(sql`select set_config('app.store_id', ${storeId}, true)`);
      await tx.execute(sql`set local role tokophi_app`);
      return fn(tx as unknown as PostgresJsDatabase);
    });
});

afterAll(async () => {
  if (client) await client.end();
});

suite("O-08: deleteMedia in-use reference check (real PostgreSQL)", () => {
  it("refuses deleting media used by a product, collection, logo, or template and deletes unreferenced media", async () => {
    const token = randomUUID().slice(0, 8);
    const [account] = (await db.execute(
      sql`insert into accounts (name) values (${`O08 ${token}`}) returning id`,
    )) as unknown as { id: string }[];
    const [store] = (await db.execute(sql`
      insert into stores (account_id, name, slug)
      values (${account.id}, ${`O08 ${token}`}, ${`o08-${token}`}) returning id`)) as unknown as {
      id: string;
    }[];
    h.storeId = store.id;
    h.deletedUrls.length = 0;

    const urlProd = `/api/uploads/o08-prod-${token}.webp`;
    const urlCol = `/api/uploads/o08-col-${token}.webp`;
    const urlLogo = `/api/uploads/o08-logo-${token}.webp`;
    const urlTpl = `/api/uploads/o08-tpl-${token}.webp`;
    const urlFree = `/api/uploads/o08-free-${token}.webp`;

    const insertMedia = async (url: string) => {
      const [row] = (await db.execute(sql`
        insert into media (store_id, url, filename, mime, size_bytes)
        values (${store.id}, ${url}, 'test.webp', 'image/webp', 1024)
        returning id`)) as unknown as { id: string }[];
      return row.id;
    };

    try {
      const idProd = await insertMedia(urlProd);
      const [prod] = (await db.execute(sql`
        insert into products (store_id, title, handle, number)
        values (${store.id}, 'Kemeja', ${`kemeja-${token}`}, 1) returning id`)) as unknown as {
        id: string;
      }[];
      await db.execute(sql`
        insert into product_media (product_id, url, position)
        values (${prod.id}, ${urlProd}, 0)`);

      const idCol = await insertMedia(urlCol);
      await db.execute(sql`
        insert into collections (store_id, title, handle, image_url)
        values (${store.id}, 'Koleksi', ${`kol-${token}`}, ${urlCol})`);

      const idLogo = await insertMedia(urlLogo);
      await db.execute(sql`update stores set logo_url = ${urlLogo} where id = ${store.id}`);

      const idTpl = await insertMedia(urlTpl);
      await db.execute(sql`
        insert into page_templates (store_id, type, name, sections)
        values (${store.id}, 'homepage', 'Beranda', ${JSON.stringify([{ type: "Hero", props: { image: urlTpl } }])}::jsonb)`);

      const idFree = await insertMedia(urlFree);

      // Every referenced file is refused naming the place and left untouched in DB + disk.
      const resProd = await deleteMedia(idProd);
      expect(resProd.ok).toBe(false);
      expect(resProd.error).toContain("produk");

      const resCol = await deleteMedia(idCol);
      expect(resCol.ok).toBe(false);
      expect(resCol.error).toContain("koleksi");

      const resLogo = await deleteMedia(idLogo);
      expect(resLogo.ok).toBe(false);
      expect(resLogo.error).toContain("logo/ikon toko");

      const resTpl = await deleteMedia(idTpl);
      expect(resTpl.ok).toBe(false);
      expect(resTpl.error).toContain("tema toko");

      expect(h.deletedUrls).toEqual([]);

      // Unreferenced media deletes cleanly and removes the disk file.
      const resFree = await deleteMedia(idFree);
      expect(resFree).toEqual({ ok: true });
      expect(h.deletedUrls).toEqual([urlFree]);

      // Referenced media rows still exist in DB.
      const remaining = (await db.execute(
        sql`select count(*)::int as n from media where store_id = ${store.id}`,
      )) as unknown as { n: number }[];
      expect(remaining[0].n).toBe(4);
    } finally {
      await db.execute(sql`delete from page_templates where store_id = ${store.id}`);
      await db.execute(sql`delete from collections where store_id = ${store.id}`);
      await db.execute(sql`delete from product_media where product_id in (select id from products where store_id = ${store.id})`);
      await db.execute(sql`delete from products where store_id = ${store.id}`);
      await db.execute(sql`delete from media where store_id = ${store.id}`);
      await db.execute(sql`delete from stores where id = ${store.id}`);
      await db.execute(sql`delete from accounts where id = ${account.id}`);
    }
  });
});
