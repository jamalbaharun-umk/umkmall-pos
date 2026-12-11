// UMK-2385 design 77: Pengaturan > Tiket dapur, the parts tested apart. A category goes to at most one station; one
// without a station prints on no ticket, and the page names those so the owner sees what is left out.
import type { KitchenStation, KitchenStations, StationCategory } from './-restaurant-api'

export const MAX_STATIONS = 10
export const MAX_STATION_NAME = 30

export type CategoryChoice = StationCategory & { takenBy: string | null }

/** Every live category once, by name, with the other station that already holds it (null when free or this one's). */
export function categoryChoices(all: KitchenStations, stationId: string | null): CategoryChoice[] {
  const out = new Map<string, CategoryChoice>()
  for (const st of all.stations)
    for (const c of st.categories) out.set(c.id, { ...c, takenBy: st.id === stationId ? null : st.name })
  for (const c of all.unroutedCategories) out.set(c.id, { ...c, takenBy: null })
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'id'))
}

/** "Makanan, Lauk" or "Belum ada kategori". */
export const categoriesText = (st: KitchenStation) =>
  st.categories.length ? st.categories.map((c) => c.name).join(', ') : 'Belum ada kategori'

/** The form's own checks, worded like pos-api's; pos-api checks again (unique name, a category in one station). */
export function stationErrors(name: string, taken: string[]): Record<string, string> {
  const n = name.trim()
  const out: Record<string, string> = {}
  if (!n) out.name = 'Nama station wajib diisi'
  else if (n.length > MAX_STATION_NAME) out.name = `Maksimal ${MAX_STATION_NAME} karakter`
  else if (taken.some((t) => t.trim().toLocaleLowerCase('id') === n.toLocaleLowerCase('id'))) out.name = 'Nama station sudah dipakai'
  return out
}

/** "Kategori Snack dan Sambal belum masuk station, jadi tidak tercetak di tiket mana pun." */
export function unroutedText(cats: StationCategory[]): string | null {
  if (!cats.length) return null
  const names = cats.map((c) => c.name)
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} dan ${names[names.length - 1]}`
  return `Kategori ${list} belum masuk station, jadi tidak tercetak di tiket mana pun.`
}
