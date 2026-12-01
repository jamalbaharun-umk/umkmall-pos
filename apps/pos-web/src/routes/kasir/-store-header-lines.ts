import type { StoreHeaderData } from './-api'

/** What the printed receipt says about the store: name, address and phone, each only when the profile has them. */
/** F9-08: the receipt's last line: the store's own words, else "Terima kasih". */
export const receiptFooterText = (store: StoreHeaderData | null) => store?.receiptFooter?.trim() || 'Terima kasih'

/**
 * F9-08: how the receipt is laid out for the store's paper. The width on screen previews the paper; in print the
 * article is the paper's width and the page has no margin, so a 58 mm printer does not cut the right edge.
 */
export function receiptPaper(store: StoreHeaderData | null): { mm: 58 | 80; className: string } {
  return store?.receiptPaperWidth === 80
    ? { mm: 80, className: 'max-w-[380px] print:w-[80mm] print:text-[13px]' }
    : { mm: 58, className: 'max-w-[280px] print:w-[58mm] print:text-[11px]' }
}

export function storeHeaderLines(store: StoreHeaderData | null): { name: string; address: string; phone: string } {
  return { name: store?.name?.trim() ?? '', address: store?.address?.trim() ?? '', phone: store?.phone?.trim() ?? '' }
}

/**
 * The store part of a receipt, from `GET /store/profile`: every field the printed receipt reads, footer and paper width
 * included (a field dropped here prints the default). Only known values are kept.
 */
export function receiptStoreOf(profile: Partial<StoreHeaderData> | null): StoreHeaderData | null {
  if (!profile) return null
  const footer = typeof profile.receiptFooter === 'string' ? profile.receiptFooter : null
  return {
    name: typeof profile.name === 'string' ? profile.name : null,
    address: typeof profile.address === 'string' ? profile.address : null,
    phone: typeof profile.phone === 'string' ? profile.phone : null,
    receiptFooter: footer,
    receiptPaperWidth: profile.receiptPaperWidth === 80 ? 80 : 58,
    hasLogo: Boolean(profile.hasLogo),
  }
}
