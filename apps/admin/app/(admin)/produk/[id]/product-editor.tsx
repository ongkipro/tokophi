"use client";
import { refusalOr } from "@/lib/gate-error";
import { loadedStock } from "@/lib/loaded-stock";
import { PRODUCT_SHORT_DESC_MAX, PRODUCT_TITLE_MAX, productTextProblem } from "@/lib/product-text";
import { useActionTransition } from "@/components/admin/use-action-transition";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createProduct, updateProduct, duplicateProduct, type ProductInput } from "@/lib/actions/products";
import { uploadProductImage, deleteProductImage } from "@/lib/actions/media";
import { createPurchaseOrder } from "@/lib/actions/purchases";
import {
  ChevronLeft,
  ImagePlus,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  Pencil,
  X,
  MoreHorizontal,
  Tags,
  Boxes,
  ShoppingCart,
  Copy,
  BanknoteIcon,
  BoxesIcon,
  SearchIcon,
  SwatchBookIcon,
  TruckIcon,
} from "lucide-react";
import { type Product } from "@/lib/types/domain";
import { toast } from "sonner";
import { IDR, NO_FIGURE, num, share } from "@tokophi/lib/format";
import { useCan } from "@/components/admin/permissions";
import { useStoreHost, useStoreName } from "@/components/admin/store-context";
import { AutoTag, GoogleCategoryField } from "./taxonomy-field";
import { useCatalogAutoFill } from "./use-catalog-autofill";
import { ArchiveProductButton } from "./archive-product";
import { ProductEditorDialogs } from "./product-editor-dialogs";

import { Card, CardHeader, CardTitle, CardAction, CardContent } from "@tokophi/ui/card";
import { Button } from "@tokophi/ui/button";
import { Badge } from "@tokophi/ui/badge";
import { Input } from "@tokophi/ui/input";
import { Label } from "@tokophi/ui/label";
import { Textarea } from "@tokophi/ui/textarea";
import { Switch } from "@tokophi/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tokophi/ui/table";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@tokophi/ui/dropdown-menu";

// Google/Meta feed attribute options (ADR 0011 Phase 2). Values are the Google enum; labels are ID.
const GENDER_OPTS: { value: string; label: string }[] = [
  { value: "female", label: "Wanita" },
  { value: "male", label: "Pria" },
  { value: "unisex", label: "Unisex" },
];
const AGE_OPTS: { value: string; label: string }[] = [
  { value: "adult", label: "Dewasa" },
  { value: "kids", label: "Anak" },
  { value: "toddler", label: "Balita" },
  { value: "infant", label: "Bayi" },
  { value: "newborn", label: "Baru lahir" },
];
const labelOf = (opts: { value: string; label: string }[], v: string) => opts.find((o) => o.value === v)?.label ?? "";

const LOW_STOCK = 20;

// Char-counter colour: muted normally, amber near the cap, red at the cap — so the hard
// maxLength stop is signalled instead of the input silently refusing more keystrokes.
const counterClass = (len: number, max: number) =>
  len >= max
    ? "text-destructive"
    : len >= max * 0.9
      ? "text-warning"
      : "text-muted-foreground";

// Parse a numeric string to a number (strip non-digits).
const toNum = (s: string) => Number(String(s).replace(/[^\d]/g, "")) || 0;
// Every money / quantity / weight / dimension field here is a WHOLE number (IDR has no cents, the
// columns are integers). The inputs keep digits only, so "150.000" becomes 150000 on screen as it is
// typed — and the payload is built with the SAME parser the margin preview uses. It used to be
// `Number(price)`: "150.000" previewed a Rp150.000 margin and saved Rp150; "150,000" saved Rp0.
const digitsOnly = (s: string) => s.replace(/[^\d]/g, "");

// Slugify a title into a URL handle.
const slugify = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");

// ---- variants ----
type OptionDef = { name: string; values: string[] }; // chip values (e.g. ["Merah","Biru"])
const MAX_OPTIONS = 2; // locked to 2 variant types (e.g. Warna + Ukuran) — Shopify-style, curated
// Cartesian product of each option's parsed values → every variant combo.
function cartesian(valueLists: string[][]): string[][] {
  return valueLists.reduce<string[][]>((acc, vals) => acc.flatMap((combo) => vals.map((v) => [...combo, v])), [[]]);
}
const comboKeyOf = (combo: string[]) => combo.join(" / ");
// A property row in the right rail: label left, control right.
const RAIL_ROW = "grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3";


