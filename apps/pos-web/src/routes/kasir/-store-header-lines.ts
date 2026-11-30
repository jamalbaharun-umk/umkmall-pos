import type { StoreHeaderData } from './-api'

/** What the printed receipt says about the store: name, address and phone, each only when the profile has them. */
export function storeHeaderLines(store: StoreHeaderData | null): { name: string; address: string; phone: string } {
  return { name: store?.name?.trim() ?? '', address: store?.address?.trim() ?? '', phone: store?.phone?.trim() ?? '' }
}
