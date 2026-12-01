// The top and bottom of every receipt (owner request 1 Dec 2026), printed and on WhatsApp alike: the store's name in
// capitals, its address and phone, the date and time, then the receipt number and who sold. Pure: tested on its own.

export type ReceiptStore = {
  name?: string | null
  address?: string | null
  phone?: string | null
  /** The store's own last line (Pengaturan, Profil toko); empty means the default below. */
  receiptFooter?: string | null
}

export const DEFAULT_RECEIPT_FOOTER = 'Terima kasih, sampai jumpa lagi'

/** "12/10/2040 15.05" in the store's time zone (Asia/Jakarta unless told). */
export function receiptDateTime(iso: string, timeZone = 'Asia/Jakarta'): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(new Date(iso))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}.${get('minute')}`
}

/** The store block, each line only when the profile has it: never a placeholder name. */
export function storeLines(store: ReceiptStore | null): { name: string; address: string; phone: string } {
  return {
    name: (store?.name ?? '').trim().toLocaleUpperCase('id-ID'),
    address: (store?.address ?? '').trim(),
    phone: (store?.phone ?? '').trim(),
  }
}

/** "No. 4 · Kasir: Rina": the receipt number and who sold, the line under the date. */
export function saleLine(number: number | string, cashier?: string | null): string {
  const who = (cashier ?? '').trim()
  return who ? `No. ${number} · Kasir: ${who}` : `No. ${number}`
}

/** The receipt's last line: the store's own words, else the default. */
export function receiptFooterText(store: ReceiptStore | null): string {
  return store?.receiptFooter?.trim() || DEFAULT_RECEIPT_FOOTER
}

/** The whole header as text lines (WhatsApp; the printed receipt lays the same parts out itself). */
export function receiptHeaderLines(
  store: ReceiptStore | null,
  sale: { number: number | string; cashier?: string | null },
  at: string,
  timeZone?: string,
): string[] {
  const { name, address, phone } = storeLines(store)
  return [
    ...(name ? [name] : []),
    ...(address ? [address] : []),
    ...(phone ? [`Telp. ${phone}`] : []),
    receiptDateTime(at, timeZone),
    saleLine(sale.number, sale.cashier),
  ]
}
