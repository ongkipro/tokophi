// Real product screenshots (DESIGN.md: captured from Dashboard Seller / demo storefront, never drawn).
// Every stem exists in public/screens/ in two widths; intrinsic sizes reserve layout space (CLS 0).
export const FILES = {
  "seller-produk": [960, 1600, 1600, 1098],
  "seller-produk-narrow": [480, 780, 780, 1068],
  "seller-produk-editor": [960, 1600, 1600, 1803],
  "seller-produk-editor-narrow": [480, 780, 780, 575],
  "seller-store-builder": [960, 1600, 1600, 871],
  "seller-store-builder-narrow": [480, 780, 780, 1091],
  "seller-pengiriman-massal": [960, 1600, 1440, 1161],
  "seller-pemasaran": [960, 1600, 1600, 559],
  "seller-pemasaran-narrow": [480, 780, 780, 576],
  "seller-pesanan": [960, 1440, 1440, 1187],
  "seller-affiliate": [960, 1440, 1432, 914],
  "storefront-checkout": [480, 780, 780, 1190],
  "seller-daftar-mobile": [480, 780, 780, 1293],
  "storefront-produk-mobile": [480, 780, 780, 1480],
  "storefront-beranda-mobile": [480, 780, 780, 1136],
} satisfies Record<string, [small: number, large: number, w: number, h: number]>;

export type ScreenName = keyof typeof FILES;
