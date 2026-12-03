// V3-13 (design 70) "Tampilkan di Etalase": pure parts of the product form and list, tested apart. pos-api checks the
// same rules (src/storefront/storefront.ts) and refuses what these would lock.

export type StorefrontRefusal = 'inactive' | 'ingredient' | 'no_price'
type Shown = { isActive: boolean; type: string; sellingPrice: number }

export const ETALASE_TEXT =
  'Etalase adalah halaman produk toko Anda di UMKMall yang dilihat pembeli. Pembeli melihat nama, foto, harga jual, dan tersedia atau habis.'
export const NOT_LIVE_TEXT = 'Etalase belum aktif. Produk yang siap tampil akan muncul saat Etalase UMKMall aktif.'
export const NEVER_TEXT = 'Harga modal dan jumlah stok tidak pernah ditampilkan.'
export const SAVED_TOAST = 'Disimpan. Produk akan tampil saat Etalase UMKMall aktif'
export const READY = 'Siap tampil'
export const NOT_SHOWN = 'Tidak tampil'

/** Why the switch is locked, in the words under it. */
export const LOCK_TEXT: Record<StorefrontRefusal, string> = {
  inactive: 'Produk tidak aktif. Aktifkan produk dulu supaya bisa siap tampil.',
  ingredient: 'Bahan baku tidak bisa tampil di Etalase.',
  no_price: 'Produk berharga Rp0 tidak bisa tampil di Etalase. Isi harga jual dulu.',
}
const COUNT_WORD: Record<StorefrontRefusal, string> = {
  inactive: 'tidak aktif',
  ingredient: 'bahan baku',
  no_price: 'harga Rp0',
}

export function storefrontRefusal(p: Shown): StorefrontRefusal | null {
  if (!p.isActive) return 'inactive'
  if (p.type === 'ingredient') return 'ingredient'
  if (p.sellingPrice <= 0) return 'no_price'
  return null
}

/** "Siap tampil" only while chosen and still eligible; otherwise "Tidak tampil". */
export const storefrontLabel = (p: Shown & { storefront?: boolean }) =>
  p.storefront && !storefrontRefusal(p) ? READY : NOT_SHOWN

const reasonsText = (counts: Partial<Record<StorefrontRefusal, number>>) =>
  (Object.keys(COUNT_WORD) as StorefrontRefusal[])
    .filter((k) => (counts[k] ?? 0) > 0)
    .map((k) => `${counts[k]} ${COUNT_WORD[k]}`)
    .join(', ')

/** Before "Tampilkan": how many of the chosen can be shown, and why the others cannot. */
export function showPreview(chosen: Shown[]) {
  const refused: Partial<Record<StorefrontRefusal, number>> = {}
  let ok = 0
  for (const p of chosen) {
    const why = storefrontRefusal(p)
    if (why) refused[why] = (refused[why] ?? 0) + 1
    else ok += 1
  }
  const others = reasonsText(refused)
  return {
    ok,
    title: ok > 0 ? `Tampilkan ${ok} produk?` : 'Tidak ada produk yang bisa tampil',
    detail: `Dari ${chosen.length} produk: ${ok} bisa${others ? `, ${others}` : ''}.`,
  }
}

export type BatchResult = { show: boolean; changed: number; refused: Record<StorefrontRefusal, number>; missing: number }

/** The toast after a bulk action, with what was left out. */
export function batchToast(r: BatchResult): string {
  const left = reasonsText(r.refused)
  const gone = r.missing > 0 ? `${r.missing} sudah dihapus` : ''
  const rest = [left, gone].filter(Boolean).join(', ')
  const main = r.show
    ? `Disimpan. ${r.changed} produk siap tampil saat Etalase UMKMall aktif`
    : `${r.changed} produk disembunyikan dari Etalase`
  return rest ? `${main}. Tidak berubah: ${rest}` : main
}

/** The selection, as a toggle of one id. */
export const toggleId = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
