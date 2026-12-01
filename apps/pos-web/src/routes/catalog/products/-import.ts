// UMK-2129 (design 44, screen 4): pure helpers of the product import screen. pos-api parses and checks the file.

/** A file larger than this cannot hold 2.000 product rows sensibly (a6-16); pos-api refuses past 1 600 000 characters too. */
export const IMPORT_MAX_BYTES = 1_600_000
export const IMPORT_MAX_ROWS_TEXT = '2.000'

/** The sample the screen offers for download: the columns pos-api reads, `;` as an Indonesian Excel saves it. */
export const SAMPLE_CSV = [
  'Nama;Harga jual;Harga modal;SKU;Kategori;Satuan;Barcode;Stok;Ukuran;Warna;Satuan lain;Isi;Harga satuan lain;Min grosir;Harga grosir;Kedaluwarsa',
  'Beras 5 kg;68.000;60.000;BRS-5;Sembako;karung;;10;;;;;;;;',
  'Gula 1 kg;16.500;14.000;;Sembako;pcs;;;;;;;;;;',
  'Es teh;4.000;;;Minuman;gelas;;;;;;;;;;',
  // a6-16: a dus of 24 at its own price, a wholesale price from 12 pcs, and the expiry of the opening stock.
  'Air mineral 600 ml;3.500;2.800;;Minuman;botol;;48;;;Dus;24;78.000;12;3.200;31/12/2027',
  // UMK-2163: rows with one name and a size or colour are one product with variants, every combination once.
  'Kaos Polos;65.000;40.000;;Pakaian;pcs;;5;S;Hitam;;;;;;',
  'Kaos Polos;65.000;40.000;;Pakaian;pcs;;3;M;Hitam;;;;;;',
].join('\r\n')

/** "Kaos Polos · Hitam S" for a variant row of the preview, else the name. */
export const rowName = (r: { name: string; size?: string | null; color?: string | null }) => {
  const variant = [r.color, r.size].filter(Boolean).join(' ')
  return variant ? `${r.name} · ${variant}` : r.name
}

/** Why a picked file is not read (undefined when it is): a CSV, not empty, not too large. */
export function importFileError(file: { name: string; size: number; type: string }): string | undefined {
  const csv = /\.csv$/i.test(file.name) || file.type === 'text/csv'
  if (/\.xlsx?$/i.test(file.name)) return 'Berkas Excel belum bisa dibaca langsung. Di Excel pilih Simpan sebagai, lalu CSV.'
  if (!csv) return 'Pilih berkas CSV (.csv).'
  if (file.size === 0) return 'Berkas ini kosong.'
  if (file.size > IMPORT_MAX_BYTES) return `Berkas terlalu besar. Maksimal ${IMPORT_MAX_ROWS_TEXT} baris produk.`
  return undefined
}

/** The primary button: how many rows a save would make. */
export const saveLabel = (ok: number) => (ok === 0 ? 'Tidak ada baris yang benar' : `Simpan ${ok} baris yang benar`)

/** The summary under the table. */
export function previewSummary(p: { total: number; okCount: number; errorCount: number }): string {
  if (p.errorCount === 0) return `${p.total} baris siap disimpan.`
  return `${p.okCount} dari ${p.total} baris siap disimpan. ${p.errorCount} baris ditandai dan tidak akan disimpan; perbaiki di berkas lalu impor lagi.`
}

/** The toast after a save, and whether some rows were left out. */
type ImportOutcome = { created: number; failed: { saved?: true }[] }

/** Rows not saved at all; a row whose product was made without its opening stock is saved, with a note. */
const notSaved = (r: ImportOutcome) => r.failed.filter((f) => !f.saved).length

export function importToast(r: ImportOutcome): string {
  const n = notSaved(r)
  return n ? `${r.created} produk ditambahkan, ${n} baris tidak disimpan` : `${r.created} produk ditambahkan`
}

/** The heading of the result list: what was added, what was not saved, what was saved with a note. */
export function doneText(r: ImportOutcome): string {
  const n = notSaved(r)
  const noted = r.failed.length - n
  return [
    `${r.created} produk ditambahkan.`,
    n ? `${n} baris tidak disimpan.` : '',
    noted ? `${noted} produk tersimpan tanpa stok awal.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

const FIELD_NAMES: Record<string, string> = {
  name: 'Nama',
  sellingPrice: 'Harga jual',
  costPrice: 'Harga modal',
  sku: 'SKU',
  category: 'Kategori',
  unit: 'Satuan',
  barcode: 'Barcode',
  stock: 'Stok awal',
  size: 'Ukuran',
  color: 'Warna',
  packName: 'Satuan lain',
  packQty: 'Isi',
  packPrice: 'Harga satuan lain',
  tierMinQty: 'Min grosir',
  tierPrice: 'Harga grosir',
  expiresAt: 'Kedaluwarsa',
}

/** a6-16: the extras of one preview row in a short line ("Dus isi 24 Rp78.000 · Grosir mulai 12: Rp3.200"). */
export function extrasText(
  r: {
    pack?: { name: string; unitQty: number; price: number } | null
    tier?: { minQty: number; price: number } | null
    expiresAt?: string | null
  },
  rupiah: (n: number) => string,
): string {
  const parts = [
    r.pack ? `${r.pack.name} isi ${r.pack.unitQty.toLocaleString('id-ID')} ${rupiah(r.pack.price)}` : '',
    r.tier ? `Grosir mulai ${r.tier.minQty.toLocaleString('id-ID')}: ${rupiah(r.tier.price)}` : '',
    r.expiresAt ? `Kedaluwarsa ${r.expiresAt.split('-').reverse().join('/')}` : '',
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Tidak ada'
}

/** UMK-2177: one plain sentence each for the columns that were read and the ones that were ignored. */
export function columnLines(c: { read: { header: string; field: string }[]; ignored: string[] }): {
  read: string
  ignored?: string
} {
  const read = c.read.map((r) => (r.header === (FIELD_NAMES[r.field] ?? r.header) ? r.header : `${r.header} → ${FIELD_NAMES[r.field] ?? r.field}`))
  return {
    read: `Kolom yang dibaca: ${read.join(', ')}.`,
    ...(c.ignored.length ? { ignored: `Kolom yang diabaikan: ${c.ignored.join(', ')}.` } : {}),
  }
}
