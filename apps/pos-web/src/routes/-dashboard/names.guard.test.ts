import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Persona check 2026-12-01: dashboard lists show a product or variant name in full, wrapped, never cut.
const css = readFileSync(join(__dirname, '../../styles/app.css'), 'utf8')
const cards = readFileSync(join(__dirname, 'cards.tsx'), 'utf8')

describe('dashboard names are shown in full', () => {
  it('the Stok menipis meter name wraps and is not clamped', () => {
    const rule = css.match(/\.ds-chart-meter-head \.ds-chart-meter-name \{([^}]*)\}/)
    expect(rule).not.toBeNull()
    const body = rule?.[1] ?? ''
    expect(body).toMatch(/white-space:\s*normal/)
    expect(body).toMatch(/overflow:\s*visible/)
    expect(body).not.toMatch(/line-clamp/)
  })

  it('no dashboard card truncates a name', () => {
    expect(cards).not.toMatch(/truncate[^"]*">\{r\.name\}/)
  })
})
