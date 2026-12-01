import { describe, expect, it, vi } from 'vitest'
import { PRINT_BUTTON_ID, PRINT_NOW_SCRIPT, printOnce } from './-receipt-print'

describe('receipt printing before hydration (R7-a2-04, a2-11)', () => {
  it('prints a receipt once per page load, whoever asks first', () => {
    const w = { print: vi.fn() } as unknown as Window
    expect(printOnce('s1', w)).toBe(true)
    expect(printOnce('s1', w)).toBe(false)
    expect(printOnce('s2', w)).toBe(true)
    expect(w.print).toHaveBeenCalledTimes(2)
  })
  it('the inline script targets the button, prints only for print=1 and drops it from the address', () => {
    expect(PRINT_NOW_SCRIPT).toContain(`getElementById('${PRINT_BUTTON_ID}')`)
    expect(PRINT_NOW_SCRIPT).toContain("searchParams.get('print')!=='1'")
    expect(PRINT_NOW_SCRIPT).toContain('history.replaceState')
    expect(PRINT_NOW_SCRIPT).not.toMatch(/<\/script/i)
    expect(() => new Function(PRINT_NOW_SCRIPT)).not.toThrow()
  })
})
