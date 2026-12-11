// UMK-2385 design 75, screens 1 and 2: a product's menu choices ("Level manis", "Tambahan") and the editor of one
// group. Groups are shared: one "Level pedas" can sit on every noodle. pos-api checks every rule again (422 per field).
import { formatMoneyInput, readMoney } from '../../../lib/money-input'

export const MAX_GROUPS_PER_PRODUCT = 5
export const MAX_OPTIONS_PER_GROUP = 10

/** An option as `GET /catalog/option-groups` answers it. `productId`/`productQty` are an ingredient it uses. */
export type GroupOption = {
  id: string
  name: string
  price: number
  isActive: boolean
  productId?: string | null
  productQty?: number
}
export type OptionGroup = { id: string; name: string; minSelect: number; maxSelect: number; options: GroupOption[] }
export type OptionGroups = { groups: OptionGroup[]; products: Record<string, string[]> }

/** "Pilih 1, wajib", "Pilih 0 sampai 3", "Pilih 2 sampai 3, wajib". */
export function groupRule(g: Pick<OptionGroup, 'minSelect' | 'maxSelect'>): string {
  if (g.minSelect === g.maxSelect) return `Pilih ${g.maxSelect}${g.minSelect > 0 ? ', wajib' : ''}`
  return `Pilih ${g.minSelect} sampai ${g.maxSelect}${g.minSelect > 0 ? ', wajib' : ''}`
}

export const optionCountText = (g: OptionGroup) => `${g.options.length} pilihan`

/** A product's groups in its own order. */
export const groupsOfProduct = (all: OptionGroups, productId: string): OptionGroup[] =>
  (all.products[productId] ?? []).flatMap((id) => all.groups.filter((g) => g.id === id))

/** Other products that use the same group: editing it changes them too. */
export const otherUsers = (all: OptionGroups, groupId: string, productId: string) =>
  Object.entries(all.products).filter(([p, ids]) => p !== productId && ids.includes(groupId)).length

/** Groups the store already has that this product does not use yet, to attach in one tap. */
export const attachable = (all: OptionGroups, productId: string) => {
  const mine = new Set(all.products[productId] ?? [])
  return all.groups.filter((g) => !mine.has(g.id))
}

export type OptionRow = { key: string; id?: string; name: string; price: string; soldOut: boolean; productId?: string | null; productQty?: number }
export type GroupForm = { name: string; required: boolean; max: string; options: OptionRow[] }

let seq = 0
const rowKey = () => `n${++seq}`
export const newOptionRow = (): OptionRow => ({ key: rowKey(), name: '', price: '', soldOut: false })

export const emptyGroupForm = (): GroupForm => ({ name: '', required: false, max: '1', options: [newOptionRow(), newOptionRow()] })

export function formOf(g: OptionGroup): GroupForm {
  return {
    name: g.name,
    required: g.minSelect > 0,
    max: String(g.maxSelect),
    options: g.options.map((o) => ({
      key: o.id,
      id: o.id,
      name: o.name,
      price: o.price ? formatMoneyInput(String(o.price)) : '',
      soldOut: !o.isActive,
      productId: o.productId ?? null,
      productQty: o.productQty,
    })),
  }
}

export type GroupInput = {
  name: string
  minSelect: number
  maxSelect: number
  options: { id?: string; name: string; price: number; isActive: boolean; productId?: string | null; productQty?: number }[]
}

/**
 * The body for `POST`/`PATCH /catalog/option-groups`, or the first problems by field. Empty option rows are dropped
 * (a row the owner added and left blank). "Wajib dipilih" means at least one choice; a required group with a higher
 * limit still asks for one, the cashier may add more.
 */
export function groupInput(f: GroupForm): { ok: true; input: GroupInput } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  const name = f.name.trim()
  if (!name) errors.name = 'Isi nama grup, contoh: Level manis'
  const rows = f.options.filter((o) => o.name.trim() || o.price.trim())
  const options: GroupInput['options'] = []
  const seen = new Set<string>()
  rows.forEach((o, i) => {
    const n = o.name.trim()
    const price = readMoney(o.price)
    if (!n) errors[`options.${i}.name`] ??= 'Isi nama pilihan'
    else if (seen.has(n.toLowerCase())) errors[`options.${i}.name`] ??= 'Nama pilihan tidak boleh sama'
    seen.add(n.toLowerCase())
    if (!price.ok) errors[`options.${i}.price`] ??= price.error
    options.push({
      ...(o.id ? { id: o.id } : {}),
      name: n,
      price: price.ok ? price.value : 0,
      isActive: !o.soldOut,
      ...(o.productId ? { productId: o.productId, productQty: o.productQty ?? 1 } : {}),
    })
  })
  if (rows.length === 0) errors.options = 'Tambah minimal satu pilihan'
  if (rows.length > MAX_OPTIONS_PER_GROUP) errors.options = `Maksimal ${MAX_OPTIONS_PER_GROUP} pilihan dalam satu grup`
  const max = Number(f.max.trim())
  if (!/^\d+$/.test(f.max.trim()) || max < 1) errors.max = 'Isi angka 1 atau lebih'
  else if (rows.length > 0 && max > rows.length) errors.max = `Paling banyak ${rows.length}, sesuai jumlah pilihan`
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, input: { name, minSelect: f.required ? 1 : 0, maxSelect: max, options } }
}

/** The row's index in the form for an error key of the kept rows ("options.1.name" counts non-empty rows only). */
export function rowErrors(f: GroupForm, errors: Record<string, string>): Record<string, { name?: string; price?: string }> {
  const out: Record<string, { name?: string; price?: string }> = {}
  f.options
    .filter((o) => o.name.trim() || o.price.trim())
    .forEach((o, i) => {
      const name = errors[`options.${i}.name`]
      const price = errors[`options.${i}.price`]
      if (name || price) out[o.key] = { name, price }
    })
  return out
}
