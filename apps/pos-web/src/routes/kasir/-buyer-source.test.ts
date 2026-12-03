import { describe, expect, it } from 'vitest'
import { BUYER_SOURCE_LABEL, BUYER_SOURCES, rowChosen, ROW_EMPTY, sourceToSend, toggleSource } from './-buyer-source'

describe('Pembeli tahu dari (V3-08, design 68)', () => {
  it('offers the six sources in the design order', () => {
    expect(BUYER_SOURCES.map((s) => BUYER_SOURCE_LABEL[s])).toEqual([
      'Lewat toko',
      'Instagram',
      'WhatsApp',
      'TikTok',
      'Marketplace',
      'Lainnya',
    ])
    expect(ROW_EMPTY).toBe('Pembeli tahu dari (boleh dilewati)')
    expect(rowChosen('instagram')).toBe('Pembeli tahu dari: Instagram')
  })

  it('takes a choice back when it is tapped again', () => {
    expect(toggleSource(null, 'tiktok')).toBe('tiktok')
    expect(toggleSource('tiktok', 'tiktok')).toBeNull()
    expect(toggleSource('tiktok', 'whatsapp')).toBe('whatsapp')
  })

  it('sends a source only while the store asks for it', () => {
    expect(sourceToSend(false, 'instagram')).toBeUndefined()
    expect(sourceToSend(true, null)).toBeUndefined()
    expect(sourceToSend(true, 'instagram')).toBe('instagram')
  })
})
