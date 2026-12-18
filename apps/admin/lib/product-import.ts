// CSV product import: the PURE half. The browser uses it to preview a file, and `importProducts`
// (lib/actions/products.ts) runs the SAME validation again on what it receives, because the preview is
// UX and the action is the boundary. No DB, no React, no "use server" here.
//
// Scope of the first version, on purpose: one row = one product with a single default variant, every
// product lands as a DRAFT, nothing existing is updated. Variants and images are not read from the file.
import { PRODUCT_TITLE_MAX } from "@/lib/product-text";

export const IMPORT_MAX_ROWS = 200;
export const IMPORT_MAX_BYTES = 512 * 1024;
/** Postgres `integer` holds weight; money is bigint but a price past this is a typo, not a product. */
const MAX_WEIGHT_GRAMS = 1_000_000;
const MAX_IDR = 100_000_000_000;
const MAX_STOCK = 1_000_000;
const MAX_TEXT = 100;
const MAX_DESCRIPTION = 20_000;
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;

/** The file's columns, in template order. `key` is the header the merchant sees and must keep. */
export const IMPORT_COLUMNS = [
  { key: "nama", label: "Nama produk", required: true },
  { key: "deskripsi", label: "Deskripsi", required: false },
  { key: "harga", label: "Harga", required: true },
  { key: "harga_coret", label: "Harga coret", required: false },
  { key: "sku", label: "SKU", required: false },
  { key: "berat_gram", label: "Berat (gram)", required: false },
  { key: "stok", label: "Stok", required: false },
  { key: "kategori", label: "Kategori", required: false },
] as const;
type ColumnKey = (typeof IMPORT_COLUMNS)[number]["key"];

/** One product as the action receives it. Plain data only: it crosses the client/server boundary. */
export type ImportItem = {
  name: string;
  description: string;
  price: number;
  compareAt: number | null;
  sku: string;
  weightGrams: number | null;
  stock: number;
  category: string;
};

export type ImportRow = { line: number; name: string; item: ImportItem | null; errors: string[] };
export type ImportParse = { fatal: string | null; rows: ImportRow[] };

/**
 * RFC 4180 reader: quoted fields, doubled quotes, line breaks inside quotes, CRLF or LF, a leading BOM.
 * The delimiter is `,` or `;`, whichever the header line uses more outside quotes. Excel with Indonesian
 * regional settings writes `;`, and refusing its own "Save as CSV" would refuse most real files.
 */
export function parseCsv(input: string): string[][] {
  return readCsv(input).rows;
}

/** `unclosed`: the file ended inside a quoted field, so every row after that quote was swallowed. */
function readCsv(input: string): { rows: string[][]; unclosed: boolean } {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === "") { quoted = true; continue; }
    if (c === delimiter) { row.push(field); field = ""; continue; }
    if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      rows.push(row); row = [];
      continue;
    }
    field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  // A spreadsheet pads the sheet with empty lines; they are not products.
  return { rows: rows.filter((r) => r.some((cell) => cell.trim() !== "")), unclosed: quoted };
}

function detectDelimiter(text: string): "," | ";" {
  let commas = 0, semis = 0, quoted = false;
  // Start at the first line that has content: a blank first line must not decide the delimiter.
  let start = 0;
  while (start < text.length && /\s/.test(text[start])) start++;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && c === ",") commas++;
    else if (!quoted && c === ";") semis++;
  }
  return semis > commas ? ";" : ",";
}

/**
 * A whole, non-negative number as a merchant types it: `150000`, `150.000`, `Rp 150.000`.
 * Returns `null` for anything else. Deliberately narrow: `150,000` and `150000.50` are refused instead
 * of guessed, because the two readings differ by a factor of a thousand and this is a price.
 */
export function parseWholeNumber(raw: string): number | null {
  const s = raw.trim().replace(/^rp\.?\s*/i, "");
  // The grouped form may not start with 0: "0.500" is a decimal someone typed, not five hundred.
  if (!/^(\d+|[1-9]\d{0,2}(\.\d{3})+)$/.test(s)) return null;
  const n = Number(s.replace(/\./g, ""));
  return Number.isSafeInteger(n) ? n : null;
}

const NUMBER_HINT = "tulis angka bulat tanpa koma, contoh 150000 atau 150.000";

