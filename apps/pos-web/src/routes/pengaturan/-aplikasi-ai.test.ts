import { describe, expect, it } from 'vitest'
import { setupGuides, usedText } from './-aplikasi-ai'

describe('Aplikasi AI setup lines', () => {
  it('puts the MCP address in every guide', () => {
    const url = 'https://mcp.tokolio.com/mcp'
    const guides = setupGuides(url)
    expect(guides.map((g) => g.app)).toEqual(['Claude (claude.ai dan aplikasi desktop)', 'Claude Code', 'Codex', 'Hermes Agent'])
    for (const g of guides) {
      expect(g.code).toContain(url)
      expect(g.how).not.toMatch(/—/)
    }
    expect(guides[3].code).toContain('auth: oauth')
  })

  it('says when an app was never used', () => {
    expect(usedText(null, () => 'x')).toBe('Belum dipakai')
    expect(usedText('2026-12-13T01:00:00Z', () => '13 Des')).toBe('13 Des')
  })
})
