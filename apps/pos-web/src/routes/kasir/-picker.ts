// UMK-2172 (design 64): the cashier picker gets a "Cari nama" field once the names no longer fit at a glance.

/** More names than this and the picker shows the search field. */
export const PICKER_SEARCH_AFTER = 6

/** The staff whose name holds every word typed, in any case; everyone for an empty search. */
export function filterStaff<T extends { name: string }>(staff: T[], q: string): T[] {
  const words = q.trim().toLocaleLowerCase('id-ID').split(/\s+/).filter(Boolean)
  if (words.length === 0) return staff
  return staff.filter((s) => {
    const name = s.name.toLocaleLowerCase('id-ID')
    return words.every((w) => name.includes(w))
  })
}
