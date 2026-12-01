import type { Store } from '../../lib/outbox'
import type { RecipeDraft } from './-recipe'

// R9 a7-05: a recipe saved without signal is not lost. The form is kept on this phone (per signed-in actor, per
// recipe) and sent by itself when the signal is back; the next open of the same form restores it. pos-api checks
// every rule again, so a kept draft is only ever the owner's own unsent input.

export const RECIPE_DRAFT_KEY = 'pos.recipe-draft.v1'

/** The kept form of one recipe ('new' for "Resep baru") and when it was kept. */
type Kept = { draft: RecipeDraft; savedAt: string }

const isLine = (l: unknown): boolean => {
  const x = l as Record<string, unknown>
  return !!x && typeof x.key === 'string' && (x.kind === 'ingredient' || x.kind === 'sub_recipe') && typeof x.refId === 'string' && typeof x.quantity === 'string' && typeof x.wastePercent === 'string'
}

function isDraft(d: unknown): d is RecipeDraft {
  const x = d as Record<string, unknown>
  return (
    !!x &&
    ['productId', 'yieldQty', 'yieldUnit', 'laborCost', 'note'].every((k) => typeof x[k] === 'string') &&
    Array.isArray(x.lines) &&
    x.lines.every(isLine)
  )
}

function readAll(store: Store | null): Record<string, Kept> {
  try {
    const raw = JSON.parse(store?.getItem(RECIPE_DRAFT_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(
      Object.entries(raw as Record<string, Kept>).filter(([, v]) => !!v && typeof v.savedAt === 'string' && isDraft(v.draft)),
    )
  } catch {
    return {}
  }
}

function writeAll(store: Store | null, all: Record<string, Kept>): boolean {
  try {
    store?.setItem(RECIPE_DRAFT_KEY, JSON.stringify(all))
    return !!store
  } catch {
    return false
  }
}

/** Keeps the form of `recipeKey`; false when the phone cannot keep it (no storage, storage full). */
export const keepDraft = (store: Store | null, recipeKey: string, draft: RecipeDraft, now = new Date()): boolean =>
  writeAll(store, { ...readAll(store), [recipeKey]: { draft, savedAt: now.toISOString() } })

/** The kept form of `recipeKey`, or null. */
export const keptDraft = (store: Store | null, recipeKey: string): Kept | null => readAll(store)[recipeKey] ?? null

/** Forgets the kept form of `recipeKey` (it was sent, or the owner cancelled). */
export function dropDraft(store: Store | null, recipeKey: string) {
  const all = readAll(store)
  if (!(recipeKey in all)) return
  delete all[recipeKey]
  writeAll(store, all)
}

export const KEPT_TEXT = 'Belum ada sinyal. Resep disimpan di HP ini dan dikirim sendiri saat sinyal kembali.'
export const RESTORED_TEXT = 'Isian resep yang belum terkirim dipulihkan dari HP ini. Tekan Simpan resep untuk mengirimnya.'
