import { readMoney } from '../../../lib/money-input'

// UMK-2163 design 65: pure logic of the variant screens (options as chips, one row per size × colour, the draft kept
// on the device until the server took it).

/** pos-api's cap (variants.schemas.ts). */
export const MAX_VARIANTS = 100
const MAX_OPTIONS = 20

export type Combo = { key: string; size?: string; color?: string; label: string }

export const comboKey = (size?: string | null, color?: string | null) =>
  `${(size ?? '').toLowerCase()}|${(color ?? '').toLowerCase()}`

/** "Hitam · S": colour first, as the design lists them. */
export const comboLabel = (size?: string | null, color?: string | null) => [color, size].filter(Boolean).join(' · ')

/** Every combination, colours outer and sizes inner (the order pos-api answers). */
export function combos(sizes: string[], colors: string[]): Combo[] {
  const s = sizes.length ? sizes : [undefined]
  const c = colors.length ? colors : [undefined]
  return c.flatMap((color) =>
    s.map((size) => ({ key: comboKey(size, color), size, color, label: comboLabel(size, color) })),
  )
}

/** "Ukuran 4 × Warna 2 = 8 kombinasi"; the number always equals the rows and the products made. */
export function countLine(sizes: string[], colors: string[]): string {
  const parts = [sizes.length ? `Ukuran ${sizes.length}` : '', colors.length ? `Warna ${colors.length}` : ''].filter(Boolean)
  if (!parts.length) return 'Tambah ukuran atau warna dulu'
  return `${parts.join(' × ')} = ${combos(sizes, colors).length} kombinasi`
}

/** The list with `text` added as an option, or why it was not. */
export function addOption(list: string[], text: string, what: 'Ukuran' | 'Warna'): { list: string[] } | { error: string } {
  const t = text.trim().replace(/\s+/g, ' ')
  if (!t) return { error: `Ketik ${what.toLowerCase()} dulu` }
  if (t.length > 30) return { error: `${what} maksimal 30 huruf` }
  if (list.some((o) => o.toLowerCase() === t.toLowerCase())) return { error: `${t} sudah ada` }
  if (list.length >= MAX_OPTIONS) return { error: `Maksimal ${MAX_OPTIONS} pilihan ${what.toLowerCase()}` }
  return { list: [...list, t] }
}

export type Row = { price: string; stock: string }
export type Draft = {
  /** Chosen once per draft: sending it again after a lost answer returns the products already made. */
  id: string
  name: string
  categoryId: string
  cost: string
  sizes: string[]
  colors: string[]
  rows: Record<string, Row>
  step: 'options' | 'prices'
}

export const newDraft = (id: string, seed: Partial<Pick<Draft, 'name' | 'categoryId'>> & { price?: string } = {}): Draft => ({
  id,
  name: seed.name ?? '',
  categoryId: seed.categoryId ?? '',
  cost: '',
  sizes: [],
  colors: [],
  rows: seed.price ? { '*': { price: seed.price, stock: '' } } : {},
  step: 'options',
})

/** The row of a combination; a combination never typed takes the "Harga semua" value kept under `*`. */
export const rowOf = (draft: Draft, key: string): Row => draft.rows[key] ?? draft.rows['*'] ?? { price: '', stock: '' }

/** "Harga semua" or "Stok semua": every row, and the default of rows added later. */
export function fillAll(draft: Draft, field: keyof Row, value: string): Draft {
  const rows: Record<string, Row> = { '*': { ...rowOf(draft, '*'), [field]: value } }
  for (const c of combos(draft.sizes, draft.colors)) rows[c.key] = { ...rowOf(draft, c.key), [field]: value }
  return { ...draft, rows }
}

export type OptionErrors = Partial<Record<'name' | 'categoryId' | 'sizes' | 'cost', string>>

