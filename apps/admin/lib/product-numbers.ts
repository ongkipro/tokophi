// The server-side half of the product editor's number rule. The columns behind these fields are
// integers (money = bigint IDR, stock/weight/dimensions = integer) and nothing validated them here:
// the editor sent `Number("150.000")` = 150 and a Rp150.000 product was saved at Rp150, while a
// float or NaN reached Postgres and came back as a bare "Gagal menyimpan produk". The editor now
// parses with one function; this is the boundary that does not depend on the editor being right.

type Numbers = {
  price: number;
  stock: number;
  compareAt?: number | null;
  cost?: number | null;
  weightGrams?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  variants?: { price: number; stock: number }[];
};

const whole = (n: unknown): boolean => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const wholeOrBlank = (n: unknown): boolean => n == null || whole(n);

/** The first field that is not a non-negative whole number, or `null` when every one is. */
export function productNumberProblem(input: Numbers): string | null {
  if (!whole(input.price)) return "Harga";
  if (!whole(input.stock)) return "Kuantitas";
  if (!wholeOrBlank(input.compareAt)) return "Harga coret";
  if (!wholeOrBlank(input.cost)) return "Biaya per item";
  if (!wholeOrBlank(input.weightGrams)) return "Berat";
  if (!wholeOrBlank(input.lengthCm) || !wholeOrBlank(input.widthCm) || !wholeOrBlank(input.heightCm)) return "Dimensi";
  for (const v of input.variants ?? []) {
    if (!whole(v.price)) return "Harga varian";
    if (!whole(v.stock)) return "Stok varian";
  }
  return null;
}
