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
/** pos-api's `MAX_STOREFRONT_BATCH`: most products one bulk action changes. */
export const MAX_BATCH = 100
/** g70b-02: said on the bar before any confirm, never after it. */
export const overBatchText = (n: number) =>
  n > MAX_BATCH ? `Paling banyak ${MAX_BATCH} produk sekali ubah. Hapus centang ${n - MAX_BATCH} produk dulu.` : null
export const NOT_SHOWN = 'Tidak tampil'

/**
 * g70 polish: pos-api refused the switch although the form allows it, so the stored product changed elsewhere (for
 * example turned off on another device). Said instead of "Aktifkan produk dulu" beside a ticked Aktif.
 */
export const STALE_TEXT =
  'Produk ini baru diubah di perangkat lain, jadi belum bisa siap tampil. Muat ulang halaman untuk melihat data terbaru.'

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

/** Before "Tampilkan": how many of the chosen will change, which are already shown, and why the others cannot. */
export function showPreview(chosen: (Shown & { storefront?: boolean })[]) {
  const refused: Partial<Record<StorefrontRefusal, number>> = {}
  let ok = 0
  let already = 0
  for (const p of chosen) {
    const why = storefrontRefusal(p)
    if (why) refused[why] = (refused[why] ?? 0) + 1
    else if (p.storefront) already += 1
    else ok += 1
  }
  const others = [already ? `${already} sudah siap tampil` : '', reasonsText(refused)].filter(Boolean).join(', ')
  return {
    ok,
    title: ok > 0 ? `Tampilkan ${ok} produk?` : already > 0 && !reasonsText(refused) ? 'Semua sudah siap tampil' : 'Tidak ada produk yang bisa tampil',
    detail: `Dari ${chosen.length} produk: ${ok} bisa${others ? `, ${others}` : ''}.`,
  }
}

/** Before "Sembunyikan": only products chosen for the Etalase change; the rest are already hidden. */
export function hidePreview(chosen: { storefront?: boolean }[]) {
  const ok = chosen.filter((p) => p.storefront).length
  const already = chosen.length - ok
  return {
    ok,
    title: ok > 0 ? `Sembunyikan ${ok} produk?` : 'Produk ini sudah tidak tampil',
    detail: already > 0 ? `Dari ${chosen.length} produk: ${ok} disembunyikan, ${already} sudah tidak tampil.` : undefined,
  }
}

export type BatchResult = {
  show: boolean
  changed: number
  already: number
  refused: Record<StorefrontRefusal, number>
  missing: number
}

/** The words after a bulk action, with what was left out. `changed: 0` is not a success (g70-06). */
export function batchToast(r: BatchResult): { text: string; changed: boolean } {
  const left = reasonsText(r.refused)
  const same = r.already > 0 ? `${r.already} sudah ${r.show ? 'siap tampil' : 'tidak tampil'}` : ''
  const gone = r.missing > 0 ? `${r.missing} sudah dihapus` : ''
  const rest = [same, left, gone].filter(Boolean).join(', ')
  // V3f-03: a repeat after a lost answer finds them already as asked; that is the outcome wanted, so it is a success.
  if (r.changed === 0 && r.already > 0) {
    const done = r.show
      ? `Sudah tersimpan. ${r.already} produk siap tampil saat Etalase UMKMall aktif`
      : `Sudah tersimpan. ${r.already} produk tidak tampil di Etalase`
    const other = [left, gone].filter(Boolean).join(', ')
    return { text: other ? `${done}. Tidak berubah: ${other}` : done, changed: true }
  }
  if (r.changed === 0) return { text: rest ? `Tidak ada produk yang berubah: ${rest}.` : 'Tidak ada produk yang berubah.', changed: false }
  const main = r.show
    ? `Disimpan. ${r.changed} produk siap tampil saat Etalase UMKMall aktif`
    : `${r.changed} produk disembunyikan dari Etalase`
  return { text: rest ? `${main}. Tidak berubah: ${rest}` : main, changed: true }
}


/**
 * V3f-03: no answer (no signal, a timeout, a 5xx) does not say the batch failed: pos-api may have saved it. A repeat
 * of the same batch is harmless (it sets the same state and counts the rest as already so), so the screen sends it
 * once more by itself before it says anything.
 */
export const answerLost = (r: { ok: boolean; status?: number }) => !r.ok && (!r.status || r.status >= 500)

/** The words when even the repeat got no answer: not "belum tersimpan", because it may have been saved. */
export function lostAnswerText(show: boolean) {
  return {
    what: `Jawaban dari server tidak sampai, jadi belum pasti produk sudah ${show ? 'tampil di' : 'disembunyikan dari'} Etalase.`,
    todo: 'Tekan Coba lagi saat sinyal ada. Produk yang sudah tersimpan tidak berubah dua kali.',
    code: 'NO_ANSWER',
    primary: 'retry' as const,
  }
}