export function ProductEditor({ product, categoryOptions = [] }: { product?: Product; categoryOptions?: string[] }) {
  const isEdit = Boolean(product);

  // RBAC (UI): mirror the server guard so we don't offer actions the role can't do.
  const canWrite = useCan("products:write");
  const canDelete = useCan("products:delete");
  const canMedia = useCan("media:write");
  const canPurchase = useCan("purchases:write");
  const storeName = useStoreName();

  // Cost seeds the Purchase Order dialog fallback — real saved cost, no longer fabricated.
  const seedCost = product?.cost ?? 0;

  // ---- form state (edit: hydrate from the saved product; new: empty) ----
  const [name, setName] = React.useState(product?.name ?? "");
  const [description, setDescription] = React.useState(product?.description ?? "");
  const [shortDescription, setShortDescription] = React.useState(product?.shortDescription ?? "");
  // 70 / 180 (lib/product-text.ts). A listing saved before the limit keeps its longer text: the INPUT
  // stop grows to fit it (never truncating what is there), but the COUNTER always shows the real
  // limit and turns red above it — the server accepts an over-limit value only unchanged.
  const titleMax = Math.max(PRODUCT_TITLE_MAX, product?.name.length ?? 0);
  const shortMax = Math.max(PRODUCT_SHORT_DESC_MAX, product?.shortDescription?.length ?? 0);

  const [price, setPrice] = React.useState(String(product?.price ?? ""));
  const [compareAt, setCompareAt] = React.useState(product?.compareAt ? String(product.compareAt) : "");
  const [cost, setCost] = React.useState(product?.cost ? String(product.cost) : "");

  // REMOVED: a "Lacak kuantitas" Switch. It gated nothing but the visibility of the Kuantitas input
  // — `buildInput()` sent `stock` either way, there is no track-quantity column on `products` or
  // `product_variants`, and inventory is levelled per variant unconditionally. So switching it OFF
  // hid the number while the number kept being saved: a control that says "we are not tracking this"
  // over a row we are still tracking. Kuantitas is now always visible.
  const [sku, setSku] = React.useState(product?.sku ?? "");
  // Now READ BACK and SAVED (Task 5.2). It used to start empty on every open and never reach
  // `buildInput()`, while `product_variants.barcode` has always existed and the storefront's product
  // feed publishes it as `<g:gtin>`. Storage and a reader both existed; only the wiring was missing.
  const [barcode, setBarcode] = React.useState(product?.barcode ?? "");
  const [qty, setQty] = React.useState(String(product?.stock ?? ""));

  const [hasVariants, setHasVariants] = React.useState<boolean>(!!(product?.variants?.length && product?.options?.length));
  const [options, setOptions] = React.useState<OptionDef[]>(
    product?.options?.length
      ? product.options.map((o) => ({ name: o.name, values: [...o.values] }))
      : [{ name: "Ukuran", values: ["S", "M", "L"] }],
  );
  const [valueDrafts, setValueDrafts] = React.useState<string[]>([]); // per-option "type new value" input
  const [bulkPrice, setBulkPrice] = React.useState("");
  const [bulkStock, setBulkStock] = React.useState("");
  // Variant groups (first option value) the seller has opened, and the SEO fields: both start
  // closed so a product with a dozen variants is a short screen.
  const [openGroups, setOpenGroups] = React.useState<string[]>([]);
  const [seoOpen, setSeoOpen] = React.useState(false);
  const loaded = React.useMemo(() => loadedStock(product), [product]); // O-04, lib/loaded-stock.ts
  // per-combo overrides keyed by "val1 / val2" → { price, stock, sku }
  const [variantMap, setVariantMap] = React.useState<Record<string, { price: string; stock: string; sku: string }>>(() => {
    const m: Record<string, { price: string; stock: string; sku: string }> = {};
    product?.variants?.forEach((v) => {
      const key = [v.option1, v.option2, v.option3].filter(Boolean).join(" / ");
      if (key) m[key] = { price: String(v.price ?? ""), stock: String(v.stock ?? ""), sku: v.sku ?? "" };
    });
    return m;
  });
  // REMOVED: a "Produk fisik" Switch. It had no column to land in, and it was the only control here
  // that DESTROYED data on its way past: `buildInput()` read `physical && weight ? … : null`, so
  // switching it off and pressing Simpan NULLed `weight_grams` and the three dimension columns —
  // the exact figures the KiriminAja quote and booking are built from (N30). Reopening the product
  // then showed the switch back ON with the fabricated "500" default in the weight box, so the next
  // Simpan wrote 500 g over the merchant's real value. Nothing anywhere sells a non-physical
  // product: checkout always quotes ongkir and `weightForCart` falls back to 500 g, so a product
  // marked "not physical" still shipped. There is no digital-goods concept to persist it into, and
  // inventing a column for a toggle nothing reads is what Task 5.2 forbids.
  const [weight, setWeight] = React.useState(product?.weightGrams ? String(product.weightGrams) : "500");
  const [lengthCm, setLengthCm] = React.useState(product?.lengthCm ? String(product.lengthCm) : "");
  const [widthCm, setWidthCm] = React.useState(product?.widthCm ? String(product.widthCm) : "");
  const [heightCm, setHeightCm] = React.useState(product?.heightCm ? String(product.heightCm) : "");

  const [status, setStatus] = React.useState<Product["status"]>(
    product?.status ?? "draft"
  );

  // The merchant's own free-text label, suggested from THIS store's vocabulary (`categoryOptions`).
  // ⚠️ It used to default to "Fashion" and offer only a hardcoded 7-item fashion list, so every product
  // of every non-fashion shop (a fertiliser store included) was saved as "Fashion" — which then became
  // the storefront breadcrumb, the PDP "Kategori" row, a 404 `/kategori/fashion` link and the feed's
  // `product_type`. Blank is honest: the storefront falls back to the product's real collection.
  const [category, setCategory] = React.useState(product?.category ?? "");
  // Standard Google taxonomy (ADR 0011) — separate from the merchant's own `category` above.
  const [gcatId, setGcatId] = React.useState<number | null>(product?.googleCategoryId ?? null);
  const [gcatPath, setGcatPath] = React.useState(product?.googleCategoryPath ?? "");
  // Feed attributes (ADR 0011 Phase 2) — overrides; the feed derives sensible defaults when blank.
  const [gender, setGender] = React.useState(product?.gender ?? "");
  const [ageGroup, setAgeGroup] = React.useState(product?.ageGroup ?? "");
  const [material, setMaterial] = React.useState(product?.material ?? "");
  const [productType, setProductType] = React.useState(product?.productType ?? "");
  const [vendor, setVendor] = React.useState(product?.vendor || storeName);

  // Google category / gender / age fill themselves from the text until touched (use-catalog-autofill.ts).
  const { auto, runAutoFill, lock, showApparel } = useCatalogAutoFill({ existing: !!product, gcatId, gcatPath, gender, ageGroup, setGcatId, setGcatPath, setGender, setAgeGroup });

  const [seoTitle, setSeoTitle] = React.useState(product?.seoTitle ?? "");
  const [metaDesc, setMetaDesc] = React.useState(product?.seoDesc ?? "");
  const [handle, setHandle] = React.useState(
    product ? (product.handle ?? slugify(product.name)) : ""
  );
  // existing products keep their handle (don't auto-slug from name); new products auto-slug.
  const [handleEdited, setHandleEdited] = React.useState(!!product);

  // Quick-action dialogs (Tindakan lainnya)
  const [catOpen, setCatOpen] = React.useState(false);
  const [stockOpen, setStockOpen] = React.useState(false);
  const [stockMode, setStockMode] = React.useState<"set" | "add" | "sub">("add");
  const [stockAmount, setStockAmount] = React.useState("");
  const [stockComboKey, setStockComboKey] = React.useState("");
  // "Ubah kategori": the value the dialog was opened with, and whether the merchant kept the pick.
  const catOpenedWith = React.useRef("");
  const catKept = React.useRef(false);
  const [poOpen, setPoOpen] = React.useState(false);
  const [poSupplier, setPoSupplier] = React.useState("");
  const [poVariantId, setPoVariantId] = React.useState(
    product?.variants?.[0]?.id ?? "",
  );
  const [poQty, setPoQty] = React.useState("");
  const [poCost, setPoCost] = React.useState("");
  const [poEta, setPoEta] = React.useState("");
  const [poError, setPoError] = React.useState("");
  const [poPending, startPoTransition] = useActionTransition();
  const poRequestKey = React.useRef("");

  const poTotal = (Number(poQty) || 0) * (Number(poCost) || seedCost || 0);
  const poVariant = product?.variants?.find(
    (variant) => variant.id === poVariantId,
  );

  // ---- persist to Postgres via server actions ----
  const router = useRouter();
  const [pending, startTransition] = useActionTransition();
  const openPurchaseOrder = () => {
    const firstVariantId = product?.variants?.[0]?.id;
    if (!firstVariantId) {
      toast.error("Produk ini belum memiliki varian tersimpan");
      return;
    }
    setPoVariantId((current) => current || firstVariantId);
    setPoError("");
    setPoOpen(true);
  };
  const changePoOpen = (open: boolean) => {
    if (poPending) return;
    setPoOpen(open);
    if (!open) setPoError("");
  };
  const submitPurchaseOrder = () => {
    const quantity = Number(poQty);
    const unitCost = Number(poCost || seedCost);
    if (
      !poSupplier.trim() ||
      !poVariantId ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0 ||
      !Number.isSafeInteger(unitCost) ||
      unitCost <= 0
    ) {
      setPoError("Pemasok, varian, jumlah, dan biaya per unit wajib valid.");
      return;
    }
    if (!poRequestKey.current) poRequestKey.current = crypto.randomUUID();

    setPoError("");
    startPoTransition(async () => {
      try {
        const result = await createPurchaseOrder({
          requestKey: poRequestKey.current,
          supplier: poSupplier,
          etaDate: poEta || undefined,
          lines: [{ variantId: poVariantId, qty: quantity, cost: unitCost }],
        });
        if (!result.ok) {
          setPoError(result.error);
          toast.error(result.error);
          return;
        }

        toast.success(`Pesanan pembelian ${result.code} dibuat`);
        setPoOpen(false);
        setPoSupplier("");
        setPoVariantId(product?.variants?.[0]?.id ?? "");
        setPoQty("");
        setPoCost("");
        setPoEta("");
        setPoError("");
        poRequestKey.current = "";
        router.refresh();
      } catch {
        const message = "Pesanan gagal disimpan. Periksa data lalu coba lagi.";
        setPoError(message);
        toast.error(message);
      }
    });
  };
  const buildInput = (): ProductInput => {
    // ONE definition, shared with the Inventaris card's disabled state (`useVariantRows`, derived
    // below). Two copies of this condition would let the UI disable a field the payload still reads
    // from, or leave one live over a value nothing writes — which is the defect this task is about.
    const useVar = useVariantRows;
    return {
      name: name.trim(),
      description,
      shortDescription: shortDescription.trim() || undefined,
      status: status === "draft" ? "draft" : "active",
      category,
      productType,
      vendor,
      seoTitle: seoTitle.trim() || undefined,
      seoDesc: metaDesc.trim() || undefined,
      googleCategoryId: gcatId,
      googleCategoryPath: gcatPath || undefined,
      googleCategoryAuto: auto.gcat || undefined,
      gender: gender || undefined,
      ageGroup: ageGroup || undefined,
      material: material || undefined,
      handle: handle || slugify(name),
      price: toNum(price),
      compareAt: compareAt ? toNum(compareAt) : null,
      cost: cost ? toNum(cost) : null,
      sku: sku || undefined,
      barcode: barcode || undefined,
      weightGrams: weight ? toNum(weight) : null,
      lengthCm: lengthCm ? toNum(lengthCm) : null,
      widthCm: widthCm ? toNum(widthCm) : null,
      heightCm: heightCm ? toNum(heightCm) : null,
      stock: toNum(qty),
      loadedStock: loaded.base,
      options: useVar ? parsedOptions.map((o) => ({ name: o.name, values: o.values })) : undefined,
      variants: useVar
        ? combos.map((c) => {
            const ov = variantMap[comboKeyOf(c)];
            return {
              option1: c[0] ?? null, option2: c[1] ?? null, option3: c[2] ?? null,
              price: toNum(String(ov?.price ?? price)),
              stock: toNum(String(ov?.stock ?? 0)),
              loadedStock: loaded.byKey.get(comboKeyOf(c)) ?? null,
              sku: ov?.sku || null,
            };
          })
        : undefined,
    };
  };
  const handleSave = () => {
    if (!canWrite) {
      toast.error("Akses ditolak — peran Anda tidak bisa menyimpan produk");
      return;
    }
    if (!name.trim()) {
      toast.error("Nama produk wajib diisi");
      return;
    }
    const textProblem = productTextProblem({ name, shortDescription }, { title: product?.name, shortDescription: product?.shortDescription });
    if (textProblem) {
      toast.error(textProblem);
      return;
    }
    // Serialise ONCE, up front: it is both the payload and — on success — the new dirty baseline, so
    // the guard drops for exactly what was accepted and stays up over whatever the merchant typed
    // while the save was in flight. Set BEFORE the push: the `beforeunload` listener is torn down on
    // the same render, and the push is what would otherwise race it.
    const input = buildInput();
    const snapshot = JSON.stringify(input);
    startTransition(async () => {
      try {
        if (isEdit && product) {
          await updateProduct(product.id, input);
          setSavedSnapshot(snapshot);
          toast.success("Perubahan produk disimpan");
          router.push("/produk");
        } else {
          // Land on the NEW product's own page, not the list. The Media card can only upload once a
          // product row exists (see the note there), so it tells the merchant to save first — and a
          // bounce to /produk would make them hunt for the product they just created to act on that
          // instruction. `createProduct` already returned this id; it was being thrown away.
          // `createProduct` returns the catalog NUMBER as well as the uuid (ADR 0013) — the product
          // URL is the number, so pushing the uuid would bounce through the compatibility redirect and
          // flicker the URL on the happiest path in this module.
          const created = await createProduct(input);
          setSavedSnapshot(snapshot);
          toast.success("Produk baru disimpan — foto bisa ditambahkan sekarang");
          router.push(`/produk/${created.number}`);
        }
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menyimpan produk"));
      }
    });
  };
  const handleDuplicate = () => {
    if (!product) return;
    startTransition(async () => {
      const r = await duplicateProduct(product.id);
      if (r.ok && r.number) {
        toast.success("Produk diduplikat sebagai draft.");
        router.push(`/produk/${r.number}`);
      } else {
        toast.error(r.error ?? "Gagal menduplikat produk");
      }
    });
  };

  // ---- media upload/delete (local storage → product_media) ----
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [uploading, startUpload] = useActionTransition();
  const [dragOver, setDragOver] = React.useState(false);
  const MAX_UPLOAD = 2 * 1024 * 1024; // 2MB — converted to WebP on the server
  // ONE upload path for both the click-to-pick input and the drag-and-drop zone. They used to be
  // click-only; a merchant dragging a photo onto the grid dropped it on the page and navigated the
  // browser away from the unsaved editor. Both entry points must stay on this function — the checks
  // below (image?, 2MB?) mirror the server's `checkFile` and drifting copies is how a client says
  // "ok" to a file the boundary then rejects.
  // `uploadProductImage` takes ONE file per call, so several files upload SEQUENTIALLY — awaited one
  // after another, with a single router.refresh() at the end. Not concurrently: N parallel actions
  // race the same refresh, and `position` is computed server-side as max(position)+1, so concurrent
  // inserts would read the same max and collide on the photo order the merchant just chose.
  // And not "take the first and ignore the rest" — a seller dragging five product photos means five.
  const uploadFiles = (files: File[]) => {
    if (!product || files.length === 0) return;
    // Mirror the server's `checkFile` so we reject locally rather than round-trip. Rejected files are
    // NAMED: a silent skip in a multi-file drop is how a merchant ends up with four photos and no idea
    // which one is missing.
    const ok: File[] = [];
    for (const f of files) {
      if (!f.type.startsWith("image/")) toast.error(`${f.name}: harus berupa gambar.`);
      else if (f.size > MAX_UPLOAD) toast.error(`${f.name}: melebihi 2MB (${(f.size / 1048576).toFixed(1)}MB).`);
      else ok.push(f);
    }
    if (!ok.length) return;
    startUpload(async () => {
      let done = 0;
      for (const f of ok) {
        const fd = new FormData();
        fd.append("file", f);
        try {
          await uploadProductImage(product.id, fd);
          done++;
        } catch {
          toast.error(`${f.name}: gagal diunggah.`);
        }
      }
      // Report what actually landed, not what was attempted.
      if (done) toast.success(done === 1 ? "Gambar diunggah (dikonversi ke WebP)." : `${done} gambar diunggah (dikonversi ke WebP).`);
      router.refresh();
    });
  };
  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // allow re-picking the same file
    uploadFiles(files);
  };
  const onDropFiles = (files: FileList) => uploadFiles(Array.from(files));
  const removeImage = (mediaId: string) => {
    if (!product) return;
    startUpload(async () => {
      try {
        await deleteProductImage(mediaId, product.id);
        toast.success("Gambar dihapus");
        router.refresh();
      } catch (error) {
        toast.error(refusalOr(error, "Gagal menghapus gambar"));
      }
    });
  };

  // Keep the handle synced to the title until the user edits it manually — during render, not in an
  // effect. Mount is deliberately excluded and that is behaviour-identical: for an existing product
  // `handleEdited` starts true (init `!!product`), and for a new one `slugify("")` equals the initial
  // handle anyway, so the old effect's mount run was always a no-op.
  const [prevName, setPrevName] = React.useState(name);
  if (!Object.is(prevName, name)) {
    setPrevName(name);
    if (!handleEdited) setHandle(slugify(name));
  }

  // ---- derived ----
  const priceN = toNum(price);
  const costN = toNum(cost);
  const qtyN = toNum(qty);
  const profit = priceN - costN;
  const margin = priceN > 0 ? (profit / priceN) * 100 : 0;

  const parsedOptions = options
    .map((o) => ({ name: o.name.trim(), values: o.values.filter(Boolean) }))
    .filter((o) => o.name && o.values.length);
  const combos = hasVariants && parsedOptions.length ? cartesian(parsedOptions.map((o) => o.values)) : [];
  // TRUE exactly when `buildInput()` submits the variant matrix instead of one implicit-default row
  // — i.e. exactly when the product-level SKU / Barcode / Kuantitas have no row to be written to.
  // Switching the Varian toggle on with no option VALUES yet still writes the default row, so this
  // is the condition to disable on, not `hasVariants`.
  const useVariantRows = hasVariants && parsedOptions.length > 0 && combos.length > 0;
  const variantAt = (key: string) => variantMap[key] ?? { price, stock: "0", sku: "" };
  const comboKeys = combos.map(comboKeyOf);
  const variantStockTotal = comboKeys.reduce((n, k) => n + (Number(variantAt(k).stock) || 0), 0);
  // With two options the matrix is shown grouped by the first one (per colour, say), each group
  // closed until opened. One option stays a flat list: there is nothing to group by.
  const variantGroups = parsedOptions.length >= 2
    ? parsedOptions[0].values.map((g) => ({ name: g, rows: combos.filter((c) => c[0] === g) }))
    : [];
  const variantRow = (c: string[], label: string, nested: boolean) => {
    const key = comboKeyOf(c);
    const row = variantAt(key);
    return (
      <TableRow key={key}>
        <TableCell className={`truncate font-medium ${nested ? "pl-9" : ""}`} title={key}>{label}</TableCell>
        <TableCell>
          <Input aria-label={`SKU ${key}`} value={row.sku} onChange={(e) => setVariantField(key, "sku", e.target.value)} placeholder="SKU" className="h-8" />
        </TableCell>
        <TableCell>
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
            <Input aria-label={`Harga ${key}`} inputMode="numeric" value={row.price} onChange={(e) => setVariantField(key, "price", e.target.value.replace(/[^\d]/g, ""))} className="h-8 pl-8 tabular-nums" />
          </div>
        </TableCell>
        <TableCell>
          <Input aria-label={`Stok ${key}`} inputMode="numeric" value={row.stock} onChange={(e) => setVariantField(key, "stock", e.target.value.replace(/[^\d]/g, ""))} className="h-8 tabular-nums" />
        </TableCell>
      </TableRow>
    );
  };
  const allGroupsOpen = variantGroups.length > 0 && variantGroups.every((g) => openGroups.includes(g.name));
  const toggleGroup = (g: string) =>
    setOpenGroups((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]));
  const activeStockKey = useVariantRows
    ? (comboKeys.includes(stockComboKey) ? stockComboKey : comboKeys[0])
    : "";
  const curStock = useVariantRows
    ? Number(variantAt(activeStockKey).stock) || 0
    : Number(qty) || 0;
  const stockAmt = Number(stockAmount) || 0;
  const newStock =
    stockMode === "set" ? stockAmt : stockMode === "add" ? curStock + stockAmt : Math.max(0, curStock - stockAmt);
  const variantPriceDisplay = (() => {
    if (!useVariantRows) return "";
    const vals = comboKeys.map((k) => toNum(variantAt(k).price));
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    return min === max ? num(min) : `${num(min)} – ${num(max)}`;
  })();

  // ---- unsaved-changes guard (Task 5.6 / F-C9) ----
  // `dirty` is DERIVED from what the save would persist — `buildInput()` serialised — against a
  // snapshot of the same thing, taken at mount and re-taken only when a save is ACCEPTED. Not a
  // "set on any onChange" flag: that reads dirty after typing a trailing space the payload trims,
  // stays dirty after the merchant undoes an edit by hand, and needs clearing at every save site.
  // A failed save leaves the snapshot alone, so the guard stays up for free. Same shape as the
  // theme builder (`tema/[id]/builder-client.tsx`): native `beforeunload` for the tab, a
  // `window.confirm` on this screen's own links back to /produk. Sidebar navigation is not
  // intercepted — there is no app-wide route guard in this repo, and building one is not this task.
  const currentSnapshot = JSON.stringify(buildInput());
  const [savedSnapshot, setSavedSnapshot] = React.useState(currentSnapshot);
  const dirty = currentSnapshot !== savedSnapshot;
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const confirmLeave = (e: React.MouseEvent) => {
    if (dirty && !window.confirm("Ada perubahan yang belum disimpan. Tinggalkan halaman ini?")) e.preventDefault();
  };
  const setVariantField = (key: string, field: "price" | "stock" | "sku", val: string) =>
    setVariantMap((prev) => ({ ...prev, [key]: { ...(prev[key] ?? { price, stock: "0", sku: "" }), [field]: val } }));
  const applyStock = () => {
    if (useVariantRows && activeStockKey) {
      setVariantField(activeStockKey, "stock", String(newStock));
    } else {
      setQty(String(newStock));
    }
    setStockOpen(false);
    setStockAmount("");
  };

  const setOptionName = (idx: number, name: string) => setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, name } : o)));
  const addOption = () => setOptions((prev) => (prev.length < MAX_OPTIONS ? [...prev, { name: "", values: [] }] : prev));
  const removeOption = (idx: number) => setOptions((prev) => prev.filter((_, i) => i !== idx));
  // chip values: type + Enter/comma adds one (or several if pasted comma-list); dedupes.
  const addValue = (idx: number, raw: string) => {
    const vals = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (!vals.length) return;
    setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, values: [...o.values, ...vals.filter((v) => !o.values.includes(v))] } : o)));
  };
  const removeValue = (idx: number, val: string) =>
    setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, values: o.values.filter((v) => v !== val) } : o)));
  const setValueDraft = (idx: number, val: string) => setValueDrafts((prev) => { const n = [...prev]; n[idx] = val; return n; });

  // bulk-apply price/stock to every generated variant (TikTok Shop / Shopee-style "atur sekaligus")
  const applyBulk = () => {
    if (!combos.length) return;
    setVariantMap((prev) => {
      const next = { ...prev };
      for (const c of combos) {
        const key = comboKeyOf(c);
        const cur = prev[key] ?? { price, stock: "0", sku: "" };
        next[key] = { price: bulkPrice !== "" ? bulkPrice : cur.price, stock: bulkStock !== "" ? bulkStock : cur.stock, sku: cur.sku };
      }
      return next;
    });
    toast.success("Harga & stok diterapkan ke semua varian.");
  };
  const storeHost = useStoreHost();
  const seoTitleText = seoTitle || name || "Judul produk";
  const seoDescText =
    metaDesc || "Deskripsi meta produk akan tampil di sini pada hasil pencarian.";
  const seoUrl = `${storeHost} › produk › ${handle || "produk"}`;

  return (
    <div>
      {/* Top bar */}
      <div className="mb-5 flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            nativeButton={false}
            render={<Link href="/produk" onClick={confirmLeave} />}
            aria-label="Kembali ke Produk"
          >
            <ChevronLeft />
          </Button>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              <Link href="/produk" className="hover:underline" onClick={confirmLeave}>
                Produk
              </Link>
            </p>
            <h1 className="line-clamp-2 break-words text-xl font-bold tracking-tight" title={isEdit ? name || "Tanpa judul" : "Tambah produk baru"}>
              {isEdit ? name || "Tanpa judul" : "Tambah produk baru"}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status === "active" ? (
            <Badge className="border-success/30 bg-success/10 text-success">
              Aktif
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              Draft
            </Badge>
          )}
          {isEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" />}>
                <MoreHorizontal /> Tindakan lainnya <ChevronDown className="text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onClick={() => setCatOpen(true)}>
                  <Tags /> Ubah kategori
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setStockOpen(true)}>
                  <Boxes /> Perbarui stok / inventori
                </DropdownMenuItem>
                {canPurchase && (
                  <DropdownMenuItem onClick={openPurchaseOrder}>
                    <ShoppingCart /> Buat pesanan pembelian
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {canWrite && (
                  <DropdownMenuItem disabled={pending} onClick={handleDuplicate}>
                    <Copy /> Duplikat
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {/* Archive asks first now (it ran on one click, labelled "Hapus produk") — see archive-product.tsx. */}
          {isEdit && canDelete && product && <ArchiveProductButton productId={product.id} disabled={pending} />}
          <Button variant="ghost" nativeButton={false} render={<Link href="/produk" onClick={confirmLeave} />}>
            Batal
          </Button>
          {canWrite && (
            <Button onClick={handleSave} disabled={pending}>
              {pending ? "Menyimpan…" : "Simpan"}
            </Button>
          )}
        </div>
      </div>

      {/* Body */}
      {/* grid-cols-1 = minmax(0,1fr): an implicit column sizes to its content, and the variant table
          then widened the whole editor past a 390px phone. */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* MAIN */}
        <div className="flex flex-col gap-5 lg:col-span-2">
          {/* Media */}
          <Card>
            <CardContent className="flex flex-col gap-3">
              {/* Image grid */}
              {isEdit ? (
                <div
                  onDragOver={(e) => { e.preventDefault(); if (canMedia) setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => { e.preventDefault(); setDragOver(false); if (canMedia) onDropFiles(e.dataTransfer.files); }}
                  className={`grid grid-cols-4 gap-3 rounded-lg transition-colors sm:grid-cols-6 ${dragOver ? "bg-primary/5 ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`}
                >
                  {(product!.media ?? []).map((m, i) => (
                    <div key={m.id} className="group relative aspect-square overflow-hidden rounded-lg border bg-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.url} alt={`${product!.name} ${i + 1}`} loading="lazy" className="size-full object-cover" />
                      {i === 0 && (
                        <span className="absolute left-1 top-1 rounded bg-foreground/80 px-1.5 py-0.5 text-xs font-medium text-background">
                          Utama
                        </span>
                      )}
                      {canMedia && (
                        <button
                          type="button"
                          aria-label={`Hapus gambar ${i + 1}`}
                          disabled={uploading}
                          onClick={() => removeImage(m.id)}
                          className="absolute right-1 top-1 rounded bg-background/85 p-1 text-destructive opacity-0 transition-opacity max-md:opacity-100 max-md:after:absolute max-md:after:-inset-3 hover:bg-background group-hover:opacity-100 disabled:opacity-50"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {canMedia && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileRef.current?.click()}
                      className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-muted-foreground/40 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground disabled:opacity-50"
                    >
                      {uploading ? <span className="text-xs">Mengunggah…</span> : (<><ImagePlus className="size-5" /><span className="text-xs">Unggah</span></>)}
                      <span className="sr-only">Klik untuk memilih gambar, atau seret gambar ke area ini</span>
                    </button>
                  )}
                  <input ref={fileRef} type="file" accept="image/*" onChange={onPickFile} className="hidden" />
                </div>
              ) : (
                /* NEW-PRODUCT MODE: honestly unavailable, not a live-looking dead control.
                   This used to render a "Foto" button and three "+" tiles pixel-identical to the
                   working edit-mode uploader, with ZERO onClick and no file input — a merchant
                   creating a product clicked them and nothing happened, with nothing to explain why.
                   The blocker is real: `uploadProductImage(productId, …)` writes a `product_media`
                   row FK'd to a product that does not exist until Simpan. Wiring it would mean
                   holding files in browser memory and replaying them after create — which invents a
                   half-saved state (product written, photos failed) that nothing in this editor can
                   report or retry. So: state the constraint, and make the path short — handleSave
                   now lands a new product on its OWN edit page, where the uploader above is live. */
                <div className="flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-muted-foreground/40 bg-muted/20 px-4 py-8 text-center">
                  <ImagePlus className="size-5 text-muted-foreground" />
                  <p className="text-sm font-medium text-muted-foreground">Foto belum bisa ditambahkan</p>
                  <p className="text-xs text-muted-foreground">
                    Simpan produk dulu, lalu tambahkan foto di halaman produk ini.
                  </p>
                </div>
              )}

              {/* The number is the SERVER's (MAX_BYTES = 2 MB in lib/image-store.ts), not a
                  nicer-sounding one. It said 5 MB — so a merchant uploading a 4 MB photo was told it
                  was fine and then rejected. The card above already said 2 MB: the same card
                  contradicted itself.
                  The FORMAT list is the server's too. It said "JPG/PNG" while the input accepts
                  `image/*` and `saveImage` handles WebP (re-encoded only when that measurably wins)
                  and SVG (stored untouched) — under-promising sends a merchant off to convert a file
                  that would have worked. GIF goes through the sharp branch to WebP, so it is a still
                  frame, not an animation: say that rather than list it as if it survives. */}
              <p className="text-xs text-muted-foreground">
                Foto pertama jadi gambar utama. Format JPG, PNG, WebP, atau SVG — maks 2 MB.
                Selain SVG, semua dikonversi ke WebP.
              </p>

              {/* The "Video produk" card was REMOVED (2026-07-20), not disabled. It advertised
                  "1 video · MP4/MOV maks 50 MB" on two <button>s with no onClick, no input and no
                  handler — and there is no video pipeline anywhere in this repo to wire them to:
                  `lib/image-store.ts` `checkFile` throws "not an image" on anything that is not
                  `image/*`, and its MAX_BYTES is 2 MB — 1/25th of the 50 MB the card promised. A
                  "segera hadir" placeholder was the other option and was rejected: nothing is
                  scheduled, so it would be the same promise in a quieter font. Bring the card back
                  in the same commit that brings a video pipeline. */}
            </CardContent>
          </Card>

          {/* Judul + Deskripsi */}
          <Card>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="p-judul" className="text-muted-foreground">Judul produk</Label>
                  <span className={`text-xs tabular-nums ${counterClass(name.length, PRODUCT_TITLE_MAX)}`}>
                    {num(name.length)}/{PRODUCT_TITLE_MAX}
                  </span>
                </div>
                <Input
                  id="p-judul"
                  value={name}
                  maxLength={titleMax}
                  onChange={(e) => { setName(e.target.value); runAutoFill(e.target.value, category, description); }}
                  placeholder="Contoh: Kaos Polos Premium Cotton"
                  className="h-auto rounded-none border-0 border-b border-transparent bg-transparent px-0 py-1 text-2xl font-semibold tracking-tight shadow-none focus-visible:border-ring focus-visible:ring-0 md:text-2xl dark:bg-transparent"
                />
              </div>
              <div className="grid gap-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="p-short-desc">Deskripsi Singkat</Label>
                  <span className={`text-xs tabular-nums ${counterClass(shortDescription.length, PRODUCT_SHORT_DESC_MAX)}`}>
                    {num(shortDescription.length)}/{PRODUCT_SHORT_DESC_MAX}
                  </span>
                </div>
                <Textarea
                  id="p-short-desc"
                  value={shortDescription}
                  maxLength={shortMax}
                  onChange={(e) => setShortDescription(e.target.value)}
                  placeholder="Satu kalimat pemikat, tampil di dekat harga."
                  className="min-h-16"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="p-desc">Deskripsi</Label>
                {/* REMOVED: a five-button formatting toolbar (Tebal · Miring · Daftar · Tautan ·
                    Gambar). Every one was a <Button> with an aria-label, a hover state and NO
                    onClick — five controls a merchant could click all day for nothing. And there
                    was nothing to wire them to in either direction: this is a plain <Textarea>, not
                    a rich-text editor, and the storefront PDP renders `product.description` as TEXT
                    (split on blank lines into <p class="whitespace-pre-line">, never `set:html`), so
                    markup a toolbar inserted would be published to shoppers verbatim. Same call as
                    the "Video produk" card below: nothing is scheduled, so a "segera hadir"
                    placeholder would be the same promise in a quieter font. Bring the toolbar back
                    in the commit that brings a formatting pipeline. */}
                <Textarea
                  id="p-desc"
                  value={description}
                  onChange={(e) => { setDescription(e.target.value); runAutoFill(name, category, e.target.value); }}
                  placeholder="Ceritakan keunggulan produk ini…"
                  className="min-h-40"
                />
              </div>
            </CardContent>
          </Card>

          {/* Harga */}
          <Card>
            <CardHeader>
              <CardTitle><BanknoteIcon aria-hidden />Harga</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="grid content-start gap-2">
                  <Label htmlFor="p-harga">Harga</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">
                      Rp
                    </span>
                    <Input
                      id="p-harga"
                      inputMode="numeric"
                      value={useVariantRows ? variantPriceDisplay : price}
                      onChange={(e) => { if (!useVariantRows) setPrice(digitsOnly(e.target.value)); }}
                      readOnly={useVariantRows}
                      disabled={useVariantRows}
                      placeholder="0"
                      className="pl-8 tabular-nums"
                    />
                  </div>
                  {useVariantRows && (
                    <p className="text-xs text-muted-foreground">
                      Diatur per varian di tabel Varian di bawah.
                    </p>
                  )}
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="p-coret">Harga coret</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">
                      Rp
                    </span>
                    <Input
                      id="p-coret"
                      inputMode="numeric"
                      value={compareAt}
                      onChange={(e) => setCompareAt(digitsOnly(e.target.value))}
                      placeholder="Opsional"
                      className="pl-8 tabular-nums"
                    />
                  </div>
                </div>
                <div className="grid content-start gap-2">
                  <Label htmlFor="p-biaya">Biaya per item</Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">
                      Rp
                    </span>
                    <Input
                      id="p-biaya"
                      inputMode="numeric"
                      value={cost}
                      onChange={(e) => setCost(digitsOnly(e.target.value))}
                      placeholder="0"
                      className="pl-8 tabular-nums"
                    />
                  </div>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Margin{" "}
                <span className="font-medium text-foreground tabular-nums">
                  {/* `share()`: a gross margin is a part of the price, not a change, so it takes no
                      "+" — but it DOES go negative when cost exceeds price, and `toFixed` gave that
                      an ASCII hyphen AND an ASCII decimal point ("-12.5%") next to an `IDR()` on the
                      same line printing "Rp 12.500". `share` draws the minus the number already has
                      as U+2212, the way every other figure in this panel draws one. */}
                  {priceN > 0 ? share(margin) : NO_FIGURE}
                </span>{" "}
                · Keuntungan{" "}
                <span className="font-medium text-foreground tabular-nums">
                  {priceN > 0 ? IDR(profit) : "—"}
                </span>
              </p>
            </CardContent>
          </Card>

          {/* Inventaris */}
          <Card>
            <CardHeader>
              <CardTitle><BoxesIcon aria-hidden />Inventaris</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {/* ⚠️ These three fields belong to the IMPLICIT DEFAULT variant, so once a product has
                  a variant matrix they have no row to write to: `variantRowsOf()` returns the
                  matrix rows and drops the product-level `sku`/`barcode`/`stock` entirely. They used
                  to stay live and editable anyway — a merchant retyping a SKU on a product with
                  variants was typing into nothing. Disabled with a title naming where the value
                  actually lives (the repo's convention for a control that cannot act right now),
                  and since 2026-12-19 replaced by a read-only summary: total stock, variant count, and the
                  saved product-level SKU / barcode as text when there is one, so they stay readable. */}
              {useVariantRows && (
                <p className="text-xs text-muted-foreground">
                  Produk ini punya varian, jadi SKU, barcode &amp; stok diatur per varian di kartu{" "}
                  <span className="font-medium text-foreground">Varian</span>.
                </p>
              )}
              {useVariantRows && (
                <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Total stok</dt>
                    <dd className="font-medium tabular-nums">{num(variantStockTotal)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Varian</dt>
                    <dd className="font-medium tabular-nums">{num(combos.length)}</dd>
                  </div>
                  {sku && (
                    <div>
                      <dt className="text-xs text-muted-foreground">SKU produk</dt>
                      <dd className="font-medium">{sku}</dd>
                    </div>
                  )}
                  {barcode && (
                    <div>
                      <dt className="text-xs text-muted-foreground">Barcode</dt>
                      <dd className="font-medium">{barcode}</dd>
                    </div>
                  )}
                </dl>
              )}
              {!useVariantRows && (<>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="p-sku">SKU</Label>
                  <Input
                    id="p-sku"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="SKU-000"
                    disabled={useVariantRows}
                    title={useVariantRows ? "Diatur per varian di kartu Varian" : undefined}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="p-barcode">Barcode</Label>
                  <Input
                    id="p-barcode"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="ISBN, UPC, GTIN…"
                    disabled={useVariantRows}
                    title={useVariantRows ? "Diatur per varian di kartu Varian" : undefined}
                  />
                </div>
              </div>
              <div className="grid gap-2 sm:max-w-[50%] sm:pr-2">
                <Label htmlFor="p-qty">Kuantitas</Label>
                <Input
                  id="p-qty"
                  inputMode="numeric"
                  value={qty}
                  onChange={(e) => setQty(digitsOnly(e.target.value))}
                  placeholder="0"
                  className="tabular-nums"
                  disabled={useVariantRows}
                  title={useVariantRows ? "Diatur per varian di kartu Varian" : undefined}
                />
                {!useVariantRows && qtyN > 0 && qtyN < LOW_STOCK && (
                  <p className="text-xs text-warning">
                    Stok menipis
                  </p>
                )}
              </div>
              </>)}
            </CardContent>
          </Card>

          {/* Varian */}
          <Card>
            <CardHeader>
              <CardTitle><SwatchBookIcon aria-hidden />Varian</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="p-hasvar">Produk ini memiliki varian</Label>
                <Switch id="p-hasvar" checked={hasVariants} onCheckedChange={setHasVariants} />
              </div>

              {hasVariants && (
                <div className="flex flex-col gap-4">
                  {/* option types (locked to 2) — chip values, TikTok Shop / Shopee-style */}
                  <div className="flex flex-col gap-3">
                    {options.map((opt, i) => (
                      <div key={i} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                        <div className="flex items-end gap-1">
                          <div className="grid flex-1 gap-1.5">
                            <Label className="text-xs text-muted-foreground">Jenis varian {i + 1}</Label>
                            <Input value={opt.name} onChange={(e) => setOptionName(i, e.target.value)} placeholder={i === 0 ? "mis. Warna" : "mis. Ukuran"} />
                          </div>
                          <Button type="button" variant="ghost" size="icon" aria-label="Hapus jenis varian" disabled={options.length <= 1} onClick={() => removeOption(i)}>
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                        <div className="grid content-start gap-1.5">
                          <Label className="text-xs text-muted-foreground">Nilai</Label>
                          <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border bg-background px-2 py-1">
                            {opt.values.map((v) => (
                              <Badge key={v} variant="secondary" className="gap-1 pr-1">
                                {v}
                                <button type="button" aria-label={`Hapus ${v}`} onClick={() => removeValue(i, v)} className="relative rounded-full p-0.5 opacity-60 max-md:after:absolute max-md:after:-inset-3.5 hover:bg-foreground/10 hover:opacity-100">
                                  <X className="size-3" />
                                </button>
                              </Badge>
                            ))}
                            <input
                              className="min-w-28 flex-1 bg-transparent py-0.5 text-sm outline-none placeholder:text-muted-foreground"
                              value={valueDrafts[i] ?? ""}
                              onChange={(e) => setValueDraft(i, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addValue(i, valueDrafts[i] ?? ""); setValueDraft(i, ""); }
                                else if (e.key === "Backspace" && !(valueDrafts[i] ?? "") && opt.values.length) { removeValue(i, opt.values[opt.values.length - 1]); }
                              }}
                              onBlur={() => { if ((valueDrafts[i] ?? "").trim()) { addValue(i, valueDrafts[i] ?? ""); setValueDraft(i, ""); } }}
                              placeholder={opt.values.length ? "Tambah nilai…" : "Ketik nilai lalu Enter (mis. Merah)"}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                    {options.length < MAX_OPTIONS && (
                      <Button type="button" variant="outline" size="sm" className="w-fit gap-1.5" onClick={addOption}>
                        <Plus className="size-4" /> Tambah jenis varian
                      </Button>
                    )}
                  </div>

                  {/* bulk apply price + stock to every variant (atur sekaligus) */}
                  {combos.length > 0 && (
                    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/30 p-3">
                      <div className="grid gap-1.5">
                        <Label className="text-xs text-muted-foreground">Harga semua</Label>
                        <div className="relative max-w-32">
                          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
                          <Input id="p-bulk-harga" inputMode="numeric" value={bulkPrice} onChange={(e) => setBulkPrice(e.target.value.replace(/[^\d]/g, ""))} placeholder="0" className="pl-8 tabular-nums" />
                        </div>
                      </div>
                      <div className="grid gap-1.5">
                        <Label className="text-xs text-muted-foreground">Stok semua</Label>
                        <Input id="p-bulk-stok" inputMode="numeric" value={bulkStock} onChange={(e) => setBulkStock(e.target.value.replace(/[^\d]/g, ""))} placeholder="0" className="max-w-24 tabular-nums" />
                      </div>
                      <Button type="button" variant="outline" onClick={applyBulk}>Terapkan ke semua</Button>
                    </div>
                  )}

                  {/* generated variant matrix — price/stock/sku per combo. The inputs carry a MIN width: without
                      one, a 390px phone squeezed SKU and Harga to ~25px ("S", "Rp") instead of letting
                      this box scroll sideways. */}
                  {combos.length > 0 ? (
                    <div className="overflow-hidden rounded-lg border" data-variant-table>
                      <Table className="min-w-[30rem] table-fixed">
                        <colgroup>
                          <col />
                          <col className="w-36" />
                          <col className="w-40" />
                          <col className="w-24" />
                        </colgroup>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Varian</TableHead>
                            <TableHead>SKU</TableHead>
                            <TableHead>Harga</TableHead>
                            <TableHead>Stok</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {variantGroups.length > 0
                            ? variantGroups.map((g) => {
                                const open = openGroups.includes(g.name);
                                const prices = g.rows.map((c) => toNum(variantAt(comboKeyOf(c)).price));
                                const lo = Math.min(...prices);
                                const hi = Math.max(...prices);
                                const stock = g.rows.reduce((n, c) => n + (Number(variantAt(comboKeyOf(c)).stock) || 0), 0);
                                return (
                                  <React.Fragment key={g.name}>
                                    <TableRow data-variant-group={g.name} className="bg-muted/30">
                                      <TableCell colSpan={2}>
                                        <button
                                          type="button"
                                          aria-expanded={open}
                                          onClick={() => toggleGroup(g.name)}
                                          className="flex w-full items-center gap-2 rounded-sm text-left font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                                        >
                                          <ChevronRight className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} />
                                          <span className="truncate">{g.name}</span>
                                          <span className="shrink-0 text-xs font-normal text-muted-foreground">{g.rows.length} varian</span>
                                        </button>
                                      </TableCell>
                                      <TableCell className="text-muted-foreground tabular-nums">
                                        {lo === hi ? IDR(lo) : `${IDR(lo)} – ${IDR(hi)}`}
                                      </TableCell>
                                      <TableCell className="text-muted-foreground tabular-nums">{num(stock)}</TableCell>
                                    </TableRow>
                                    {open && g.rows.map((c) => variantRow(c, c.slice(1).join(" / "), true))}
                                  </React.Fragment>
                                );
                              })
                            : combos.map((c) => variantRow(c, comboKeyOf(c), false))}
                        </TableBody>
                      </Table>
                      <div className="flex items-center justify-between gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
                        <span>
                          {combos.length} varian dari {parsedOptions.length} opsi · total stok{" "}
                          <span className="tabular-nums">{num(variantStockTotal)}</span>
                        </span>
                        {variantGroups.length > 0 && (
                          <button
                            type="button"
                            className="font-medium text-foreground underline-offset-4 hover:underline"
                            onClick={() => setOpenGroups(allGroupsOpen ? [] : variantGroups.map((g) => g.name))}
                          >
                            {allGroupsOpen ? "Tutup semua" : "Buka semua"}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Isi nama &amp; nilai opsi untuk menghasilkan varian.</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Pengiriman */}
          <Card>
            <CardHeader>
              <CardTitle><TruckIcon aria-hidden />Pengiriman</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {/* REMOVED: a "Produk fisik" Switch — see the note beside the `weight` state. It wrote
                  to no column, survived no reload, and turning it off NULLed the weight and the
                  three dimensions that price every shipment. */}
              <div className="space-y-4">
                {/* Berat — prioritas untuk ongkir */}
                <div className="grid gap-2 sm:max-w-[50%]">
                  <Label htmlFor="p-berat">Berat (gram) <span className="text-destructive">*</span></Label>
                  <Input
                    id="p-berat"
                    inputMode="numeric"
                    value={weight}
                    onChange={(e) => setWeight(digitsOnly(e.target.value))}
                    placeholder="mis. 250"
                    className="tabular-nums"
                  />
                  <p className="text-xs text-muted-foreground">
                    Berat aktual barang, dipakai menghitung ongkir. Contoh: kaos ±250 g · dress ±400 g · jaket ±700 g · sepatu ±800 g.
                  </p>
                </div>

                {/* Dimensi — untuk berat volumetrik */}
                <div className="grid gap-2">
                  <Label>Dimensi paket (cm)</Label>
                  <div className="grid grid-cols-3 gap-2 sm:max-w-md">
                    <div className="relative">
                      <Input id="p-panjang" inputMode="numeric" value={lengthCm} onChange={(e) => setLengthCm(digitsOnly(e.target.value))} placeholder="Panjang" className="tabular-nums" />
                    </div>
                    <div className="relative">
                      <Input id="p-lebar" inputMode="numeric" value={widthCm} onChange={(e) => setWidthCm(digitsOnly(e.target.value))} placeholder="Lebar" className="tabular-nums" />
                    </div>
                    <div className="relative">
                      <Input id="p-tinggi" inputMode="numeric" value={heightCm} onChange={(e) => setHeightCm(digitsOnly(e.target.value))} placeholder="Tinggi" className="tabular-nums" />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Panjang × Lebar × Tinggi. Dipakai untuk <b>berat volumetrik</b> (P×L×T ÷ 6.000 = kg). Kurir memakai yang <b>lebih besar</b> antara berat aktual & volumetrik. Contoh: dress terlipat 30 × 25 × 5 cm · sepatu 33 × 22 × 12 cm.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SEO */}
          <Card>
            <CardHeader>
              <CardTitle><SearchIcon aria-hidden />Tampilan di mesin pencari</CardTitle>
              <CardAction>
                <Button type="button" variant="ghost" size="sm" aria-expanded={seoOpen} aria-controls="seo-fields" onClick={() => setSeoOpen((v) => !v)}>
                  {seoOpen ? "Tutup" : <><Pencil /> Ubah</>}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="max-w-2xl">
                <p className="truncate text-xs text-muted-foreground">
                  {seoUrl}
                </p>
                <p className="mt-1 truncate text-base text-primary">
                  {seoTitleText}
                </p>
                <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                  {seoDescText}
                </p>
              </div>
              {seoOpen && (
              <div id="seo-fields" className="flex flex-col gap-4 border-t pt-4">
              <div className="grid gap-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="seo-title">Judul SEO</Label>
                  <span className={`text-xs tabular-nums ${counterClass(seoTitle.length, 70)}`}>
                    {num(seoTitle.length)}/70
                  </span>
                </div>
                <Input
                  id="seo-title"
                  value={seoTitle}
                  maxLength={70}
                  onChange={(e) => setSeoTitle(e.target.value)}
                  placeholder={name || "Judul produk"}
                />
              </div>
              <div className="grid gap-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="seo-desc">Deskripsi meta</Label>
                  <span className={`text-xs tabular-nums ${counterClass(metaDesc.length, 160)}`}>
                    {num(metaDesc.length)}/160
                  </span>
                </div>
                <Textarea
                  id="seo-desc"
                  value={metaDesc}
                  maxLength={160}
                  onChange={(e) => setMetaDesc(e.target.value)}
                  placeholder="Ringkasan singkat untuk hasil pencarian…"
                  className="min-h-20"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="seo-handle">Handle URL</Label>
                <div className="flex items-center overflow-hidden rounded-lg border focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
                  <span className="border-r bg-muted/40 px-2.5 py-1 text-sm text-muted-foreground">
                    /produk/
                  </span>
                  <Input
                    id="seo-handle"
                    value={handle}
                    onChange={(e) => {
                      setHandleEdited(true);
                      setHandle(e.target.value);
                    }}
                    placeholder="handle-produk"
                    className="rounded-none border-0 focus-visible:ring-0"
                  />
                </div>
              </div>
              </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* SIDEBAR */}
        <div className="flex flex-col gap-5 lg:col-span-1">
          {/* Status */}
          <Card>
            <CardContent className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
              <p className="flex items-center gap-2 text-sm font-medium">
                <span aria-hidden className={`size-2 rounded-full ${status === "active" ? "bg-success" : "bg-muted-foreground/50"}`} />
                {status === "active" ? "Aktif, tampil di toko" : "Draft, tidak tampil di toko"}
              </p>
              <div className="flex items-center gap-1 rounded-lg border bg-background p-0.5">
                <Button
                  variant={status === "active" ? "secondary" : "ghost"}
                  size="sm"
                  className="flex-1"
                  aria-pressed={status === "active"}
                  onClick={() => setStatus("active")}
                >
                  Aktif
                </Button>
                <Button
                  variant={status === "draft" ? "secondary" : "ghost"}
                  size="sm"
                  className="flex-1"
                  aria-pressed={status === "draft"}
                  onClick={() => setStatus("draft")}
                >
                  Draft
                </Button>
              </div>
              </div>

          {/* REMOVED: the whole "Saluran penjualan" card and its "Toko Online" Switch — the sibling
              of the one removed from `collection-editor.tsx` in #289, deliberately left for this
              task. `buildInput()` never carried it, `products` has no channel column, and nothing in
              any of the four surfaces read the value: switching it off, pressing Simpan and reading
              "Perubahan produk disimpan" left it back ON after a reload. There is exactly ONE sales
              channel in this product — the merchant's storefront, which renders every `active`
              product — so the switch could only ever be on, and the card's own paragraph said the
              ad channels beside it are tracked somewhere else entirely (Analitik & Pemasaran).
              A per-product channel toggle needs a channel model first; storing a boolean nothing
              consults is the speculative schema Task 5.2 forbids. `status` (Aktif/Draft) is the
              control that already answers "is this product sellable", and it persists. */}

          {/* Organisasi: label on the left, value on the right, like a property list */}
              <div className="flex flex-col gap-3 border-t pt-5">
              <div className={RAIL_ROW}>
                <Label htmlFor="product-category">Kategori</Label>
                <Input
                  id="product-category"
                  list="product-category-options"
                  value={category}
                  maxLength={100}
                  placeholder="mis. Pupuk Organik"
                  onChange={(e) => { setCategory(e.target.value); runAutoFill(name, e.target.value, description); }}
                />
                <datalist id="product-category-options">
                  {categoryOptions.map((c) => <option key={c} value={c} />)}
                </datalist>
              </div>
              <div className={RAIL_ROW}>
                <Label htmlFor="p-tipe">Tipe</Label>
                <Input
                  id="p-tipe"
                  value={productType}
                  onChange={(e) => setProductType(e.target.value)}
                  placeholder="Contoh: Kaos"
                />
              </div>
              <div className={RAIL_ROW}>
                <Label htmlFor="p-vendor">Vendor</Label>
                <Input
                  id="p-vendor"
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                  placeholder="Nama vendor"
                />
              </div>
              </div>
              <div className="flex flex-col gap-4 border-t pt-5">
              <GoogleCategoryField
                value={gcatId}
                path={gcatPath}
                title={name}
                category={category}
                description={description}
                onChange={(id, p) => { setGcatId(id); setGcatPath(p); lock("gcat"); }}
                auto={auto.gcat}
              />

              {/* Feed attributes (ADR 0011 Phase 2). Optional overrides — kondisi = Baru and warna/ukuran come
                  from variants; gender and usia are emitted ONLY when set here (product-feed.ts never
                  invents them), so the empty state reads "Pilih", never a value nobody chose. */}
              <div className="grid gap-3">
                <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">Atribut katalog</span> · opsional, untuk Google/Meta dan tab Spesifikasi</p>
                {showApparel ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1.5">
                    <Label className="text-xs">Gender {auto.gender && <AutoTag />}</Label>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="w-full justify-between font-normal" />}>
                        {gender ? labelOf(GENDER_OPTS, gender) : <span className="text-muted-foreground">Pilih</span>}
                        <ChevronDown className="text-muted-foreground" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="w-(--anchor-width)">
                        <DropdownMenuItem onClick={() => { setGender(""); lock("gender"); }}>—</DropdownMenuItem>
                        {GENDER_OPTS.map((o) => <DropdownMenuItem key={o.value} onClick={() => { setGender(o.value); lock("gender"); }}>{o.label}</DropdownMenuItem>)}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className="grid gap-1.5">
                    <Label className="text-xs">Usia {auto.age && <AutoTag />}</Label>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="w-full justify-between font-normal" />}>
                        {ageGroup ? labelOf(AGE_OPTS, ageGroup) : <span className="text-muted-foreground">Pilih</span>}
                        <ChevronDown className="text-muted-foreground" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="w-(--anchor-width)">
                        <DropdownMenuItem onClick={() => { setAgeGroup(""); lock("age"); }}>—</DropdownMenuItem>
                        {AGE_OPTS.map((o) => <DropdownMenuItem key={o.value} onClick={() => { setAgeGroup(o.value); lock("age"); }}>{o.label}</DropdownMenuItem>)}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Gender &amp; usia muncul otomatis bila kategori Google-nya pakaian.</p>
                )}
                <div className="grid gap-1.5">
                  <Label htmlFor="p-material" className="text-xs">Bahan / Material</Label>
                  <Input id="p-material" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="mis. Katun, Rayon" className="h-9" />
                </div>
                <p className="text-xs text-muted-foreground">Warna &amp; ukuran diambil otomatis dari varian · brand dari toko · kondisi = Baru.</p>
              </div>

              {/* REMOVED: a "Tag" input ("Pisahkan dengan koma") and the three chips under it
                  (terlaris · baru · promo). `products` has NO tags column — the only `tags` in the
                  schema is `customers.tags` (CRM) — `buildInput()` never carried the value, and
                  nothing in the admin, the storefront, the feeds or the collection conditions reads
                  a product tag, so every comma-separated list a merchant typed was discarded on
                  Simpan and the box came back empty. The three chips were plain <Badge>s with no
                  onClick: they read as clickable suggestions and were decoration.
                  ⚠️ Do not "fix" this by adding a `tags` column. `conditionField` DOES carry a
                  `"tag"` member and the collection editor offers "Tag produk" — but NOTHING
                  EVALUATES a collection condition anywhere in this repo (membership is the manual
                  `collection_products` rows; `collection_conditions` is written and read back by
                  that editor and by nothing else), so a stored tag would still feed nothing. The
                  column earns its place in the commit that makes a condition, a storefront filter
                  or a feed attribute actually consult it — one piece of work, not two halves that
                  each look finished. `products.badge` + `products.bestseller` DO exist and DO reach the
                  storefront ribbon, but they are single-valued and no editor exposes them; wiring
                  those is its own piece of work, not a rename of this box. */}
              </div>
            </CardContent>
          </Card>

        </div>
      </div>

      <ProductEditorDialogs
        catOpen={catOpen}
        onCatOpenChange={(next) => {
          if (next) catOpenedWith.current = category;
          else if (!catKept.current) setCategory(catOpenedWith.current);
          catKept.current = false;
          setCatOpen(next);
        }}
        category={category}
        onCategoryChange={(v) => { setCategory(v); runAutoFill(name, v, description); }}
        onCatKeep={() => { catKept.current = true; setCatOpen(false); }}
        stockOpen={stockOpen}
        onStockOpenChange={setStockOpen}
        useVariantRows={useVariantRows}
        comboKeys={comboKeys}
        activeStockKey={activeStockKey}
        onStockComboChange={setStockComboKey}
        curStock={curStock}
        stockMode={stockMode}
        onStockModeChange={setStockMode}
        stockAmount={stockAmount}
        onStockAmountChange={setStockAmount}
        newStock={newStock}
        onApplyStock={applyStock}
        poOpen={poOpen}
        onPoOpenChange={changePoOpen}
        poSupplier={poSupplier}
        onPoSupplierChange={setPoSupplier}
        poVariant={poVariant}
        savedVariants={product?.variants}
        onPoVariantChange={setPoVariantId}
        poQty={poQty}
        onPoQtyChange={setPoQty}
        poCost={poCost}
        onPoCostChange={setPoCost}
        seedCost={seedCost}
        poEta={poEta}
        onPoEtaChange={setPoEta}
        poTotal={poTotal}
        poError={poError}
        poPending={poPending}
        onSubmitPurchaseOrder={submitPurchaseOrder}
      />
    </div>
  );
}
