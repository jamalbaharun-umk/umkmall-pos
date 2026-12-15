import { describe, expect, it } from 'vitest'
import { catalogUrl, qrSvg, shareText, shownUrl } from './-katalog'

describe('katalog online settings (G2b)', () => {
  it('builds the address, its short form and the share text', () => {
    const url = catalogUrl('https://app.tokolio.com/', 'sari-makmur')
    expect(url).toBe('https://app.tokolio.com/k/sari-makmur')
    expect(shownUrl(url)).toBe('app.tokolio.com/k/sari-makmur')
    expect(shareText(url)).toContain(url)
  })

  it('draws a QR as SVG with a white quiet zone', () => {
    const svg = qrSvg('https://app.tokolio.com/k/sari-makmur')
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(svg).toContain('fill="white"')
    expect(svg).toMatch(/d="M\d/)
  })
})
