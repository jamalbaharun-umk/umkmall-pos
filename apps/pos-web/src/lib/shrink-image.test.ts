import { describe, expect, it } from 'vitest'
import { fitWithin, smallEnough } from './shrink-image'

describe('shrink-image', () => {
  it('keeps the longest side within the limit and the shape the same', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 })
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
  })
  it('leaves a small JPG, PNG or WebP alone; anything else is worked on', () => {
    expect(smallEnough({ type: 'image/jpeg', size: 500_000 })).toBe(true)
    expect(smallEnough({ type: 'image/jpeg', size: 5_000_000 })).toBe(false)
    expect(smallEnough({ type: 'image/heic', size: 500_000 })).toBe(false)
  })
})
