import { describe, expect, it } from 'vitest'
import { joinSpoken, stateOfError, voiceBanner } from './-voice'

describe('tombol bicara (G5a)', () => {
  it('turns recognition errors into what the person can do', () => {
    expect(stateOfError('not-allowed')).toBe('denied')
    expect(stateOfError('service-not-allowed')).toBe('denied')
    expect(stateOfError('network')).toBe('offline')
    expect(stateOfError('no-speech')).toBe('unheard')
    expect(stateOfError('audio-capture')).toBe('unheard')
    expect(stateOfError('aborted')).toBe('idle')
  })

  it('puts the spoken words after what was typed', () => {
    expect(joinSpoken('', ' stok gula tinggal berapa ')).toBe('stok gula tinggal berapa')
    expect(joinSpoken('catat', 'beli gas 25 ribu')).toBe('catat beli gas 25 ribu')
    expect(joinSpoken('catat ', '')).toBe('catat ')
  })

  it('says every state in words, and the bad ones offer typing', () => {
    expect(voiceBanner('idle')).toBeNull()
    expect(voiceBanner('listening')?.bad).toBe(false)
    for (const s of ['unheard', 'denied', 'offline'] as const) {
      expect(voiceBanner(s)?.bad).toBe(true)
      expect(voiceBanner(s)?.text).not.toContain('—')
    }
    expect(voiceBanner('unheard')?.text).toContain('ketik saja')
    expect(voiceBanner('denied')?.text).toContain('ketik saja')
  })
})