/** Step 1's checks before "Lanjut". */
export function optionErrors(d: Draft): OptionErrors {
  const e: OptionErrors = {}
  if (!d.name.trim()) e.name = 'Nama produk wajib diisi'
  if (!d.categoryId) e.categoryId = 'Pilih kategori'
  const n = combos(d.sizes, d.colors).length
  if (!d.sizes.length && !d.colors.length) e.sizes = 'Tambah minimal satu ukuran atau warna'
  else if (n > MAX_VARIANTS) e.sizes = `Maksimal ${MAX_VARIANTS} kombinasi; sekarang ${n}`
  const cost = readMoney(d.cost)
  if (!cost.ok) e.cost = cost.error
  return e
}

export type VariantBody = {
  id: string
  categoryId: string
  name: string
  costPrice?: number
  sizes: string[]
  colors: string[]
  variants: { size?: string; color?: string; sellingPrice: number; stock: number }[]
}

const stockOf = (text: string): number | null => {
  const t = text.trim().replace(/\./g, '')
  if (!t) return 0
  return /^\d{1,7}$/.test(t) ? Number(t) : null
}

/** The request for "Simpan semua", or the first row a price or stock is missing from. */
export function requestBody(d: Draft): { ok: true; body: VariantBody } | { ok: false; key: string; error: string } {
  const cost = readMoney(d.cost)
  const variants: VariantBody['variants'] = []
  for (const c of combos(d.sizes, d.colors)) {
    const row = rowOf(d, c.key)
    const price = readMoney(row.price)
    if (!price.ok) return { ok: false, key: c.key, error: `${c.label}: ${price.error}` }
    if (price.value <= 0) return { ok: false, key: c.key, error: `${c.label}: isi harga jual` }
    if (cost.ok && cost.value > price.value)
      return { ok: false, key: c.key, error: `${c.label}: harga jual di bawah harga modal` }
    const stock = stockOf(row.stock)
    if (stock === null) return { ok: false, key: c.key, error: `${c.label}: stok harus angka bulat` }
    variants.push({
      ...(c.size !== undefined && { size: c.size }),
      ...(c.color !== undefined && { color: c.color }),
      sellingPrice: price.value,
      stock,
    })
  }
  return {
    ok: true,
    body: {
      id: d.id,
      categoryId: d.categoryId,
      name: d.name.trim(),
      ...(cost.ok && cost.value > 0 && { costPrice: cost.value }),
      sizes: d.sizes,
      colors: d.colors,
      variants,
    },
  }
}

/**
 * Combinations "Tambah ukuran atau warna" must not make: the live ones, and every one of the saved options (a variant
 * the owner deleted stays deleted; pos-api asks only for combinations with a new size or colour).
 */
export function takenKeys(group: { sizes: string[]; colors: string[]; variants: { size: string | null; color: string | null }[] }) {
  return new Set([
    ...group.variants.map((v) => comboKey(v.size, v.color)),
    ...combos(group.sizes, group.colors).map((c) => c.key),
  ])
}

// ---------- the draft on this device ----------

const DRAFT_KEY = 'pos.variant-draft'

export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const d = JSON.parse(raw) as Draft
    return typeof d?.id === 'string' && Array.isArray(d.sizes) && Array.isArray(d.colors) ? d : null
  } catch {
    return null
  }
}

export function saveDraft(d: Draft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(d))
  } catch {
    // Private mode or full storage: the form still works, only the draft is not kept.
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY)
  } catch {
    // Nothing kept, nothing to clear.
  }
}

// ---------- the till ----------

export type Pickable = { id: string; stock: number | null; lowStockThreshold: number; variantSize?: string | null; variantColor?: string | null }

/** A variant can be sold when it is in the till's list and not out of stock (a service or non-stock always). */
export const sellable = (p: Pickable | undefined) => !!p && (p.stock === null || p.stock > 0)

/**
 * Whether an option chip can be tapped: some variant with it (and with the other option already chosen) sells.
 * `byKey` holds the till's variants of the group by combination key.
 */
export function optionOpen(
  byKey: Map<string, Pickable>,
  axis: 'size' | 'color',
  value: string,
  other: string | undefined,
  others: string[],
): boolean {
  const candidates = other !== undefined ? [other] : others.length ? others : [undefined]
  return candidates.some((o) =>
    sellable(byKey.get(axis === 'size' ? comboKey(value, o) : comboKey(o, value))),
  )
}
