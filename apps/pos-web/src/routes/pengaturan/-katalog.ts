import { qrMatrix, qrPath, QUIET_ZONE } from '../kasir/-qr'

// G2b "Katalog online" (design 88b): the page address and the printable QR, pure.

/** The public address of a store's catalogue on this site. */
export const catalogUrl = (origin: string, slug: string) => `${origin.replace(/\/$/, '')}/k/${slug}`

/** The address without "https://", as shown and printed. */
export const shownUrl = (url: string) => url.replace(/^https?:\/\//, '')

/** The share message for WhatsApp (status, groups, customers). */
export const shareText = (storeUrl: string) => `Pesan barang kami lewat katalog ini, lalu kirim lewat WhatsApp: ${storeUrl}`

/** A printable SVG of the address's QR (black on white, the colours a scanner needs). */
export function qrSvg(url: string): string {
  const m = qrMatrix(url)
  const size = m.length + QUIET_ZONE * 2
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 10}" height="${size * 10}">` +
    `<rect width="${size}" height="${size}" fill="white"/>` +
    `<path transform="translate(${QUIET_ZONE} ${QUIET_ZONE})" fill="black" d="${qrPath(m)}"/></svg>`
  )
}
