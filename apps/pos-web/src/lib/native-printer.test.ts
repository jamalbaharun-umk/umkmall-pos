import { afterEach, describe, expect, it, vi } from 'vitest'
import { appInfo, printErrorText, printersOf, printSlip, receiptPrinters, stationPrinters, type NativePrinter } from './native-printer'

const printer = (o: Partial<NativePrinter>): NativePrinter => ({
  id: 'p1',
  name: 'Printer Kasir',
  kind: 'sunmi',
  address: 'builtin',
  paper: 58,
  receipt: true,
  drawer: true,
  stations: [],
  connected: true,
  ...o,
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('native printer bridge', () => {
  it('keeps only well-formed printers from the app', () => {
    expect(printersOf([{ id: 'a', name: 'A', kind: 'lan', paper: 80, stations: ['s', 3] }, { id: 'b', kind: 'fax' }, null])).toEqual([
      { id: 'a', name: 'A', kind: 'lan', address: '', paper: 80, receipt: false, drawer: false, stations: ['s'], connected: null },
    ])
    expect(printersOf('nope')).toEqual([])
  })

  it('is absent outside the app', () => {
    expect(appInfo()).toBeNull()
  })

  it('sends a station ticket to its own printer, else to the receipt printers', () => {
    const kasir = printer({})
    const bar = printer({ id: 'p2', name: 'Printer Bar', receipt: false, drawer: false, stations: ['bar'] })
    expect(stationPrinters([kasir, bar], 'bar')).toEqual([bar])
    expect(stationPrinters([kasir, bar], 'dapur')).toEqual([kasir])
    expect(receiptPrinters([kasir, bar])).toEqual([kasir])
  })

  it('resolves a print when the app reports its job, and times out without a word', async () => {
    const listeners: ((e: Event) => void)[] = []
    const fakeWindow = {
      TokolioPrinter: { print: () => 'job-1' },
      addEventListener: (_: string, f: (e: Event) => void) => listeners.push(f),
      removeEventListener: () => {},
    }
    vi.stubGlobal('window', fakeWindow)
    const pending = printSlip({ printerId: 'p1', lines: [{ t: 'x' }] })
    listeners[0]({ detail: { jobId: 'other', ok: true } } as unknown as Event)
    listeners[0]({ detail: { jobId: 'job-1', ok: false, error: 'no_paper' } } as unknown as Event)
    await expect(pending).resolves.toEqual({ ok: false, error: 'no_paper' })

    vi.useFakeTimers()
    const silent = printSlip({ printerId: 'p1', lines: [] }, 1000)
    vi.advanceTimersByTime(1000)
    await expect(silent).resolves.toEqual({ ok: false, error: 'timeout' })
  })

  it('words a failed print with the printer and the next step', () => {
    expect(printErrorText('Printer Bar', 'offline')).toBe('Printer Bar belum menjawab. Nyalakan printer, dekatkan, lalu cetak ulang.')
    expect(printErrorText('Printer Bar', 'no_paper')).toMatch(/kehabisan kertas/)
  })
})
