import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "../../../test/source-code";
import { IMPORT_MAX_ROWS, importItemProblems, parseCsv, parseImport, parseWholeNumber, slugify, uniqueHandle, type ImportItem } from "./product-import";

const HEAD = "nama,deskripsi,harga,harga_coret,sku,berat_gram,stok,kategori";
const ok: ImportItem = { name: "Kemeja Batik", description: "", price: 185000, compareAt: null, sku: "", weightGrams: null, stock: 0, category: "" };

describe("parseCsv", () => {
  it("reads quotes, doubled quotes, embedded delimiters and line breaks, CRLF and a BOM", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","he said ""hi"""\r\n"two\nlines",z\r\n')).toEqual([["a", "b"], ["x, y", 'he said "hi"'], ["two\nlines", "z"]]);
  });
  it("detects the semicolon Excel writes under Indonesian regional settings", () => {
    expect(parseCsv("nama;harga\nKemeja, lengan panjang;150.000\n")).toEqual([["nama", "harga"], ["Kemeja, lengan panjang", "150.000"]]);
  });
  it("drops the blank lines a spreadsheet pads with", () => {
    expect(parseCsv("a,b\n,\n\n1,2\n")).toEqual([["a", "b"], ["1", "2"]]);
  });
});

describe("parseWholeNumber", () => {
  it("accepts the ways a merchant writes rupiah", () => {
    expect(parseWholeNumber("150000")).toBe(150000);
    expect(parseWholeNumber("150.000")).toBe(150000);
    expect(parseWholeNumber(" Rp 1.250.000 ")).toBe(1250000);
    expect(parseWholeNumber("0")).toBe(0);
  });
  it("refuses what would have to be guessed", () => {
    for (const bad of ["0.500", "0.150", "00.000", "150,000", "150000.50", "150.00", "1.5", "-5", "seratus", "", "1 000", "12.3456"]) expect(parseWholeNumber(bad), bad).toBeNull();
  });
});

describe("parseImport", () => {
  it("turns a valid file into items, with blank optional cells as null or 0", () => {
    const r = parseImport(`${HEAD}\nKemeja Batik,Katun,185.000,225000,KMJ-1,300,12,Kemeja\nRok Plisket,,99000,,,,,\n`);
    expect(r.fatal).toBeNull();
    expect(r.rows.map((x) => x.errors)).toEqual([[], []]);
    expect(r.rows[0].item).toEqual({ name: "Kemeja Batik", description: "Katun", price: 185000, compareAt: 225000, sku: "KMJ-1", weightGrams: 300, stock: 12, category: "Kemeja" });
    expect(r.rows[1].item).toEqual({ name: "Rok Plisket", description: "", price: 99000, compareAt: null, sku: "", weightGrams: null, stock: 0, category: "" });
    expect(r.rows.map((x) => x.line)).toEqual([2, 3]);
  });
  it("accepts columns in any order, any header case, and without the optional ones", () => {
    const r = parseImport("Harga;NAMA\n50000;Topi\n");
    expect(r.rows[0].item?.name).toBe("Topi");
    expect(r.rows[0].item?.price).toBe(50000);
  });
  it("reports each bad row with its own sentence and gives it no item", () => {
    const r = parseImport(`${HEAD}\n,,185000,,,,,\nKemeja,,\"150,000\",,,,,\nRok,,100000,90000,,,,\nTopi,,,,,,,\nTas,,50000,,,abc,-1,\n`);
    expect(r.rows.every((x) => x.item === null)).toBe(true);
    expect(r.rows[0].errors[0]).toMatch(/Nama produk wajib/);
    expect(r.rows[1].errors[0]).toMatch(/Harga "150,000" tidak terbaca/);
    expect(r.rows[2].errors[0]).toMatch(/Harga coret harus lebih tinggi/);
    expect(r.rows[3].errors[0]).toMatch(/Harga wajib diisi/);
    expect(r.rows[4].errors).toHaveLength(2);
  });
  it("refuses a whole file that cannot be read as a product list", () => {
    expect(parseImport("").fatal).toMatch(/kosong/);
    expect(parseImport(`${HEAD}\n"Kemeja,,1000,,,,,\nRok,,2000,,,,,\n`).fatal).toMatch(/tanda kutip/);
    expect(parseImport("\n\nnama;harga\nTopi;5000\n").rows[0].item?.price).toBe(5000);
    expect(parseImport("nama,stok\nTopi,1\n").fatal).toMatch(/harga/);
    expect(parseImport(`${HEAD}\n`).fatal).toMatch(/belum ada produk/);
    const many = `${HEAD}\n` + Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => `Produk ${i},,1000,,,,,`).join("\n");
    expect(parseImport(many).fatal).toMatch(/Maksimal 200/);
    expect(parseImport(`${HEAD}\n` + Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => `Produk ${i},,1000,,,,,`).join("\n")).fatal).toBeNull();
  });
});

describe("importItemProblems (the server re-check)", () => {
  it("passes a valid item", () => expect(importItemProblems(ok)).toEqual([]));
  it("refuses values a forged request could carry", () => {
    expect(importItemProblems({ ...ok, name: "x".repeat(71) })[0]).toMatch(/maksimal 70/);
    expect(importItemProblems({ ...ok, name: "!!!" })[0]).toMatch(/huruf atau angka/);
    expect(importItemProblems({ ...ok, price: 1.5 })[0]).toMatch(/Harga tidak valid/);
    expect(importItemProblems({ ...ok, price: -1 })[0]).toMatch(/Harga tidak valid/);
    expect(importItemProblems({ ...ok, stock: Number.NaN })[0]).toMatch(/Stok tidak valid/);
    expect(importItemProblems({ ...ok, weightGrams: 5_000_000 })[0]).toMatch(/Berat tidak valid/);
    expect(importItemProblems({ ...ok, price: "100" as unknown as number })[0]).toMatch(/Harga tidak valid/);
    expect(importItemProblems({ ...ok, sku: 5 as unknown as string })[0]).toMatch(/SKU/);
    expect(importItemProblems({ ...ok, name: "Kemeja\u0000" })[0]).toMatch(/karakter kontrol/);
    expect(importItemProblems({ ...ok, description: "baris satu\nbaris dua\tok" })).toEqual([]);
  });
});

describe("handles", () => {
  it("slugify matches the editor rule and trims dashes", () => {
    expect(slugify("  Kemeja Batik — Lengan Panjang! ")).toBe("kemeja-batik-lengan-panjang");
  });
  it("uniqueHandle suffixes against existing and earlier rows of the same file", () => {
    const taken = new Set(["kemeja", "kemeja-2"]);
    expect([uniqueHandle("kemeja", taken), uniqueHandle("kemeja", taken), uniqueHandle("rok", taken)]).toEqual(["kemeja-3", "kemeja-4", "rok"]);
  });
});

// Source guard on the action (strings matter here, so textWithoutComments, not codeOnly).
describe("importProducts action", () => {
  const src = textWithoutComments(readFileSync(join(__dirname, "actions/products.ts"), "utf8"));
  const body = src.slice(src.indexOf("export async function importProducts"), src.indexOf("export async function updateProduct"));
  it("gates first, re-validates every item, and can only create drafts", () => {
    // textWithoutComments puts a space between every token, so each pattern allows whitespace anywhere.
    expect(body.length).toBeGreaterThan(200);
    const gate = body.search(/await\s+requireCapability\s*\(\s*"products:write"\s*\)/);
    expect(gate).toBeGreaterThan(-1);
    // Nothing reads the input or opens a transaction before the gate.
    expect(body.slice(0, gate)).not.toMatch(/\bif\s*\(|withTenant|items\s*\[|items\s*\.\s*length/);
    expect(body).toMatch(/importItemProblems\s*\(\s*item\s*\)/);
    expect(body).toMatch(/items\s*\.\s*length\s*>\s*IMPORT_MAX_ROWS/);
    expect(body).toMatch(/status\s*:\s*"draft"/);
    expect(body).not.toMatch(/status\s*:\s*(item|"active")/);
    expect(body).toMatch(/withTenant\s*\(\s*sid/);
  });
});

describe("a product with no photo", () => {
  it("is given no invented image URL by the product read", () => {
    const src = textWithoutComments(readFileSync(join(__dirname, "data/products.ts"), "utf8"));
    expect(src).not.toMatch(/\/products\/\s*\$\s*\{/);
  });
});
