import type { StoreHeaderData } from './-api'
import { receiptFooterText as footerOf, storeLines } from '../../lib/receipt-header'

/** F9-08: the receipt's last line: the store's own words, else "Terima kasih, sampai jumpa lagi". */
export const receiptFooterText = (store: StoreHeaderData | null) => footerOf(store)

/**
 * F9-08: how the receipt is laid out for the store's paper. The width on screen previews the paper; in print the
 * article is the paper's width and the page has no margin, so a 58 mm printer does not cut the right edge.
 */
export function receiptPaper(store: StoreHeaderData | null): { mm: 58 | 80; className: string } {
  return store?.receiptPaperWidth === 80
    ? { mm: 80, className: 'max-w-[380px] print:w-[80mm] print:text-[13px]' }
    : { mm: 58, className: 'max-w-[280px] print:w-[58mm] print:text-[11px]' }
}

/** What the printed receipt says about the store: the name in capitals, address and phone, each only when set. */
export function storeHeaderLines(store: StoreHeaderData | null): { name: string; address: string; phone: string } {
  return storeLines(store)
}

/**
 * The store fields a receipt reads, from `GET /store/profile`. Every field the receipt uses is carried: the footer and
 * paper width were once dropped here, so the receipt always said "Terima kasih" on 58 mm (F9-08 follow-up).
 */
export function storeHeaderOf(p: Partial<Record<keyof StoreHeaderData, unknown>>): StoreHeaderData {
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  return {
    name: str(p.name),
    address: str(p.address),
    phone: str(p.phone),
    receiptFooter: str(p.receiptFooter),
    receiptPaperWidth: p.receiptPaperWidth === 80 ? 80 : 58,
    hasLogo: Boolean(p.hasLogo),
  }
}
