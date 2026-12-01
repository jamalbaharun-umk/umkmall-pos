// UMK-2155: wording of the held carts, kept pure so it is tested without a screen.

/** "Keranjang 3 · 14.05": the hold's number and the store's time (Jakarta) it was put aside. */
export function holdLabel(number: number, createdAt: string): string {
  const t = new Date(createdAt)
  if (Number.isNaN(t.getTime())) return `Keranjang ${number}`
  const hm = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' })
    .format(t)
    .replace(':', '.')
  return `Keranjang ${number} · ${hm}`
}

/** What the cashier is told after a held cart was opened: lines of products that are not sold any more were left out. */
export function openedNotice(number: number, kept: number, asked: number): string {
  const dropped = asked - kept
  return dropped > 0
    ? `Keranjang ${number} dibuka. ${dropped} barang tidak dijual lagi dan tidak ikut dibuka.`
    : `Keranjang ${number} dibuka.`
}

/**
 * The key of one tap on "Tahan keranjang": the same cart tapped again after a lost answer keeps its key (so pos-api
 * makes one hold); a changed cart gets a new one.
 */
export function holdTapFor(
  previous: { sig: string; key: string } | null,
  body: unknown,
): { sig: string; key: string } {
  const sig = JSON.stringify(body)
  return previous?.sig === sig ? previous : { sig, key: crypto.randomUUID() }
}

/** "Mi goreng dan 2 lainnya · sekitar Rp15.000": what tells one held cart from another. */
export function holdContents(firstItem: string | null, itemCount: number, estimatedTotal: number): string {
  const rp = `Rp${estimatedTotal.toLocaleString('id-ID')}`
  if (!firstItem) return `${itemCount} barang · sekitar ${rp}`
  return `${firstItem}${itemCount > 1 ? ` dan ${itemCount - 1} lainnya` : ''} · sekitar ${rp}`
}
