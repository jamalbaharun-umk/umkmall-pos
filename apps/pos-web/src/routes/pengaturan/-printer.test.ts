import { describe, expect, it } from 'vitest'
import { emptyPrinter, isNewer, printerErrors, statusText, usedFor } from './-printer'

describe('Pengaturan > Printer', () => {
  it('names what a printer prints', () => {
    const stations = [{ id: 'd', name: 'Dapur' }]
    expect(usedFor({ receipt: true, drawer: true, stations: ['d'] }, stations)).toBe('Struk, laci kas, Tiket Dapur')
    expect(usedFor({ receipt: false, drawer: true, stations: [] }, stations)).toBe('Belum dipakai')
  })

  it('says the status with a word', () => {
    expect(statusText({ connected: false })).toEqual({ label: 'Terputus', color: 'danger' })
    expect(statusText({ connected: null }).label).toBe('Belum dicek')
  })

  it('asks for a printer, a name, an IP for LAN and something to print', () => {
    expect(printerErrors(emptyPrinter())).toMatchObject({ kind: 'Pilih printernya dulu.', name: expect.any(String) })
    const lan = { ...emptyPrinter(), kind: 'lan' as const, name: 'Printer Dapur', address: '192.168.1.300' }
    expect(printerErrors(lan).address).toMatch(/alamat IP/)
    expect(printerErrors({ ...lan, address: '192.168.1.50:9100' })).toEqual({})
    expect(printerErrors({ ...lan, address: '192.168.1.50', receipt: false }).use).toMatch(/struk, tiket dapur/)
  })

  it('compares versions part by part', () => {
    expect(isNewer('1.10.0', '1.9.3')).toBe(true)
    expect(isNewer('1.0', '1.0.0')).toBe(false)
    expect(isNewer(null, '1.0.0')).toBe(false)
  })
})
