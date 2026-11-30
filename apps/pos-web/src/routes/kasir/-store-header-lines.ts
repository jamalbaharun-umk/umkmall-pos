import type { StoreHeaderData } from './-api'

/** What the printed receipt says about the store: name, address and phone, each only when the profile has them. */
/** F9-08: the receipt's last line: the store's own words, else "Terima kasih". */
export const receiptFooterText = (store: StoreHeaderData | null) => store?.receiptFooter?.trim() || 'Terima kasih'

export function storeHeaderLines(store: StoreHeaderData | null): { name: string; address: string; phone: string } {
  return { name: store?.name?.trim() ?? '', address: store?.address?.trim() ?? '', phone: store?.phone?.trim() ?? '' }
}
