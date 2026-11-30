import type { StoreHeaderData } from './-api'

/** What the printed receipt says about the store: its name and address, each only when the profile has them. */
export function storeHeaderLines(store: StoreHeaderData | null): { name: string; address: string } {
  return { name: store?.name?.trim() ?? '', address: store?.address?.trim() ?? '' }
}
