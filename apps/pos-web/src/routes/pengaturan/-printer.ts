// UMK-2385 design 78: the pure parts of Pengaturan > Printer. Printers live in the Android app of each device; these
// word them, check the editor and compare the app's version with the newest one.
import type { NativePrinter, PrinterKind } from '@/lib/native-printer'

export const KIND_LABEL: Record<PrinterKind, string> = {
  sunmi: 'Printer bawaan Sunmi',
  bluetooth: 'Bluetooth',
  lan: 'Jaringan (LAN)',
  usb: 'USB',
}

/** "Struk, laci kas, Tiket Dapur": what one printer prints. */
export function usedFor(p: Pick<NativePrinter, 'receipt' | 'drawer' | 'stations'>, stations: { id: string; name: string }[]): string {
  const parts: string[] = []
  if (p.receipt) parts.push('Struk')
  if (p.receipt && p.drawer) parts.push('laci kas')
  for (const id of p.stations) {
    const s = stations.find((x) => x.id === id)
    if (s) parts.push(`Tiket ${s.name}`)
  }
  return parts.length ? parts.join(', ') : 'Belum dipakai'
}

export function statusText(p: Pick<NativePrinter, 'connected'>): { label: string; color: 'success' | 'danger' | 'light' } {
  if (p.connected === true) return { label: 'Terhubung', color: 'success' }
  if (p.connected === false) return { label: 'Terputus', color: 'danger' }
  return { label: 'Belum dicek', color: 'light' }
}

export type PrinterForm = {
  name: string
  kind: PrinterKind | null
  address: string
  paper: 58 | 80
  receipt: boolean
  drawer: boolean
  stations: string[]
}

export const emptyPrinter = (): PrinterForm => ({ name: '', kind: null, address: '', paper: 58, receipt: true, drawer: false, stations: [] })

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}(:\d{1,5})?$/

/** The editor's messages, by field; empty when it can be saved. */
export function printerErrors(f: PrinterForm): Record<string, string> {
  const e: Record<string, string> = {}
  if (!f.kind) e.kind = 'Pilih printernya dulu.'
  if (f.kind === 'lan' && !IPV4.test(f.address.trim())) e.address = 'Isi alamat IP printer, contoh: 192.168.1.50'
  if (f.kind && f.kind !== 'lan' && !f.address) e.kind = 'Pilih printernya dulu.'
  if (!f.name.trim()) e.name = 'Isi nama printer, contoh: Printer Kasir'
  else if (f.name.trim().length > 40) e.name = 'Nama printer paling panjang 40 huruf.'
  if (!f.receipt && !f.stations.length) e.use = 'Pilih apa yang dicetak printer ini: struk, tiket dapur, atau keduanya.'
  return e
}

/** True when `latest` ("1.2.0") is newer than the app's `current` version; false when either is missing. */
export function isNewer(latest: string | null, current: string | null): boolean {
  if (!latest || !current) return false
  const a = latest.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const b = current.split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d > 0
  }
  return false
}