/** The merchant-facing problems of one product, empty when it can be imported. */
export function importItemProblems(item: ImportItem): string[] {
  const errors: string[] = [];
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  // NUL and the other C0 controls (tab and line breaks aside) cannot be stored in a Postgres text column.
  for (const v of [item.name, item.description, item.sku, item.category]) {
    if (typeof v === "string" && CONTROL_CHARS.test(v)) { errors.push("Ada karakter yang tidak didukung (karakter kontrol). Hapus lalu coba lagi."); break; }
  }
  if (typeof item.name !== "string" || !item.name.trim()) errors.push("Nama produk wajib diisi.");
  else if (item.name.trim().length > PRODUCT_TITLE_MAX) errors.push(`Nama produk maksimal ${PRODUCT_TITLE_MAX} karakter (sekarang ${item.name.trim().length}).`);
  else if (!slugify(item.name)) errors.push("Nama produk harus mengandung huruf atau angka.");
  if (typeof item.description !== "string" || item.description.length > MAX_DESCRIPTION) errors.push(`Deskripsi maksimal ${MAX_DESCRIPTION} karakter.`);
  if (!whole(item.price) || item.price > MAX_IDR) errors.push("Harga tidak valid.");
  else if (item.price === 0) errors.push("Harga wajib diisi dan lebih dari 0.");
  if (item.compareAt !== null) {
    if (!whole(item.compareAt) || item.compareAt > MAX_IDR) errors.push("Harga coret tidak valid.");
    else if (whole(item.price) && item.compareAt <= item.price) errors.push("Harga coret harus lebih tinggi dari harga.");
  }
  if (typeof item.sku !== "string" || item.sku.length > MAX_TEXT) errors.push(`SKU maksimal ${MAX_TEXT} karakter.`);
  if (item.weightGrams !== null && (!whole(item.weightGrams) || item.weightGrams > MAX_WEIGHT_GRAMS)) errors.push("Berat tidak valid.");
  if (!whole(item.stock) || item.stock > MAX_STOCK) errors.push("Stok tidak valid.");
  if (typeof item.category !== "string" || item.category.length > MAX_TEXT) errors.push(`Kategori maksimal ${MAX_TEXT} karakter.`);
  return errors;
}

/** Read a CSV file's text into per-row products and per-row problems. Never throws. */
export function parseImport(text: string): ImportParse {
  const { rows: table, unclosed } = readCsv(text);
  if (unclosed) return { fatal: 'Ada tanda kutip (") yang tidak ditutup, sehingga baris setelahnya tidak terbaca. Periksa file, lalu simpan ulang sebagai CSV.', rows: [] };
  if (!table.length) return { fatal: "File kosong.", rows: [] };
  const header = table[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const index = new Map<ColumnKey, number>();
  for (const col of IMPORT_COLUMNS) {
    const at = header.indexOf(col.key);
    if (at !== -1) index.set(col.key, at);
  }
  const missing = IMPORT_COLUMNS.filter((c) => c.required && !index.has(c.key)).map((c) => c.key);
  if (missing.length) {
    return { fatal: `Kolom wajib tidak ditemukan: ${missing.join(", ")}. Pakai baris judul dari template.`, rows: [] };
  }
  const body = table.slice(1);
  if (!body.length) return { fatal: "File hanya berisi baris judul, belum ada produk.", rows: [] };
  if (body.length > IMPORT_MAX_ROWS) {
    return { fatal: `File berisi ${body.length} produk. Maksimal ${IMPORT_MAX_ROWS} per file, pecah menjadi beberapa file.`, rows: [] };
  }

  const rows = body.map((cells, i): ImportRow => {
    const cell = (key: ColumnKey) => (index.has(key) ? (cells[index.get(key)!] ?? "").trim() : "");
    const errors: string[] = [];
    const number = (key: ColumnKey, label: string, blank: number | null): number | null => {
      const raw = cell(key);
      if (raw === "") return blank;
      const n = parseWholeNumber(raw);
      if (n === null) errors.push(`${label} "${raw}" tidak terbaca, ${NUMBER_HINT}.`);
      return n;
    };
    const price = number("harga", "Harga", 0);
    const compareAt = number("harga_coret", "Harga coret", null);
    const weightGrams = number("berat_gram", "Berat", null);
    const stock = number("stok", "Stok", 0);
    const item: ImportItem = {
      name: cell("nama"),
      description: cell("deskripsi"),
      price: price ?? 0,
      compareAt,
      sku: cell("sku"),
      weightGrams,
      stock: stock ?? 0,
      category: cell("kategori"),
    };
    // A cell that did not parse already has its own sentence; do not stack a second one on the same field.
    if (!errors.length) errors.push(...importItemProblems(item));
    else errors.push(...importItemProblems(item).filter((e) => e.startsWith("Nama") || e.startsWith("Deskripsi") || e.startsWith("SKU") || e.startsWith("Kategori")));
    // +2: line 1 is the header, and people count rows from 1 as the spreadsheet shows them.
    return { line: i + 2, name: item.name, item: errors.length ? null : item, errors };
  });
  return { fatal: null, rows };
}

/** Same rule as the product editor's handle: lowercase, ASCII letters and digits, single dashes. */
export function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

/** A handle not in `taken`; adds it. `batik`, then `batik-2`, `batik-3`. Unique per store by constraint. */
export function uniqueHandle(base: string, taken: Set<string>): string {
  let handle = base;
  for (let n = 2; taken.has(handle); n++) handle = `${base}-${n}`;
  taken.add(handle);
  return handle;
}

/** The downloadable template: the header plus one example row the merchant overwrites. */
export const IMPORT_TEMPLATE_ROWS: Record<ColumnKey, string | number>[] = [
  { nama: "Contoh Kemeja Batik Lengan Panjang", deskripsi: "Bahan katun, motif parang.", harga: 185000, harga_coret: 225000, sku: "KMJ-001", berat_gram: 300, stok: 12, kategori: "Kemeja" },
];
