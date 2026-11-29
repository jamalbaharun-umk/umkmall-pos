import { describe, expect, it, vi } from 'vitest'
import { scrollActiveIntoView } from './scroll-row'

describe('scrollActiveIntoView', () => {
  it('scrolls the current item into view without moving the page', () => {
    const scrollIntoView = vi.fn()
    const row = { querySelector: vi.fn((sel: string) => (sel === '[aria-current]' ? { scrollIntoView } : null)) }
    scrollActiveIntoView(row as unknown as HTMLElement)
    expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'nearest', block: 'nearest' })
  })

  it('does nothing without a row or a current item', () => {
    expect(() => scrollActiveIntoView(null)).not.toThrow()
    const row = { querySelector: () => null }
    expect(() => scrollActiveIntoView(row as unknown as HTMLElement)).not.toThrow()
  })
})
