// UMK-2385 design 78: the bridge to the Android app's printers (apps/pos-android). Inside the app the page finds
// `window.TokolioPrinter`; in any other browser it is missing and the page prints through the browser's dialog. The
// app keeps the printers of its own device (they are hardware, not store data) and only sends lines it is given:
// which printer gets which slip is decided here. Every call takes and answers JSON strings (Android's
// JavascriptInterface); a print answers later through the `tokolio-print` window event.
import type { SlipLine } from './slip'

export type PrinterKind = 'sunmi' | 'bluetooth' | 'lan' | 'usb'
/** A printer the owner set up on this device. `connected` is what the last print or check found; null before any. */
export type NativePrinter = {
  id: string
  name: string
  kind: PrinterKind
  address: string
  paper: 58 | 80
  receipt: boolean
  drawer: boolean
  stations: string[]
  connected: boolean | null
}
export type FoundPrinter = { kind: PrinterKind; address: string; name: string }
export type PrintJob = { printerId: string; lines: SlipLine[]; drawer?: boolean }
export type PrintError = 'offline' | 'no_paper' | 'busy' | 'unknown_printer' | 'failed' | 'timeout' | 'no_app'
export type PrintResult = { ok: true } | { ok: false; error: PrintError }

type Bridge = {
  info(): string
  discover(kind: string): string
  save(printer: string): string
  remove(id: string): void
  print(job: string): string
}

declare global {
  interface Window {
    TokolioPrinter?: Bridge
  }
}

const bridge = (): Bridge | null => (typeof window !== 'undefined' && window.TokolioPrinter) || null

/** True inside the Android app. */
export const inApp = (): boolean => bridge() !== null

const KINDS: PrinterKind[] = ['sunmi', 'bluetooth', 'lan', 'usb']

function parse(json: string): unknown {
  try {
    return JSON.parse(json)
  } catch {
    return null
  }
}

/** Keeps only well-formed printers from the app's answer: a broken entry is dropped, never shown half. */
export function printersOf(raw: unknown): NativePrinter[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((p): NativePrinter[] => {
    if (!p || typeof p !== 'object') return []
    const o = p as Record<string, unknown>
    if (typeof o.id !== 'string' || typeof o.name !== 'string' || !KINDS.includes(o.kind as PrinterKind)) return []
    return [
      {
        id: o.id,
        name: o.name,
        kind: o.kind as PrinterKind,
        address: typeof o.address === 'string' ? o.address : '',
        paper: o.paper === 80 ? 80 : 58,
        receipt: o.receipt === true,
        drawer: o.drawer === true,
        stations: Array.isArray(o.stations) ? o.stations.filter((s): s is string => typeof s === 'string') : [],
        connected: typeof o.connected === 'boolean' ? o.connected : null,
      },
    ]
  })
}

/** The app's version and printers; null outside the app or when it answers nonsense. */
export function appInfo(): { version: string; printers: NativePrinter[] } | null {
  const b = bridge()
  if (!b) return null
  const o = parse(b.info()) as { version?: unknown; printers?: unknown } | null
  if (!o) return null
  return { version: typeof o.version === 'string' ? o.version : '', printers: printersOf(o.printers) }
}

/** What the app found nearby. `needsPermission`: Android asked the person for Bluetooth access; search again after. */
export function discover(kind: PrinterKind): { found: FoundPrinter[]; needsPermission: boolean } {
  const b = bridge()
  const o = b ? (parse(b.discover(kind)) as { found?: unknown; needsPermission?: unknown } | null) : null
  const found = Array.isArray(o?.found)
    ? o.found.flatMap((f): FoundPrinter[] => {
        const r = f as Record<string, unknown>
        return typeof r?.address === 'string' && typeof r.name === 'string' && KINDS.includes(r.kind as PrinterKind)
          ? [{ kind: r.kind as PrinterKind, address: r.address, name: r.name }]
          : []
      })
    : []
  return { found, needsPermission: o?.needsPermission === true }
}

/** Saves a printer on this device; answers it with its id (a new printer gets one). */
export function savePrinter(p: Omit<NativePrinter, 'id' | 'connected'> & { id?: string }): NativePrinter | null {
  const b = bridge()
  if (!b) return null
  return printersOf([parse(b.save(JSON.stringify(p)))])[0] ?? null
}

export function removePrinter(id: string) {
  bridge()?.remove(id)
}

const PRINT_EVENT = 'tokolio-print'
const PRINT_TIMEOUT_MS = 20_000
const ERRORS: PrintError[] = ['offline', 'no_paper', 'busy', 'unknown_printer', 'failed']

/** Sends one slip; resolves when the app says it printed or failed, or after 20 seconds without a word. */
export function printSlip(job: PrintJob, timeoutMs = PRINT_TIMEOUT_MS): Promise<PrintResult> {
  const b = bridge()
  if (!b) return Promise.resolve({ ok: false, error: 'no_app' })
  return new Promise((resolve) => {
    let jobId = ''
    const done = (r: PrintResult) => {
      window.removeEventListener(PRINT_EVENT, on)
      clearTimeout(timer)
      resolve(r)
    }
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ jobId?: unknown; ok?: unknown; error?: unknown }>).detail
      if (!d || d.jobId !== jobId) return
      done(d.ok === true ? { ok: true } : { ok: false, error: ERRORS.includes(d.error as PrintError) ? (d.error as PrintError) : 'failed' })
    }
    const timer = setTimeout(() => done({ ok: false, error: 'timeout' }), timeoutMs)
    window.addEventListener(PRINT_EVENT, on)
    jobId = b.print(JSON.stringify(job))
  })
}

/** The printers that print receipts. */
export const receiptPrinters = (ps: NativePrinter[]) => ps.filter((p) => p.receipt)

/**
 * The printers of one kitchen station. A station with no printer of its own prints on the receipt printers, so a
 * warung with one printer still gets its tickets.
 */
export function stationPrinters(ps: NativePrinter[], stationId: string): NativePrinter[] {
  const own = ps.filter((p) => p.stations.includes(stationId))
  return own.length ? own : receiptPrinters(ps)
}

/** The words for a failed print, with the printer's name: what happened and what to do. */
export function printErrorText(name: string, error: PrintError): string {
  switch (error) {
    case 'no_paper':
      return `${name} kehabisan kertas. Isi kertas, lalu cetak ulang.`
    case 'busy':
      return `${name} sedang mencetak. Tunggu sebentar, lalu cetak ulang.`
    case 'unknown_printer':
      return `${name} tidak ada lagi di perangkat ini. Atur ulang di Pengaturan, Printer.`
    default:
      return `${name} belum menjawab. Nyalakan printer, dekatkan, lalu cetak ulang.`
  }
}
